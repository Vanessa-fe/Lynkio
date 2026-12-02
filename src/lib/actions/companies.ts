'use server'

import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { StackDetectionError, analyzeSite } from '@/lib/detectors/stack'
import { reserveWebsiteAudit } from '@/lib/detectors/audit-limit'
import { findSirenOnSite } from '@/lib/detectors/legal-id'
import { fetchRegistryRecord } from '@/lib/registry'
import { blockedReason } from '@/lib/registry-parse'
import {
  companySchemaFor,
  createCompanySchema,
  toWebsiteDomain,
  type CreateCompanyInput,
  type UpdateCompanyInput,
} from '@/lib/validations/company'
import type { Database } from '@/types/database'
import type { CompanySegment } from '@/types'
import { SEGMENTS } from '@/lib/constants/segments'
import { getAuthUser } from '@/lib/supabase/auth'
import { DEFAULT_COUNTRY, usesSiren } from '@/lib/countries'
import { captureServerEvent } from '@/lib/posthog-server'
import { prospectingStage, type MeaningStage } from '@/lib/stage-meaning'
import { observeSite } from '../../../supabase/functions/_shared/site-observations'

type CompanyUpdate = Database['public']['Tables']['companies']['Update']

type ActionResult<T = void> = {
  success: boolean
  error?: string
  data?: T
}

// Code Postgres d'une violation de contrainte d'unicité
const UNIQUE_VIOLATION = '23505'

function validationMessage(error: unknown): string | null {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? 'Données invalides'
  }
  return null
}

/**
 * Cherche une entreprise existante avec le même site ou le même identifiant officiel (dans le même pays,
 * comme l'index uq_companies_registration). La base refuse de toute façon le doublon (index uniques) :
 * cette vérification sert uniquement à afficher un message qui nomme l'entreprise concernée.
 */
async function findDuplicate(
  userId: string,
  website: string | null | undefined,
  registrationId: string | null | undefined,
  excludeId?: string,
  country: string = DEFAULT_COUNTRY
): Promise<{ id: string; name: string } | null> {
  const supabase = await createClient()
  const domain = toWebsiteDomain(website)

  // Deux requêtes simples plutôt qu'un filtre .or() construit à partir de la saisie
  const lookups = [
    domain ? (['website_domain', domain] as const) : null,
    registrationId ? (['registration_id', registrationId] as const) : null,
  ]

  for (const lookup of lookups) {
    if (!lookup) continue

    let query = supabase
      .from('companies')
      .select('id, name')
      .eq('user_id', userId)
      .eq(lookup[0], lookup[1])

    if (lookup[0] === 'registration_id') query = query.eq('country', country)

    if (excludeId) {
      query = query.neq('id', excludeId)
    }

    const { data } = await query.limit(1).maybeSingle()
    if (data) return data
  }

  return null
}

