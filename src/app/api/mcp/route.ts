import { createMcpHandler, originValidationResponse } from '@modelcontextprotocol/server'
import { buildFiloneaServer } from '@/lib/mcp/server'
import { INVALID_TOKEN, WWW_AUTHENTICATE } from '@/lib/mcp/bearer'
import { verifyBearer } from '@/lib/supabase/token'

// Serveur MCP de Filonea (étape 7 du plan, docs/mcp-plan.md). Exclu de src/proxy.ts : l'assistant s'authentifie
// par le jeton de l'utilisatrice (en-tête Authorization), vérifié ici avant tout. Sans état : un serveur neuf par
// requête, réponses JSON (pas de flux). Jamais de clé service_role : le client vient du jeton (lib/supabase/token.ts).

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Pages web autorisées à appeler le serveur depuis un navigateur. Les assistants (Claude, ChatGPT, scripts)
// n'envoient pas d'en-tête Origin et passent ; une page d'un autre site est refusée (403).
const ALLOWED_ORIGINS = ['filonea.fr', 'localhost', '127.0.0.1', '[::1]']

/** Refus d'un jeton absent ou invalide : le motif seul, jamais la raison */
function unauthorized(): Response {
  return Response.json(
    { error: INVALID_TOKEN },
    { status: 401, headers: { 'WWW-Authenticate': WWW_AUTHENTICATE, 'Cache-Control': 'no-store' } }
  )
}

async function handle(request: Request): Promise<Response> {
  const rejected = originValidationResponse(request, ALLOWED_ORIGINS)
  if (rejected) return rejected

  const caller = await verifyBearer(request)
  if (!caller) return unauthorized()

  const handler = createMcpHandler(() => buildFiloneaServer(caller.ctx), { responseMode: 'json' })
  return handler.fetch(request, { authInfo: caller.authInfo })
}

export const POST = handle
// Sans état : GET et DELETE (sessions) répondent 405 une fois le jeton vérifié
export const GET = handle
export const DELETE = handle
