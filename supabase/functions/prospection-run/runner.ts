// Orchestration d'un passage : réglages, détecteurs, journal (pipeline_runs)

import { syncBrevoContact } from '../_shared/brevo.ts'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  UserFacingError,
  errorMessage,
  newSourceStats,
  type Budget,
  type Context,
  type Settings,
  type SourceKey,
  type SourceStats,
} from './context.ts'
import { detectRecentCreations } from './detect-recent-creations.ts'
import { detectRecentTakeovers } from './detect-takeovers.ts'
import { detectProfileMatches } from './detect-profile.ts'
import { watchCompanyEvents } from './detect-company-events.ts'
import { UNIQUE_VIOLATION } from './store.ts'

// Au-delà, un passage bloqué (fonction interrompue) est considéré comme échoué
const STALE_RUN_MINUTES = 15
const NOTHING_TO_RUN =
  'Aucune recherche à lancer : créez une recherche par profil dans Prospection > Vos recherches, Sophie la passera à chaque prospection'

// Ordre de passage : la source la plus utile consomme le quota en premier
const DETECTORS: {
  key: SourceKey
  cursorColumn: 'job_postings_cursor' | 'bodacc_cursor' | 'bodacc_takeovers_cursor' | null
  detect: (
    admin: SupabaseClient,
    settings: Settings,
    context: Context,
    budget: Budget
  ) => Promise<{ stats: SourceStats; cursor: string | null }>
}[] = [
  // Les offres d'emploi France Travail (job_postings) ne sont plus utilisées depuis le 13/11/2026 :
  // leur détecteur a été retiré (00065) ; la clé reste connue pour lire l'historique des passages.
  // Recherches enregistrées (curseur dans chaque recherche) : rien à faire si l'utilisateur n'en a pas
  // Sources BODACC cochées d'abord, chacune avec sa part du quota (annonces du jour, à ne pas
  // manquer) ; les recherches par profil prennent ensuite tout ce qui reste.
  { key: 'recent_creations', cursorColumn: 'bodacc_cursor', detect: detectRecentCreations },
  { key: 'recent_takeovers', cursorColumn: 'bodacc_takeovers_cursor', detect: detectRecentTakeovers },
  { key: 'profile_search', cursorColumn: null, detect: detectProfileMatches },
  // La recherche par technologie (tech_users) a été retirée le 19/11/2026 : la clé reste connue
  // pour lire l'historique des passages.
]

export type StartResult = { ok: true; runId: string } | { ok: false; error: string }

/**
 * Ouvre un passage. La base garantit qu'il n'y en a qu'un en cours par utilisateur.
 */
export async function startRun(
  admin: SupabaseClient,
  userId: string,
  triggeredBy: 'manual' | 'schedule'
): Promise<StartResult> {
  const staleBefore = new Date(Date.now() - STALE_RUN_MINUTES * 60_000).toISOString()

  await admin
    .from('pipeline_runs')
    .update({
      status: 'failed',
      finished_at: new Date().toISOString(),
      error: 'Passage interrompu avant la fin',
    })
    .eq('user_id', userId)
    .eq('status', 'running')
    .lt('started_at', staleBefore)

  const { data, error } = await admin
    .from('pipeline_runs')
    .insert({ user_id: userId, triggered_by: triggeredBy })
    .select('id')
    .single()

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return { ok: false, error: 'Une prospection est déjà en cours' }
    }
    console.error('startRun', error)
    return { ok: false, error: 'Impossible de démarrer la prospection' }
  }

  return { ok: true, runId: data.id }
}

/**
 * Déroule un passage : chaque source activée à tour de rôle. Une source en
 * panne n'empêche pas les autres ; le passage n'échoue que si toutes échouent.
 */