export async function createCompany(
  input: CreateCompanyInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const validated = createCompanySchema.parse(input)
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté pour ajouter une entreprise' }
    }

    const duplicate = await findDuplicate(user.id, validated.website, validated.registrationId)
    if (duplicate) {
      return {
        success: false,
        error: `Cette entreprise existe déjà : ${duplicate.name}`,
        data: { id: duplicate.id },
      }
    }

    // Sans étape choisie, l'entreprise arrive dans l'étape par défaut (« À qualifier »)
    let stageId = validated.stageId ?? null
    if (!stageId) {
      const { data: defaultStage } = await supabase
        .from('pipeline_stages')
        .select('id')
        .eq('user_id', user.id)
        .eq('is_default', true)
        .maybeSingle()
      stageId = defaultStage?.id ?? null
    }

    const hasStack = !!validated.detectedStack?.length

    // Pré-remplie depuis le registre : les données officielles sont relues ici plutôt que
    // reçues du navigateur. Une entreprise opposée à la prospection n'est pas enrichie.
    const registry =
      validated.registryLookup && validated.registrationId
        ? await fetchRegistryRecord(validated.registrationId)
        : null
    const official = registry && !blockedReason(registry) ? registry : null

    const { data, error } = await supabase
      .from('companies')
      .insert({
        user_id: user.id,
        origin: 'manual',
        name: validated.name,
        website: validated.website,
        registration_id: validated.registrationId,
        sector: validated.sector,
        size_category: validated.sizeCategory ?? null,
        city: validated.city,
        postal_code: validated.postalCode,
        stage_id: stageId,
        // Ajout à la main : en démarche tout de suite, sauf si l'utilisateur a décoché (lot 1.8b)
        engaged_at: validated.startProspecting === false ? null : new Date().toISOString(),
        source_id: validated.sourceId ?? null,
        notes: validated.notes,
        estimated_amount: validated.estimatedAmount ?? null,
        next_action: validated.nextAction,
        detected_stack: validated.detectedStack ?? [],
        stack_detected_at: hasStack ? new Date().toISOString() : null,
        ...(official && {
          naf_code: official.nafCode,
          headcount_code: official.headcountCode,
          founded_on: official.foundedOn,
          revenue: official.finances?.revenue ?? null,
          net_income: official.finances?.netIncome != null ? Math.round(official.finances.netIncome) : null,
          finances_year: official.finances?.year ?? null,
        }),
      })
      .select('id')
      .single()

    if (error || !data) {
      if (error?.code === UNIQUE_VIOLATION) {
        return { success: false, error: 'Une entreprise avec ce site ou ce SIREN existe déjà' }
      }
      console.error('Create company error:', error)
      return { success: false, error: 'Impossible d\'ajouter l\'entreprise' }
    }

    if (official && validated.addDirectors && official.directors.length > 0) {
      const { error: contactsError } = await supabase.from('company_contacts').insert(
        official.directors.map((director) => ({
          user_id: user.id,
          company_id: data.id,
          first_name: director.firstName,
          last_name: director.lastName,
          role: director.role,
          is_decision_maker: true,
          data_source: 'recherche-entreprises',
        }))
      )
      if (contactsError) console.error('Create company directors error:', contactsError)
    }

    captureServerEvent(user.id, 'company_created', {
      from_registry: !!official,
      has_website: !!validated.website,
      has_stack: hasStack,
      has_stage: !!validated.stageId,
    })

    revalidatePath('/companies')
    return { success: true, data: { id: data.id } }
  } catch (error) {
    const message = validationMessage(error)
    if (!message) console.error('Create company error:', error)
    return { success: false, error: message ?? 'Une erreur est survenue lors de l\'ajout' }
  }
}

export async function updateCompany(
  companyId: string,
  input: UpdateCompanyInput
): Promise<ActionResult> {
  try {
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté pour modifier une entreprise' }
    }

    // L'identifiant officiel se lit selon le pays de la fiche : SIREN, numéro BCE pour une fiche belge importée…
    const { data: current } = await supabase
      .from('companies')
      .select('country')
      .eq('id', companyId)
      .eq('user_id', user.id)
      .maybeSingle()
    const country = current?.country ?? DEFAULT_COUNTRY
    const validated = companySchemaFor(country).partial().parse(input)

    const duplicate = await findDuplicate(
      user.id,
      validated.website,
      validated.registrationId,
      companyId,
      country
    )
    if (duplicate) {
      return { success: false, error: `Cette entreprise existe déjà : ${duplicate.name}` }
    }

    const update: CompanyUpdate = {}
    if (validated.name !== undefined) update.name = validated.name
    if (validated.website !== undefined) update.website = validated.website
    if (validated.registrationId !== undefined) update.registration_id = validated.registrationId
    if (validated.sector !== undefined) update.sector = validated.sector
    if (validated.sizeCategory !== undefined) update.size_category = validated.sizeCategory
    if (validated.city !== undefined) update.city = validated.city
    if (validated.postalCode !== undefined) update.postal_code = validated.postalCode
    if (validated.stageId !== undefined) update.stage_id = validated.stageId
    if (validated.sourceId !== undefined) update.source_id = validated.sourceId
    if (validated.notes !== undefined) update.notes = validated.notes
    if (validated.estimatedAmount !== undefined) update.estimated_amount = validated.estimatedAmount
    if (validated.nextAction !== undefined) update.next_action = validated.nextAction
    if (validated.detectedStack !== undefined) {
      update.detected_stack = validated.detectedStack
      update.stack_detected_at = new Date().toISOString()
    }

    const { data, error } = await supabase
      .from('companies')
      .update(update)
      .eq('id', companyId)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle()

    if (error) {
      if (error.code === UNIQUE_VIOLATION) {
        return { success: false, error: 'Une entreprise avec ce site ou ce SIREN existe déjà' }
      }
      console.error('Update company error:', error)
      return { success: false, error: 'Impossible de mettre à jour l\'entreprise' }
    }

    if (!data) {
      return { success: false, error: 'Entreprise introuvable' }
    }

    revalidatePath('/companies')
    revalidatePath('/pipeline')
    revalidatePath(`/companies/${companyId}`)
    return { success: true }
  } catch (error) {
    const message = validationMessage(error)
    if (!message) console.error('Update company error:', error)
    return { success: false, error: message ?? 'Une erreur est survenue lors de la mise à jour' }
  }
}

