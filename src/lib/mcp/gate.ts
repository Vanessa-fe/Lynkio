import 'server-only'
import { getAccess, NO_ACCESS_MESSAGE, PLAN_LIMITS } from '@/lib/billing'
import type { ServiceContext } from '@/lib/services/types'
import { callGateStateOf, gateDecision, type GateDecision } from './calls'

// Avant chaque appel d'outil (étape 10) : le compte a-t-il encore accès à Filonea (même règle que l'app,
// getAccess), et reste-t-il sous les limites de son offre (PLAN_LIMITS, fenêtres fixes d'une minute et d'un jour
// UTC) ? Un seul aller-retour vers la base (hit_my_mcp_call, 00110) : il compte l'appel et rend l'abonnement avec
// les compteurs, et dit si la session du jeton est encore ouverte (00112). Lu avec le jeton de l'utilisatrice.

export async function checkToolCall({ supabase }: ServiceContext): Promise<GateDecision> {
  const { data, error } = await supabase.rpc('hit_my_mcp_call')
  const state = error ? null : callGateStateOf(data)
  // Base injoignable ou réponse illisible : on laisse passer, comme l'app sans abonnement lisible (la limite freine
  // les abus, elle ne doit pas couper le service)
  if (!state) {
    console.error('MCP call gate error:', error ?? 'unreadable response')
    return { allowed: true }
  }

  // Session du jeton fermée (assistant déconnecté dans Paramètres, ou déconnexion de l'app) : le jeton est encore
  // signé et pas expiré, mais il ne doit plus servir (00112). La route répond 401 : l'assistant doit se reconnecter.
  if (!state.sessionActive) return { allowed: false, code: 'session_closed', message: 'Session fermée' }

  const access = getAccess(state.billing)
  const limits = PLAN_LIMITS[access.plan ?? 'pro']
  return gateDecision({
    accessAllowed: access.allowed,
    accessMessage: NO_ACCESS_MESSAGE,
    minuteOk: state.minuteHits <= limits.mcpCallsPerMinute,
    dayOk: state.dayHits <= limits.mcpCallsPerDay,
    limits: { perMinute: limits.mcpCallsPerMinute, perDay: limits.mcpCallsPerDay },
  })
}
