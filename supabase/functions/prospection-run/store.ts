// Écritures en base communes aux détecteurs. La fonction utilise la clé de
// service (la RLS ne s'applique pas) : chaque requête filtre ou écrit
// explicitement le user_id.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Context } from './context.ts'
import type { RegistryCompany } from './sources.ts'
import { toMatches, toSqlCandidates, type MatchedBy } from '../_shared/company-match.ts'
import {
  NAF_SECTION_LABELS,
  isNonDiffusible,
  sizeCategoryFromHeadcount,
  toTitleCase,
  truncate,
} from './rules.ts'

const MAX_DIRECTORS = 3
export const UNIQUE_VIOLATION = '23505'

export type CompanyDraft = {
  name: string
  registrationId: string | null
  website: string | null
  legalForm: string | null
  city: string | null
  postalCode: string | null
  notes: string | null
  // Si la fiche officielle manque (ex. date de début d'activité au BODACC)
  foundedOn?: string | null
  // Technologies repérées sur le site (crée le signal « stack compatible »)
  detectedStack?: string[]
  // Recherche enregistrée qui a trouvé l'entreprise (« Pourquoi cette entreprise »)
  strategyId?: string | null
  // Source qui l'a trouvée (companies.discovered_by) : officielle ou analyse par IA
  discoveredBy: DiscoverySource
}

// Sources officielles (registre, BODACC) ou analyse par l'IA de l'utilisateur (recherche par technologie)
export type DiscoverySource = 'registry' | 'bodacc' | 'tech_ai'

/**
 * Dernier exercice publié avec un chiffre d'affaires : beaucoup de petites
 * entreprises rendent leurs comptes confidentiels (CA à 0 ou absent)
 */
function latestFinances(registry: RegistryCompany | null) {
  const years = Object.entries(registry?.finances ?? {})
    .filter(([year, values]) => /^\d{4}$/.test(year) && (values?.ca ?? 0) > 0)
    .sort(([a], [b]) => Number(b) - Number(a))
  const [year, values] = years[0] ?? []
  return year && values
    ? { revenue: Math.round(values.ca ?? 0), netIncome: values.resultat_net ?? null, year: Number(year) }
    : null
}

/**
 * Entreprises déjà suivies parmi les candidats d'une page de résultats, en un seul appel : la règle unique
 * des doublons (fonction SQL match_companies, migration 00099, partagée avec les écrans). Reconnues :
 * - même SIREN (en France) ;
 * - même nom qu'une fiche sans autre SIREN ni site, par exemple ajoutée à la main sous « Dupont » quand
 *   le registre dit « DUPONT SARL ». Sans ce rapprochement, Sophie créait une seconde fiche.
 * Renvoie, par SIREN reconnu, la façon dont il l'a été.
 */
export async function knownCompanies(
  admin: SupabaseClient,
  userId: string,
  candidates: { siren: string; name?: string | null }[]
): Promise<Map<string, MatchedBy>> {
  const known = new Map<string, MatchedBy>()
  if (candidates.length === 0) return known

  const { data, error } = await admin.rpc('match_companies', {
    p_user_id: userId,
    p_candidates: toSqlCandidates(
      candidates.map(({ siren, name }) => ({ registrationId: siren, name: name ?? null, country: 'FR' }))
    ),
  })
  if (error) throw error

  toMatches(data ?? [], candidates.length).forEach((match, index) => {
    const siren = candidates[index]?.siren
    if (match && siren) known.set(siren, match.matchedBy)
  })
  return known
}

/** Raison de l'écart d'une entreprise déjà suivie (null : pas encore suivie) */
export function alreadyKnownReason(known: Map<string, MatchedBy>, siren: string): string | null {
  const matchedBy = known.get(siren)
  if (!matchedBy) return null
  return matchedBy === 'name' ? 'Déjà dans vos entreprises (même nom)' : 'Déjà dans vos entreprises'
}

/**
 * Crée l'entreprise, complétée par la fiche officielle quand on l'a.
 * Renvoie null si un index unique signale un doublon (course avec un autre ajout).
 */