export async function runProspection(
  admin: SupabaseClient,
  userId: string,
  runId: string,
  // Sources imposées (« Lancer cette recherche ») ; sinon celles des réglages
  only?: SourceKey[],
  // Plafonds de l'offre du compte (entreprises par passage, mots-clés de recherche)
  limits?: { companiesPerRun: number; searchKeywords: number },
  // « Lancer cette recherche » : une seule recherche enregistrée
  strategyId?: string
) {
  const results: Partial<Record<SourceKey, SourceStats>> = {}

  try {
    const settings = await loadSettings(admin, userId)
    const context = await loadContext(admin, userId)
    context.runId = runId
    if (limits) context.searchKeywords = context.searchKeywords.slice(0, limits.searchKeywords)
    if (strategyId) context.strategyId = strategyId
    const budget: Budget = {
      remaining: limits ? Math.min(settings.max_companies_per_run, limits.companiesPerRun) : settings.max_companies_per_run,
    }
    const cursorUpdates: Record<string, string> = {}

    // Les recherches enregistrées passent à chaque fois (le détecteur ne fait rien s'il n'y en a pas)
    const sources: SourceKey[] = only ?? [...settings.sources.filter((source) => source !== 'tech_users'), 'profile_search']
    const disabled = await loadDisabledConnectors(admin)

    const active = DETECTORS.filter((detector) => sources.includes(detector.key) && !disabled.has(detector.key))
    for (const detector of DETECTORS) {
      if (!sources.includes(detector.key)) continue

      // Source coupée pour tout le monde (connector_settings) : on la saute sans bruit,
      // sauf si elle a été demandée seule (le message dit alors pourquoi rien ne se passe)
      const reason = disabled.get(detector.key)
      if (reason !== undefined) {
        if (only) results[detector.key] = { ...newSourceStats(), error: reason }
        continue
      }

      try {
        // Part équitable du quota restant (la dernière source prend tout ce qui reste) ;
        // ce qu'une source n'utilise pas revient aux suivantes
        const left = active.length - active.indexOf(detector)
        const share: Budget = { remaining: Math.ceil(budget.remaining / Math.max(left, 1)) }
        const granted = share.remaining
        const { stats, cursor } = await detector.detect(admin, settings, context, share)
        budget.remaining -= granted - share.remaining
        // Pas de recherche enregistrée : rien à montrer dans l'historique
        const idle = stats.seen === 0 && stats.skipped === 0 && !stats.error
        if (detector.key === 'profile_search' && idle && !only) continue
        results[detector.key] = stats
        if (detector.cursorColumn && cursor && cursor !== settings[detector.cursorColumn]) {
          cursorUpdates[detector.cursorColumn] = cursor
        }
      } catch (error) {
        console.error(`detector ${detector.key}`, error)
        results[detector.key] = { ...newSourceStats(), error: errorMessage(error) }
      }
    }

    // Veille des entreprises déjà suivies (BODACC, registre) : à chaque passage complet, sans
    // consommer le quota de nouvelles entreprises. Rien à montrer si elle n'a rien vérifié.
    // Elle ne compte pas pour « rien à lancer » : sans recherche, le message dit quoi faire.
    const searched = Object.keys(results).length > 0
    if (!only && !strategyId) {
      try {
        const watch = await watchCompanyEvents(admin, context)
        if (watch.seen > 0 && searched) results.company_watch = watch
      } catch (error) {
        console.error('detector company_watch', error)
      }
    }

    if (Object.keys(cursorUpdates).length > 0) {
      await admin.from('prospection_settings').update(cursorUpdates).eq('user_id', userId)
    }

    const outcomes = Object.values(results)
    // Rien à lancer (ni recherche enregistrée, ni source active) : on dit quoi faire
    if (outcomes.length === 0) {
      await finishRun(admin, runId, 'failed', results, settings.departments, NOTHING_TO_RUN)
      return
    }
    const failures = outcomes.filter((stats) => stats.error)
    const allFailed = failures.length === outcomes.length

    // Une source en panne et une autre qui répond : passage « succeeded » AVEC un message d'erreur,
    // pour que l'écran dise « terminée en partie » et jamais une réussite complète (lot 1.3)
    await finishRun(
      admin,
      runId,
      allFailed ? 'failed' : 'succeeded',
      results,
      settings.departments,
      failures.length > 0 ? failures.map((stats) => stats.error).join(' · ') : undefined
    )
    // Première recherche réussie du compte : Brevo le sait (plus d'e-mail « lancez votre première recherche »)
    if (!allFailed) {
      const { count } = await admin
        .from('pipeline_runs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', 'succeeded')
      if (count === 1) await syncBrevoContact(admin, userId)
    }
  } catch (error) {
    console.error('runProspection', error)
    await finishRun(admin, runId, 'failed', results, [], errorMessage(error))
  }
}

/**
 * Sources coupées par l'interrupteur global, avec le message à montrer.
 * Table absente ou illisible : on ne bloque aucune source (comportement d'avant l'interrupteur).
 */
