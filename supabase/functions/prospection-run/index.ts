// Sophie : prospection automatique.
//
// Deux façons de l'appeler (POST, JSON) :
// - { "mode": "manual" } depuis l'application (« Lancer maintenant »), avec le
//   jeton de l'utilisateur connecté dans l'en-tête Authorization ;
// - { "mode": "scheduled" } toutes les heures par pg_cron, avec le secret partagé
//   (en-tête x-cron-secret, voir _shared/cron-auth.ts). Ce mode ne traite que
//   les plannings arrivés à échéance (réservés atomiquement par la base) : un
//   appel en trop ne déclenche donc rien de plus que ce qui était prévu.
//
// La fonction est déployée sans vérification JWT par la passerelle
// (voir config.toml) : le mode manuel vérifie lui-même le jeton, le mode
// planifié le secret partagé.
//
// Elle répond tout de suite (202) et poursuit le travail en arrière-plan : un
// passage peut durer plus longtemps que ce qu'accepte l'hébergement de l'application.

import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runProspection, startRun } from './runner.ts'
import { isScheduledCall } from '../_shared/cron-auth.ts'
import { accountPlan, COUNTED_RUNS_FILTER, NO_ACCESS_MESSAGE, parisMidnight, PLAN_LIMITS, weeklyRunAvailableAt, type Plan } from '../_shared/plan.ts'
import { isOAuthToken, OAUTH_NOT_ALLOWED } from '../_shared/oauth-guard.ts'

// Fourni par le runtime Supabase : garde la fonction en vie après la réponse
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void }

const SCHEDULED_BATCH_SIZE = 20
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Offre Essentiel : deux recherches par semaine, comptées au jour près (heure de Paris), voir
 * weeklyRunAvailableAt. Renvoie la date à partir de laquelle la suivante est possible, ou null si elle
 * l'est déjà (les recherches échouées ou sans résultat ne comptent pas). Même règle dans src/lib/queries/prospection.ts.
 */
async function nextWeeklyRun(admin: SupabaseClient, userId: string, plan: Plan): Promise<Date | null> {
  const runsPerWeek = PLAN_LIMITS[plan].runsPerWeek
  if (runsPerWeek === null) return null
  const { data } = await admin
    .from('pipeline_runs')
    .select('started_at')
    .eq('user_id', userId)
    .or(COUNTED_RUNS_FILTER)
    .gte('started_at', parisMidnight(new Date(), -6).toISOString())
    .order('started_at', { ascending: false })
    .limit(runsPerWeek)
  return weeklyRunAvailableAt((data ?? []).map((run) => new Date(run.started_at)), runsPerWeek)
}

const frenchDay = (date: Date) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).format(date)

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return json({ error: 'Méthode non autorisée' }, 405)
  }

  let body: { mode?: string; source?: string; strategyId?: string } = {}
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Corps de requête invalide' }, 400)
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (body.mode === 'manual') {
    const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
    const { data, error } = token ? await admin.auth.getUser(token) : { data: { user: null }, error: null }

    if (error || !data.user) {
      return json({ error: 'Vous devez être connecté' }, 401)
    }
    if (isOAuthToken(token)) return json(OAUTH_NOT_ALLOWED, 403)

    const plan = await accountPlan(admin, data.user.id)
    if (!plan) return json({ error: NO_ACCESS_MESSAGE, code: 'no_access' }, 403)
    // Recherche par technologie retirée le 19/11/2026
    if (body.source === 'tech_users') return json({ error: 'La recherche par technologie n’existe plus.', code: 'removed' }, 410)
    const nextRun = await nextWeeklyRun(admin, data.user.id, plan)
    if (nextRun) {
      return json(
        {
          error: `Avec l’offre Essentiel, Sophie cherche deux fois par semaine : prochaine recherche possible ${frenchDay(nextRun)}. L’offre Pro la fait chercher jusqu’à 7 jours sur 7.`,
          code: 'weekly_limit',
        },
        429
      )
    }

    const start = await startRun(admin, data.user.id, 'manual')
    if (!start.ok) {
      return json({ error: start.error }, 409)
    }

    // « Lancer cette recherche » : seulement cette recherche enregistrée, à la demande
    const strategyId = typeof body.strategyId === 'string' && UUID.test(body.strategyId) ? body.strategyId : undefined
    const only = strategyId ? ['profile_search' as const] : undefined
    EdgeRuntime.waitUntil(runProspection(admin, data.user.id, start.runId, only, PLAN_LIMITS[plan], strategyId))
    return json({ runId: start.runId }, 202)
  }

  if (body.mode === 'scheduled') {
    // Seulement pg_cron : rien n'est réservé pour un appel sans le secret partagé
    if (!(await isScheduledCall(admin, request))) return json({ error: 'Appel non autorisé' }, 401)

    const { data, error } = await admin.rpc('claim_due_prospection_runs', { p_limit: SCHEDULED_BATCH_SIZE })

    if (error) {
      console.error('claim_due_prospection_runs', error)
      return json({ error: 'Impossible de lire les plannings' }, 500)
    }

    // PostgREST renvoie une liste de valeurs pour une fonction SETOF uuid
    const userIds = ((data ?? []) as unknown[])
      .map((row) =>
        typeof row === 'string' ? row : (row as { claim_due_prospection_runs?: string }).claim_due_prospection_runs
      )
      .filter((id): id is string => typeof id === 'string')

    EdgeRuntime.waitUntil(
      (async () => {
        for (const userId of userIds) {
          // Essai terminé sans abonnement, ou recherches de la semaine déjà faites (Essentiel) : rien
          const plan = await accountPlan(admin, userId)
          if (!plan || (await nextWeeklyRun(admin, userId, plan))) continue
          const start = await startRun(admin, userId, 'schedule')
          if (start.ok) {
            await runProspection(admin, userId, start.runId, undefined, PLAN_LIMITS[plan])
          }
        }
      })()
    )

    return json({ claimed: userIds.length }, 202)
  }

  return json({ error: 'Mode inconnu' }, 400)
})