export async function insertCompany(
  admin: SupabaseClient,
  context: Context,
  draft: CompanyDraft,
  registry: RegistryCompany | null
): Promise<string | null> {
  const section = registry?.section_activite_principale
  const headquarters = registry?.siege
  const finances = latestFinances(registry)
  const detectedStack = draft.detectedStack ?? []

  const { data, error } = await admin
    .from('companies')
    .insert({
      user_id: context.userId,
      origin: 'detector',
      stage_id: context.stageId,
      source_id: context.sourceId,
      name: truncate(draft.name, 200),
      country: 'FR',
      registration_id: draft.registrationId ?? registry?.siren ?? null,
      website: draft.website,
      legal_form: draft.legalForm,
      naf_code: registry?.activite_principale ?? null,
      sector: section ? (NAF_SECTION_LABELS[section] ?? null) : null,
      headcount_code: registry?.tranche_effectif_salarie ?? null,
      size_category: sizeCategoryFromHeadcount(registry?.tranche_effectif_salarie ?? null),
      // Ancienneté : affichée sur la fiche, pas utilisée pour sélectionner
      founded_on: registry?.date_creation ?? draft.foundedOn ?? null,
      city: headquarters?.libelle_commune ? toTitleCase(headquarters.libelle_commune) : draft.city,
      postal_code: headquarters?.code_postal ?? draft.postalCode,
      notes: draft.notes,
      revenue: finances?.revenue ?? null,
      net_income: finances?.netIncome != null ? Math.round(finances.netIncome) : null,
      finances_year: finances?.year ?? null,
      detected_stack: detectedStack,
      strategy_id: draft.strategyId ?? null,
      discovered_by: draft.discoveredBy,
      pipeline_run_id: context.runId ?? null,
      stack_detected_at: detectedStack.length > 0 ? new Date().toISOString() : null,
    })
    .select('id')
    .single()

  if (error) {
    if (error.code === UNIQUE_VIOLATION) return null
    throw error
  }
  return data.id
}

/**
 * Dirigeants (personnes physiques) de la fiche officielle, ajoutés comme contacts décideurs
 */
export async function insertDirectors(
  admin: SupabaseClient,
  userId: string,
  companyId: string,
  registry: RegistryCompany | null
) {
  const directors = (registry?.dirigeants ?? [])
    .filter(
      (director) =>
        director.type_dirigeant === 'personne physique' &&
        director.nom &&
        !isNonDiffusible(director.nom) &&
        !isNonDiffusible(director.prenoms)
    )
    .slice(0, MAX_DIRECTORS)

  if (directors.length === 0) return

  const { error } = await admin.from('company_contacts').insert(
    directors.map((director) => ({
      user_id: userId,
      company_id: companyId,
      // Premier prénom seulement : l'état civil liste tous les prénoms
      first_name: director.prenoms ? toTitleCase(director.prenoms.split(/\s+/)[0] ?? '') : null,
      last_name: toTitleCase(director.nom ?? ''),
      role: director.qualite ?? null,
      is_decision_maker: true,
      data_source: 'recherche-entreprises',
    }))
  )

  // Un contact manquant n'empêche pas de garder l'entreprise
  if (error) console.error('insertDirectors', error)
}

/**
 * Ajoute un signal. Renvoie false s'il existait déjà (même dedupe_key)
 */
export async function insertSignal(
  admin: SupabaseClient,
  userId: string,
  companyId: string,
  signal: {
    type: string
    dedupeKey: string
    sourceUrl: string | null
    evidence: Record<string, unknown>
    // Fin de validité (date de l'événement + durée du type) : le score l'ignore ensuite
    expiresAt?: string | null
  }
): Promise<boolean> {
  const { error } = await admin.from('company_signals').insert({
    user_id: userId,
    company_id: companyId,
    signal_type: signal.type,
    dedupe_key: signal.dedupeKey,
    source_url: signal.sourceUrl,
    evidence: signal.evidence,
    ...(signal.expiresAt ? { expires_at: signal.expiresAt } : {}),
  })

  if (!error) return true
  if (error.code === UNIQUE_VIOLATION) return false
  throw error
}