async function loadDisabledConnectors(admin: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await admin.from('connector_settings').select('key, provider, disabled_reason').eq('enabled', false)
  if (error) {
    console.error('connector_settings', error.message)
    return new Map()
  }
  return new Map(
    data.map((row) => [
      row.key,
      row.disabled_reason || `Source ${row.provider} momentanément désactivée : les autres sources continuent de chercher`,
    ])
  )
}

async function loadSettings(admin: SupabaseClient, userId: string): Promise<Settings> {
  const { data, error } = await admin
    .from('prospection_settings')
    .select('departments, excluded_naf_sections, accepted_intermediaries, max_companies_per_run, sources, bodacc_cursor, bodacc_takeovers_cursor, job_postings_cursor')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data || data.departments.length === 0) {
    throw new UserFacingError('Choisissez au moins un département dans les réglages de prospection')
  }
  return data as Settings
}

async function loadContext(admin: SupabaseClient, userId: string): Promise<Context> {
  const [profile, stage, source, icp] = await Promise.all([
    admin.from('user_profiles').select('profession_key').eq('id', userId).maybeSingle(),
    admin.from('pipeline_stages').select('id').eq('user_id', userId).eq('is_default', true).maybeSingle(),
    admin
      .from('lead_sources')
      .select('id')
      .eq('user_id', userId)
      .eq('name', 'Détection automatique')
      .maybeSingle(),
    admin
      .from('icp_profiles')
      .select('criteria, signal_weights')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at')
      .limit(1)
      .maybeSingle(),
  ])

  const keywords = icp.data?.criteria?.exclude_keywords
  const sizes = icp.data?.criteria?.size_categories
  const sizeCategories = [...(sizes?.preferred ?? []), ...(sizes?.accepted ?? [])].filter(
    (size): size is string => typeof size === 'string'
  )
  const techStack = icp.data?.criteria?.tech_stack
  const searchKeywords = icp.data?.criteria?.search_keywords
  const weights = icp.data?.signal_weights
  return {
    userId,
    professionKey: profile.data?.profession_key ?? null,
    stageId: stage.data?.id ?? null,
    sourceId: source.data?.id ?? null,
    excludedKeywords: Array.isArray(keywords) ? keywords.filter((k): k is string => typeof k === 'string') : [],
    searchKeywords: Array.isArray(searchKeywords)
      ? searchKeywords.filter((k): k is string => typeof k === 'string' && k.trim().length >= 2)
      : [],
    signalWeights:
      weights && typeof weights === 'object'
        ? Object.fromEntries(Object.entries(weights).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
        : {},
    sizeCategories: sizeCategories.length > 0 ? sizeCategories : null,
    techStack: Array.isArray(techStack) ? techStack.filter((t): t is string => typeof t === 'string') : [],
  }
}

async function finishRun(
  admin: SupabaseClient,
  runId: string,
  status: 'succeeded' | 'failed',
  results: Partial<Record<SourceKey, SourceStats>>,
  departments: string[],
  error?: string
) {
  const outcomes = Object.values(results)
  const sum = (pick: (stats: SourceStats) => number) => outcomes.reduce((total, stats) => total + pick(stats), 0)

  const skipReasons: Record<string, number> = {}
  for (const stats of outcomes) {
    for (const [reason, count] of Object.entries(stats.skipReasons)) {
      skipReasons[reason] = (skipReasons[reason] ?? 0) + count
    }
  }

  const { error: updateError } = await admin
    .from('pipeline_runs')
    .update({
      status,
      finished_at: new Date().toISOString(),
      companies_seen: sum((stats) => stats.seen),
      companies_created: sum((stats) => stats.created),
      companies_skipped: sum((stats) => stats.skipped),
      error: error ?? null,
      details: {
        departments,
        signals_added: sum((stats) => stats.signalsAdded),
        unidentified: sum((stats) => stats.unidentified),
        skip_reasons: skipReasons,
        created: outcomes.flatMap((stats) => stats.createdCompanies).slice(0, 100),
        sources: Object.fromEntries(
          Object.entries(results).map(([key, stats]) => [
            key,
            {
              seen: stats.seen,
              created: stats.created,
              skipped: stats.skipped,
              signals_added: stats.signalsAdded,
              unidentified: stats.unidentified,
              since: stats.since ?? null,
              until: stats.until ?? null,
              error: stats.error ?? null,
            },
          ])
        ),
      },
    })
    .eq('id', runId)

  if (updateError) console.error('finishRun', updateError)
}
