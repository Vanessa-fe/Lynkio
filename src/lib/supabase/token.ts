import 'server-only'
import { createClient } from '@supabase/supabase-js'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { Database } from '@/types/database'
import type { ServiceContext } from '@/lib/services/types'
import { acceptClaims, bearerToken } from '@/lib/mcp/bearer'

// Serveur MCP : l'assistant présente le jeton de l'utilisatrice dans l'en-tête Authorization (pas de cookie).
// Jamais de clé service_role ici : chaque requête reçoit un client Supabase lié à CE jeton, avec la clé publique,
// donc la RLS s'applique exactement comme dans l'app.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

/** Client lié au jeton de l'utilisatrice : ses droits, sa RLS ; rien n'est gardé entre deux requêtes */
function clientForToken(token: string) {
  return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export type VerifiedCaller = {
  // Contexte des services (src/lib/services) : client du jeton, utilisatrice, porte d'entrée « mcp »
  ctx: ServiceContext
  // Ce que le SDK MCP transmet à la fabrique du serveur, requête par requête ; porte aussi ctx (serviceContextOf)
  authInfo: AuthInfo
}

// Le gestionnaire MCP est créé une seule fois (route /api/mcp) : il ne garde aucun contexte. Celui de chaque
// requête voyage dans ses informations d'authentification, que le SDK transmet telles quelles à la fabrique.
const CONTEXT_KEY = 'filonea/context'

function isServiceContext(value: unknown): value is ServiceContext {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ServiceContext>
  return typeof candidate.userId === 'string' && candidate.via === 'mcp' && typeof candidate.supabase === 'object'
}

/** Contexte de la requête en cours ; lève une erreur s'il manque (jamais de contexte par défaut ni partagé) */
export function serviceContextOf(authInfo: AuthInfo | undefined): ServiceContext {
  const value = authInfo?.extra?.[CONTEXT_KEY]
  if (!isServiceContext(value)) throw new Error('MCP request without user context')
  return value
}

/**
 * Vérifie le jeton de la requête : signature (clé publique du projet, sans appel réseau), puis contenu (jeton d'une
 * utilisatrice connectée, non expiré). null dans tous les autres cas, sans dire pourquoi.
 *
 * Limite connue : un jeton reste valable jusqu'à son expiration (≈ 1 h), même après déconnexion ou révocation
 * (à traiter à l'étape O2 du plan MCP).
 */
export async function verifyBearer(request: Request): Promise<VerifiedCaller | null> {
  const token = bearerToken(request.headers.get('authorization'))
  if (!token) return null

  const supabase = clientForToken(token)
  // Un jeton mal formé fait LEVER une erreur à getClaims (pas seulement la renvoyer) : refus dans tous les cas,
  // journalisé sans le jeton
  let claims: Awaited<ReturnType<typeof supabase.auth.getClaims>>['data']
  try {
    const { data, error } = await supabase.auth.getClaims(token)
    if (error) return null
    claims = data
  } catch (error) {
    console.warn('MCP token rejected:', error instanceof Error ? error.message : 'unknown error')
    return null
  }
  if (!claims) return null
  const data = claims

  const accepted = acceptClaims(data.claims, Math.floor(Date.now() / 1000))
  if (!accepted) return null

  const ctx: ServiceContext = { supabase, userId: accepted.userId, via: 'mcp' }
  return {
    ctx,
    authInfo: {
      token,
      // Jeton de session (V1) : pas d'application OAuth ; celles-ci arrivent à l'étape O1
      clientId: accepted.clientId ?? 'filonea-session',
      scopes: [],
      expiresAt: accepted.expiresAt,
      extra: { [CONTEXT_KEY]: ctx },
    },
  }
}