/**
 * Change l'étape du pipeline (liste et fiche)
 */
export async function updateCompanyStage(
  companyId: string,
  stageId: string | null
): Promise<ActionResult> {
  return updateCompany(companyId, { stageId })
}

/**
 * « Commencer à prospecter » (lot 1.8b) : l'entreprise découverte entre dans le suivi commercial.
 * Avec une étape choisie (liste « Choisir une étape… »), elle y va directement ; « Hors cible » l'écarte
 * sans la mettre en démarche (elle reste connue, donc les recherches ne la reproposent pas).
 * Sans étape : encore dans l'étape d'arrivée, elle passe dans « À contacter » (ou l'étape en cours
 * suivante). L'entrée est notée dans sa chronologie.
 */
export async function startProspecting(companyId: string, stageId?: string): Promise<ActionResult> {
  try {
    const user = await getAuthUser()
    if (!user) return { success: false, error: 'Vous devez être connecté' }
    const supabase = await createClient()

    const [{ data: company }, { data: stages }] = await Promise.all([
      supabase.from('companies').select('id, stage_id, engaged_at').eq('id', companyId).eq('user_id', user.id).maybeSingle(),
      supabase.from('pipeline_stages').select('id, name, kind, role, order, is_default').eq('user_id', user.id),
    ])
    if (!company) return { success: false, error: 'Entreprise introuvable' }

    const chosen = stageId ? (stages ?? []).find((stage) => stage.id === stageId) : undefined
    if (stageId && !chosen) return { success: false, error: 'Étape introuvable' }

    // « Hors cible » : découverte écartée, pas de démarche
    if (chosen?.kind === 'excluded') {
      const { error } = await supabase
        .from('companies')
        .update({ stage_id: chosen.id })
        .eq('id', companyId)
        .eq('user_id', user.id)
      if (error) {
        console.error('Exclude discovery error:', error)
        return { success: false, error: 'Impossible de changer l\'étape' }
      }
      captureServerEvent(user.id, 'discovery_excluded')
      revalidateProspecting(companyId)
      return { success: true }
    }

    if (company.engaged_at) {
      return chosen ? updateCompanyStage(companyId, chosen.id) : { success: true }
    }

    const target = chosen ?? prospectingStage((stages ?? []) as MeaningStage[], company.stage_id)
    const { error } = await supabase
      .from('companies')
      .update({ engaged_at: new Date().toISOString(), ...(target ? { stage_id: target.id } : {}) })
      .eq('id', companyId)
      .eq('user_id', user.id)
    if (error) {
      console.error('Start prospecting error:', error)
      return { success: false, error: 'Impossible de commencer la prospection' }
    }

    await noteSystemEvent(supabase, user.id, companyId, 'Ajoutée au suivi commercial')
    captureServerEvent(user.id, 'prospecting_started', { stage_moved: !!target, stage_chosen: !!chosen })
    revalidateProspecting(companyId)
    return { success: true }
  } catch (error) {
    console.error('Start prospecting error:', error)
    return { success: false, error: 'Impossible de commencer la prospection' }
  }
}

/**
 * « Retirer du suivi » : l'entreprise redevient une découverte. Échanges, étape et historique sont
 * gardés ; la sortie est notée dans sa chronologie.
 */
