'use server'

import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { UNIQUE_VIOLATION } from '@/lib/db-errors'
import {
  prospectionSettingsSchema,
  type ProspectionSettingsInput,
} from '@/lib/validations/prospection'
import { createCompany } from '@/lib/actions/companies'
import { getAuthUser } from '@/lib/supabase/auth'
import { captureServerError, captureServerEvent } from '@/lib/posthog-server'
import { getCurrentPlan } from '@/lib/queries/billing'
import type { RunForOutcome } from '@/lib/run-outcome'
import { COUNTED_RUNS_FILTER, NO_ACCESS_MESSAGE, PLAN_LIMITS, parisMidnight } from '@/lib/billing'

type ActionResult = {
  success: boolean
  error?: string
}

/**
 * Enregistre le planning et les critères. La prochaine date de passage est
 * recalculée par la base (trigger), pas par l'application.
 */
export async function saveProspectionSettings(input: ProspectionSettingsInput): Promise<ActionResult> {
  try {
    const validated = prospectionSettingsSchema.parse(input)
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    // Limites de l'offre : jours de recherche automatique et entreprises par recherche
    const plan = await getCurrentPlan()
    if (!plan) return { success: false, error: NO_ACCESS_MESSAGE }
    const limits = PLAN_LIMITS[plan]
    if (validated.isActive && validated.daysOfWeek.length > limits.daysPerWeek) {
      return {
        success: false,
        error: `Avec l’offre Essentiel, Sophie cherche ${limits.daysPerWeek} jours par semaine au plus : retirez un jour, ou passez à l’offre Pro.`,
      }
    }
    if (validated.maxCompaniesPerRun > limits.companiesPerRun) {
      return {
        success: false,
        error: `Au plus ${limits.companiesPerRun} entreprises par recherche avec l’offre ${plan === 'pro' ? 'Pro' : 'Essentiel'}.`,
      }
    }

    const { error } = await supabase.from('prospection_settings').upsert({
      user_id: user.id,
      is_active: validated.isActive,
      days_of_week: validated.daysOfWeek,
      run_hour: validated.runHour,
      departments: validated.departments,
      excluded_naf_sections: validated.excludedNafSections,
      max_companies_per_run: validated.maxCompaniesPerRun,
      sources: validated.sources,
      accepted_intermediaries: validated.acceptedIntermediaries,
    })

    if (error) {
      console.error('Save prospection settings error:', error)
      return { success: false, error: 'Impossible d\'enregistrer les réglages' }
    }

    revalidatePath('/prospection')
    return { success: true }
  } catch (error) {
    if (error instanceof ZodError) {
      return { success: false, error: error.issues[0]?.message ?? 'Réglages invalides' }
    }
    console.error('Save prospection settings error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * Lance un passage tout de suite. La fonction Supabase répond dès que le passage
 * est créé et continue en arrière-plan : la page suit ensuite son avancement.
 */
// Lancement : identifiant du passage, pour suivre la recherche jusqu'à la fenêtre de fin
type LaunchResult = ActionResult & { runId?: string }

export async function launchProspection(): Promise<LaunchResult> {
  return invokeProspection({ mode: 'manual' })
}

/**
 * « Lancer cette recherche » : une seule recherche enregistrée (recherche par profil), tout de suite
 */
export async function launchStrategy(strategyId: string): Promise<LaunchResult> {
  return invokeProspection({ mode: 'manual', strategyId })
}

async function invokeProspection(body: { mode: 'manual'; strategyId?: string }): Promise<LaunchResult> {
  try {
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    // Au plus 5 lancements à la main par jour (heure de Paris) ; les passages automatiques ne comptent pas,
    // ni les recherches échouées ou sans résultat (runCountsTowardLimits)
    const plan = await getCurrentPlan()
    const maxPerDay = PLAN_LIMITS[plan ?? 'pro'].manualRunsPerDay
    const { count } = await supabase
      .from('pipeline_runs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('triggered_by', 'manual')
      .or(COUNTED_RUNS_FILTER)
      .gte('started_at', parisMidnight(new Date()).toISOString())
    if ((count ?? 0) >= maxPerDay) {
      return {
        success: false,
        error: `Vous avez déjà lancé Sophie ${maxPerDay} fois aujourd’hui : vous pourrez la relancer demain. Ses recherches automatiques continuent, et une recherche sans résultat n’est pas comptée.`,
      }
    }

    const { data, error } = await supabase.functions.invoke('prospection-run', { body })

    if (error) {
      // Message métier renvoyé par la fonction (« déjà en cours », etc.)
      if (error instanceof FunctionsHttpError) {
        const body = await error.context.json().catch(() => null)
        if (body?.error) {
          return { success: false, error: body.error }
        }
      }
      console.error('Launch prospection error:', error)
      captureServerError(error, user.id, { action: 'launch_prospection', source: body.strategyId ? 'strategy' : 'all' })
      return { success: false, error: 'Impossible de lancer la prospection' }
    }

    captureServerEvent(user.id, 'prospection_launched', { source: body.strategyId ? 'strategy' : 'all' })

    revalidatePath('/prospection')
    const runId = (data as { runId?: unknown } | null)?.runId
    return { success: true, runId: typeof runId === 'string' ? runId : undefined }
  } catch (error) {
    console.error('Launch prospection error:', error)
    captureServerError(error, undefined, { action: 'launch_prospection', source: body.strategyId ? 'strategy' : 'all' })
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * L'offre ne mène à rien d'utile : elle disparaît de la liste
 */
export async function dismissUnidentifiedOffer(offerId: string): Promise<ActionResult> {
  const supabase = await createClient()

  const { error } = await supabase
    .from('unidentified_job_offers')
    .update({ status: 'dismissed' })
    .eq('id', offerId)

  if (error) {
    console.error('Dismiss unidentified offer error:', error)
    return { success: false, error: 'Impossible d\'ignorer cette offre' }
  }

  revalidatePath('/prospection')
  return { success: true }
}

/**
 * Rattache une offre anonyme à une entreprise (existante, ou créée à partir de son nom) :
 * l'offre devient un signal sur la fiche de l'entreprise, comme si Sophie l'avait identifiée.
 */
export async function linkUnidentifiedOffer(
  offerId: string,
  target: { companyId: string } | { newCompany: { name: string; city?: string | null; website?: string | null } }
): Promise<ActionResult & { companyId?: string }> {
  try {
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    const { data: offer } = await supabase
      .from('unidentified_job_offers')
      .select('*')
      .eq('id', offerId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (!offer) {
      return { success: false, error: 'Offre introuvable' }
    }

    let companyId: string
    if ('companyId' in target) {
      companyId = target.companyId
    } else {
      // La fiche garde la trace de l'offre qui a permis d'identifier l'entreprise
      const created = await createCompany({
        name: target.newCompany.name,
        city: target.newCompany.city,
        website: target.newCompany.website,
        notes: `Identifiée à partir de l'offre « ${offer.title} »${offer.url ? ` : ${offer.url}` : ''}`,
      })
      if (!created.success || !created.data) {
        // Entreprise déjà suivie sous ce site ou ce SIREN : on la réutilise
        if (created.data?.id) {
          companyId = created.data.id
        } else {
          return { success: false, error: created.error || 'Impossible de créer l\'entreprise' }
        }
      } else {
        companyId = created.data.id
      }
    }

    const { error: signalError } = await supabase.from('company_signals').insert({
      user_id: user.id,
      company_id: companyId,
      signal_type: offer.signal_type,
      dedupe_key: `francetravail:${offer.external_id}`,
      source_url: offer.url,
      evidence: {
        source: 'france_travail',
        offre_id: offer.external_id,
        intitule: offer.title,
        type_contrat: offer.contract_type,
        lieu: offer.location,
        date_publication: offer.published_at,
        description: offer.description,
        identifiee_manuellement: true,
      },
    })

    // Signal déjà présent (offre rattachée deux fois) : sans conséquence
    if (signalError && signalError.code !== UNIQUE_VIOLATION) {
      console.error('Link unidentified offer signal error:', signalError)
      return { success: false, error: 'Impossible d\'ajouter l\'offre à l\'entreprise' }
    }

    const { error: updateError } = await supabase
      .from('unidentified_job_offers')
      .update({ status: 'linked', company_id: companyId })
      .eq('id', offerId)

    if (updateError) {
      console.error('Link unidentified offer error:', updateError)
      return { success: false, error: 'Impossible de rattacher l\'offre' }
    }

    revalidatePath('/prospection')
    revalidatePath(`/companies/${companyId}`)
    return { success: true, companyId }
  } catch (error) {
    console.error('Link unidentified offer error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * Fin d'une recherche lancée à la main : état du passage, lu avec les droits de l'utilisateur (RLS).
 * null si le passage n'existe pas ou n'est pas le sien.
 */
export async function getRunOutcome(runId: string): Promise<RunForOutcome | null> {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('pipeline_runs')
    .select('status, companies_created, error, details')
    .eq('id', runId)
    .maybeSingle()
  if (error) {
    console.error('Run outcome error:', error)
    return null
  }
  return data as RunForOutcome | null
}
