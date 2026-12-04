import { after } from 'next/server'
import { createMcpHandler, originValidationResponse } from '@modelcontextprotocol/server'
import { buildFiloneaServer } from '@/lib/mcp/server'
import { INVALID_TOKEN, wwwAuthenticate } from '@/lib/mcp/bearer'
import { resourceMetadataUrl } from '@/lib/mcp/resource-metadata'
import { SITE_URL } from '@/lib/site'
import { outcomeOf, recordToolCall, refusedCallResponse, rpcMessageOf, toolCallOf, toolCallRow, type CallOutcome } from '@/lib/mcp/calls'
import { checkToolCall } from '@/lib/mcp/gate'
import { serviceContextOf, verifyBearer, type VerifiedCaller } from '@/lib/supabase/token'

// Serveur MCP de Filonea (étapes 7 à 10 du plan, docs/mcp-plan.md). Exclu de src/proxy.ts : l'assistant
// s'authentifie par le jeton de l'utilisatrice (en-tête Authorization), vérifié ici avant tout. Sans état,
// réponses JSON (pas de flux). Jamais de clé service_role : le client vient du jeton (lib/supabase/token.ts).
//
// Chaque appel d'outil passe ici : compte actif et limites de l'offre (lib/mcp/gate.ts, un aller-retour), puis le
// journal mcp_tool_calls (outil, réussite, code d'erreur, durée ; jamais les arguments), écrit « au mieux » APRÈS
// l'envoi de la réponse (after de Next) : l'assistant n'attend plus cette écriture.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Pages web autorisées à appeler le serveur depuis un navigateur. Les assistants (Claude, ChatGPT, scripts)
// n'envoient pas d'en-tête Origin et passent ; une page d'un autre site est refusée (403).
const ALLOWED_ORIGINS = ['filonea.fr', 'localhost', '127.0.0.1', '[::1]']

/**
 * Gestionnaire créé une seule fois (le SDK avertit à chaque création) : il ne garde AUCUN contexte. La fabrique
 * reçoit, à chaque requête, les informations d'authentification de cette requête, d'où vient son contexte
 * (serviceContextOf lève une erreur s'il manque).
 */
const handler = createMcpHandler((perRequest) => buildFiloneaServer(serviceContextOf(perRequest.authInfo)), {
  responseMode: 'json',
})

// Adresse des métadonnées OAuth (étape O3), donnée dans chaque 401
const WWW_AUTHENTICATE = wwwAuthenticate(resourceMetadataUrl(SITE_URL))

/** Refus d'un jeton absent ou invalide : le motif seul, jamais la raison */
function unauthorized(): Response {
  return Response.json(
    { error: INVALID_TOKEN },
    { status: 401, headers: { 'WWW-Authenticate': WWW_AUTHENTICATE, 'Cache-Control': 'no-store' } }
  )
}

/** Corps JSON de la requête, lu sur une copie (le SDK le reçoit déjà lu) ; undefined s'il est illisible */
async function jsonBody(request: Request): Promise<unknown> {
  if (request.method !== 'POST' || !(request.headers.get('content-type') ?? '').includes('application/json')) return undefined
  return request.clone().json().catch(() => undefined)
}

/**
 * Ligne du journal pour cet appel, écrite après la réponse (au mieux : ne lève jamais d'erreur). La durée est
 * mesurée maintenant : elle reste celle de l'appel, sans l'écriture du journal.
 */
function logCallAfterResponse(caller: VerifiedCaller, tool: string, outcome: CallOutcome, startedAt: number) {
  const row = toolCallRow({ tool, outcome, durationMs: performance.now() - startedAt, clientId: caller.authInfo.clientId })
  after(() => recordToolCall(caller.ctx.supabase, row))
}

async function handle(request: Request): Promise<Response> {
  const rejected = originValidationResponse(request, ALLOWED_ORIGINS)
  if (rejected) return rejected

  const caller = await verifyBearer(request)
  if (!caller) return unauthorized()

  const body = await jsonBody(request)
  const call = toolCallOf(body)
  // Connexion, liste des outils… : ni comptées ni journalisées
  if (!call) return handler.fetch(request, { authInfo: caller.authInfo, parsedBody: body })

  const startedAt = performance.now()
  const gate = await checkToolCall(caller.ctx)
  if (!gate.allowed) {
    logCallAfterResponse(caller, call.tool, { ok: false, errorCode: gate.code }, startedAt)
    // Session fermée : même réponse qu'un jeton invalide, pour que l'assistant redemande l'accès
    if (gate.code === 'session_closed') return unauthorized()
    return Response.json(refusedCallResponse(call.id, gate), { headers: { 'Cache-Control': 'no-store' } })
  }

  // La réponse est lue une seule fois, en entier (un seul message, sans état), puis renvoyée telle quelle. Pas de
  // copie du flux (response.clone) : sous 40 appels simultanés, 4 réponses étaient arrivées vides (test E18 du 4/12)
  const response = await handler.fetch(request, { authInfo: caller.authInfo, parsedBody: body })
  const text = await response.text()
  logCallAfterResponse(caller, call.tool, outcomeOf(rpcMessageOf(text, response.headers.get('content-type'))), startedAt)
  return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers })
}

export const POST = handle
// Sans état : GET et DELETE (sessions) répondent 405 une fois le jeton vérifié
export const GET = handle
export const DELETE = handle