export async function stopProspecting(companyId: string): Promise<ActionResult> {
  try {
    const user = await getAuthUser()
    if (!user) return { success: false, error: 'Vous devez être connecté' }
    const supabase = await createClient()

    const { data, error } = await supabase
      .from('companies')
      .update({ engaged_at: null })
      .eq('id', companyId)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('Stop prospecting error:', error)
      return { success: false, error: 'Impossible de retirer l\'entreprise du suivi' }
    }
    if (!data) return { success: false, error: 'Entreprise introuvable' }

    await noteSystemEvent(supabase, user.id, companyId, 'Retirée du suivi commercial')
    captureServerEvent(user.id, 'prospecting_stopped')
    revalidateProspecting(companyId)
    return { success: true }
  } catch (error) {
    console.error('Stop prospecting error:', error)
    return { success: false, error: 'Impossible de retirer l\'entreprise du suivi' }
  }
}

// Entrée ou sortie du suivi, dans la chronologie de la fiche (exclue des compteurs d'échanges)
async function noteSystemEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  companyId: string,
  subject: string
) {
  const { error } = await supabase
    .from('company_interactions')
    .insert({ user_id: userId, company_id: companyId, type: 'system_event', status: 'done', subject })
  if (error) console.error('System event error:', error)
}

function revalidateProspecting(companyId: string) {
  revalidatePath('/companies')
  revalidatePath('/pipeline')
  revalidatePath('/dashboard')
  revalidatePath(`/companies/${companyId}`)
}

/**
 * Segment choisi à la main, ou « auto » pour le laisser deviner par la base
 * (trigger set_company_segment)
 */
