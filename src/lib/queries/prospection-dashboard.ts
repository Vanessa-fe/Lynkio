import { createClient } from '@/lib/supabase/server'
import type { PipelineRun, PipelineStage, PipelineStageKind } from '@/types'
import { getAuthUser } from '@/lib/supabase/auth'
import { getCurrentPlan } from '@/lib/queries/billing'
import { getNextScheduledRun, getWeeklyRunAvailableAt } from '@/lib/queries/prospection'
import { countOpenReminders, getOpenReminders } from '@/lib/queries/reminders'
import type { OpenReminder } from '../../../supabase/functions/_shared/open-reminders'

export type DashboardOpportunity = {
  id: string
  name: string
  score: number | null
  city: string | null
  sector: string | null
  topSignal: string | null
}

export type DashboardData = {
  stats: {
    // Entreprises en cours (ni perdues, ni hors cible)
    tracked: number
    addedThisWeek: number
    addedBySophieThisWeek: number
    addedByAiThisWeek: number
    // Découvertes de la semaine encore à examiner (ni en démarche, ni écartées)
    newDiscoveriesThisWeek: number
    // Relances du jour ou en retard, et parmi elles celles en retard (prévues un jour précédent)
    dueReminders: number
    overdueReminders: number
    won: number
    lost: number
    // Gagnées / (gagnées + perdues), null tant qu'aucune n'est tranchée
    successRate: number | null
  }
  // Les 20 premières relances du jour ou en retard
  todayReminders: OpenReminder[]
  opportunities: DashboardOpportunity[]
  // amount : somme des montants estimés (€ HT) des entreprises de l'étape
  pipeline: { stage: Pick<PipelineStage, 'id' | 'name' | 'color' | 'kind'> | null; count: number; amount: number }[]
  lastRun: PipelineRun | null
  unidentifiedOffers: number
  nextRunAt: string | null
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Tout ce qu'affiche le tableau de bord, en une série de requêtes parallèles
 */
export async function getDashboardData(): Promise<DashboardData | null> {
  const supabase = await createClient()

  const user = await getAuthUser()

  if (!user) {
    return null
  }

  // Relances du jour ou en retard : comptées par la base, dans le fuseau du compte (vue reminders_open)
  const remindersPromise = Promise.all([
    getOpenReminders({ dueOnly: true, limit: 20 }),
    countOpenReminders('due'),
    countOpenReminders('overdue'),
  ])

  const [companiesResult, stagesResult, runResult, unidentifiedResult, settingsResult] =
    await Promise.all([
      supabase
        .from('companies')
        .select('id, name, score, stage_id, origin, discovered_by, engaged_at, city, sector, created_at, last_interaction_at, estimated_amount')
        .eq('user_id', user.id),
      supabase.from('pipeline_stages').select('id, name, color, kind').eq('user_id', user.id).order('order'),
      supabase
        .from('pipeline_runs')
        .select('*')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('unidentified_job_offers')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('status', 'new'),
      supabase
        .from('prospection_settings')
        .select('is_active, next_run_at, days_of_week, run_hour, timezone')
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

  const companies = companiesResult.data ?? []
  const stages = stagesResult.data ?? []
  const kindByStage = new Map<string, PipelineStageKind>(stages.map((stage) => [stage.id, stage.kind]))
  const kindOf = (stageId: string | null): PipelineStageKind => (stageId && kindByStage.get(stageId)) || 'open'

  const weekAgo = Date.now() - WEEK_MS
  const addedThisWeek = companies.filter((company) => new Date(company.created_at).getTime() >= weekAgo)
  const won = companies.filter((company) => kindOf(company.stage_id) === 'won').length
  const lost = companies.filter((company) => kindOf(company.stage_id) === 'lost').length
  const [todayReminders, dueReminders, overdueReminders] = await remindersPromise

  // Offre Essentiel : la prochaine recherche automatique peut être sautée (deux par semaine)
  const nextRunAt = await getNextScheduledRun(
    settingsResult.data,
    await getWeeklyRunAvailableAt(await getCurrentPlan())
  )

  // Meilleures opportunités : découvertes pas encore en démarche (ni écartées), les mieux notées d'abord
  const candidates = companies
    .filter((company) => !company.engaged_at && kindOf(company.stage_id) !== 'excluded' && !company.last_interaction_at)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    .slice(0, 5)

  const { data: signals } = candidates.length
    ? await supabase
        .from('company_signals')
        .select('company_id, detected_at, type:signal_types(label)')
        .in(
          'company_id',
          candidates.map((company) => company.id)
        )
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .is('invalidated_at', null)
        .order('detected_at', { ascending: false })
    : { data: [] }

  const topSignalByCompany = new Map<string, string>()
  for (const signal of signals ?? []) {
    const label = (signal.type as { label: string } | null)?.label
    if (label && !topSignalByCompany.has(signal.company_id)) topSignalByCompany.set(signal.company_id, label)
  }

  const countByStage = new Map<string | null, number>()
  const amountByStage = new Map<string | null, number>()
  // Pipeline actif : seulement les entreprises en démarche (les découvertes n'y sont pas, lot 1.8b)
  for (const company of companies.filter((candidate) => candidate.engaged_at)) {
    countByStage.set(company.stage_id, (countByStage.get(company.stage_id) ?? 0) + 1)
    amountByStage.set(company.stage_id, (amountByStage.get(company.stage_id) ?? 0) + (company.estimated_amount ?? 0))
  }

  const pipeline: DashboardData['pipeline'] = stages.map((stage) => ({
    stage,
    count: countByStage.get(stage.id) ?? 0,
    amount: amountByStage.get(stage.id) ?? 0,
  }))
  const withoutStage = countByStage.get(null) ?? 0
  if (withoutStage > 0) pipeline.push({ stage: null, count: withoutStage, amount: amountByStage.get(null) ?? 0 })

  return {
    stats: {
      tracked: companies.filter((company) => company.engaged_at && kindOf(company.stage_id) === 'open').length,
      addedThisWeek: addedThisWeek.length,
      addedBySophieThisWeek: addedThisWeek.filter((company) => company.origin === 'detector').length,
      // Parmi elles, celles trouvées par l'IA de l'utilisateur (recherche par technologie) : les autres
      // viennent des sources officielles, sans IA
      addedByAiThisWeek: addedThisWeek.filter((company) => company.discovered_by === 'tech_ai').length,
      newDiscoveriesThisWeek: addedThisWeek.filter(
        (company) => !company.engaged_at && kindOf(company.stage_id) !== 'excluded'
      ).length,
      dueReminders,
      overdueReminders,
      won,
      lost,
      successRate: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null,
    },
    todayReminders,
    opportunities: candidates.map((company) => ({
      id: company.id,
      name: company.name,
      score: company.score,
      city: company.city,
      sector: company.sector,
      topSignal: topSignalByCompany.get(company.id) ?? null,
    })),
    pipeline,
    lastRun: runResult.data ?? null,
    unidentifiedOffers: unidentifiedResult.count ?? 0,
    nextRunAt,
  }
}
