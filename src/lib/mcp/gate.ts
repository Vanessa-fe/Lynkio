import 'server-only'
import { getAccess, NO_ACCESS_MESSAGE, PLAN_LIMITS } from '@/lib/billing'
import type { ServiceContext } from '@/lib/services/types'
import { gateDecision, type GateDecision } from './calls'

// Avant chaque appel d'outil (étape 10) : le compte a-t-il encore accès à Filonea (même règle que l'app,
// getAccess), et reste-t-il sous les limites de son offre (PLAN_LIMITS, compteurs de la base hit_my_rate_limit,
// fenêtres fixes d'une minute et d'un jour UTC) ? Tout est lu avec le jeton de l'utilisatrice.

export async function checkToolCall({ supabase, userId }: ServiceContext): Promise<GateDecision> {
  const { data: billing, error } = await supabase
    .from('billing')
    .select('exempt, plan, status, trial_ends_at')
    .eq('user_id', userId)
    .maybeSingle()
  // Abonnement illisible : on laisse passer, comme l'app (getAccess sans ligne)
  if (error) console.error('MCP billing read error:', error)
  const access = getAccess(billing ?? null)
  if (!access.allowed) {
    return gateDecision({ accessAllowed: false, accessMessage: NO_ACCESS_MESSAGE, minuteOk: true, dayOk: true, limits: { perMinute: 0, perDay: 0 } })
  }

  const limits = PLAN_LIMITS[access.plan ?? 'pro']
  const [minute, day] = await Promise.all([
    supabase.rpc('hit_my_rate_limit', { p_action: 'mcp_minute', p_max: limits.mcpCallsPerMinute, p_window_seconds: 60 }),
    supabase.rpc('hit_my_rate_limit', { p_action: 'mcp_day', p_max: limits.mcpCallsPerDay, p_window_seconds: 86_400 }),
  ])
  // Compteur illisible : on laisse passer (la limite freine les abus, elle ne doit pas couper le service)
  if (minute.error || day.error) console.error('MCP rate limit error:', minute.error ?? day.error)
  return gateDecision({
    accessAllowed: true,
    accessMessage: NO_ACCESS_MESSAGE,
    minuteOk: minute.data !== false,
    dayOk: day.data !== false,
    limits: { perMinute: limits.mcpCallsPerMinute, perDay: limits.mcpCallsPerDay },
  })
}