export async function updateCompanySegment(
  companyId: string,
  segment: CompanySegment | null | 'auto'
): Promise<ActionResult> {
  try {
    if (segment !== 'auto' && segment !== null && !(SEGMENTS as readonly string[]).includes(segment)) {
      return { success: false, error: 'Segment inconnu' }
    }
    const supabase = await createClient()
    const user = await getAuthUser()
    if (!user) return { success: false, error: 'Vous devez être connecté' }

    const update: CompanyUpdate =
      segment === 'auto' ? { segment_set_by: 'auto' } : { segment, segment_set_by: 'manual' }

    const { data, error } = await supabase
      .from('companies')
      .update(update)
      .eq('id', companyId)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle()

    if (error || !data) {
      if (error) console.error('Update company segment error:', error)
      return { success: false, error: 'Impossible de changer le segment' }
    }

    revalidatePath('/companies')
    revalidatePath('/pipeline')
    revalidatePath(`/companies/${companyId}`)
    revalidatePath('/people')
    return { success: true }
  } catch (error) {
    console.error('Update company segment error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * Supprime l'entreprise ; contacts, signaux, qualifications, échanges et relances
 * associés sont supprimés en cascade par la base
 */
export async function deleteCompany(companyId: string): Promise<ActionResult> {
  try {
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté pour supprimer une entreprise' }
    }

    const { error } = await supabase
      .from('companies')
      .delete()
      .eq('id', companyId)
      .eq('user_id', user.id)

    if (error) {
      console.error('Delete company error:', error)
      return { success: false, error: 'Impossible de supprimer l\'entreprise' }
    }

    revalidatePath('/companies')
    return { success: true }
  } catch (error) {
    console.error('Delete company error:', error)
    return { success: false, error: 'Une erreur est survenue lors de la suppression' }
  }
}

/**
 * Analyse le site d'une entreprise déjà enregistrée et garde le résultat.
 * La base ajoute ou retire alors le signal « Stack technique compatible »
 * (trigger sync_tech_stack_on_company_change) et recalcule le score.
 */
/**
 * Analyse le site de l'entreprise : technologies utilisées, et SIREN lu dans ses
 * mentions légales. Avec le SIREN, la fiche officielle complète ce qui manque
 * (taille, secteur, ancienneté, chiffre d'affaires, dirigeants) sans écraser
 * ce que l'utilisatrice a saisi.
 */
export async function analyzeCompanyWebsite(
  companyId: string
): Promise<ActionResult<{ detected: string[]; siren: string | null; completed: string[]; cached?: boolean }>> {
  try {
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    const { data: company, error: readError } = await supabase
      .from('companies')
      .select('website, website_audited_at, website_audit_url, detected_stack, country, registration_id, sector, naf_code, headcount_code, size_category, founded_on, city, postal_code')
      .eq('id', companyId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (readError) return { success: false, error: "Impossible de charger les données du diagnostic." }
    if (!company) return { success: false, error: 'Entreprise introuvable' }
    if (!company.website) return { success: false, error: 'Renseignez d\'abord le site web de l\'entreprise' }

    if (company.website_audit_url && company.website_audited_at && Date.now() - Date.parse(company.website_audited_at) < 86_400_000) {
      return { success: true, data: { detected: company.detected_stack, siren: company.registration_id, completed: [], cached: true } }
    }
    await reserveWebsiteAudit()
    const site = await analyzeSite(company.website)
    // Constats sur la page d'accueil (signaux propres à certains métiers, voir site-observations.ts)
    const observations = observeSite(site.url, site.html)
    const update: CompanyUpdate = {
      detected_stack: site.detected, stack_detected_at: site.checkedAt,
      website_audit_url: site.url, website_audited_at: site.checkedAt,
      website_observations: observations, website_observed_at: observations.observedAt,
    }
    const completed: string[] = []

    // SIREN : celui de la fiche, sinon celui des mentions légales du site. Hors de France (fiche importée),
    // pas de registre français : le numéro de la fiche est un autre identifiant (numéro BCE en Belgique…)
    const siren = !usesSiren(company.country)
      ? null
      : (company.registration_id ?? (await findSirenOnSite(site.url, site.html)))
    const registry = siren ? await fetchRegistryRecord(siren) : null

    if (registry && !registry.isNonDiffusible) {
      if (!company.registration_id) {
        update.registration_id = registry.siren
        completed.push('SIREN')
      }
      if (!company.sector && registry.sector) update.sector = registry.sector
      if (!company.naf_code && registry.nafCode) update.naf_code = registry.nafCode
      if (!company.headcount_code && registry.headcountCode) update.headcount_code = registry.headcountCode
      if (!company.size_category && registry.sizeCategory) {
        update.size_category = registry.sizeCategory
        completed.push('taille')
      }
      if (!company.founded_on && registry.foundedOn) {
        update.founded_on = registry.foundedOn
        completed.push('date de création')
      }
      if (!company.city && registry.city) update.city = registry.city
      if (!company.postal_code && registry.postalCode) update.postal_code = registry.postalCode
      // Les chiffres publiés sont toujours mis à jour : ce sont ceux du dernier exercice
      if (registry.finances) {
        update.revenue = registry.finances.revenue
        update.net_income = registry.finances.netIncome != null ? Math.round(registry.finances.netIncome) : null
        update.finances_year = registry.finances.year
        completed.push('chiffre d\'affaires')
      }
    }

    const { error, data: saved } = await supabase.from('companies').update(update)
      .eq('id', companyId).eq('user_id', user.id).eq('website', company.website).select('id').maybeSingle()
    if (!error && !saved) return { success: false, error: 'Le site de la fiche a changé. Rechargez la page.' }


    if (error) {
      if (error.code === UNIQUE_VIOLATION) {
        return { success: false, error: 'Le SIREN trouvé sur ce site est déjà celui d\'une autre de vos entreprises' }
      }
      console.error('Analyze company website error:', error)
      return { success: false, error: 'Impossible d\'enregistrer l\'analyse' }
    }

    // Dirigeants ajoutés comme contacts, seulement si la fiche n'a encore aucun contact
    if (registry && !registry.isNonDiffusible && registry.directors.length > 0) {
      const { count } = await supabase
        .from('company_contacts')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .eq('user_id', user.id)

      if (count === 0) {
        const { error: contactsError } = await supabase.from('company_contacts').insert(
          registry.directors.map((director) => ({
            user_id: user.id,
            company_id: companyId,
            first_name: director.firstName,
            last_name: director.lastName,
            role: director.role,
            is_decision_maker: true,
            data_source: 'recherche-entreprises',
          }))
        )
        if (contactsError) console.error('Analyze company directors error:', contactsError)
        else completed.push('dirigeants')
      }
    }

    revalidatePath(`/companies/${companyId}`)
    revalidatePath('/companies')
    revalidatePath('/pipeline')
    return { success: true, data: { detected: site.detected, siren: registry?.siren ?? null, completed } }
  } catch (error) {
    if (error instanceof StackDetectionError) {
      return { success: false, error: error.message }
    }
    console.error('Analyze company website error:', error)
    return { success: false, error: 'Impossible d\'analyser le site' }
  }
}
