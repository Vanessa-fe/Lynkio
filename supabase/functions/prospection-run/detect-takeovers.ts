// Détecteur « commerces tout juste repris » (BODACC « Ventes et cessions »), en option.
//
// Une société qui vient de racheter un fonds (restaurant, boutique, institut…) a un nouveau
// propriétaire qui remet souvent tout à son image : enseigne, communication, outils. Même principe
// que les créations récentes : annonces lues de la plus récente à la plus ancienne, jusqu'à la date
// du passage précédent ; seules les sociétés (pas les personnes) sont gardées ; apports et fusions
// sont écartés (readTakeover).

import type { SupabaseClient } from '@supabase/supabase-js'
import { newSourceStats, skip, type Budget, type Context, type Settings, type SourceStats } from './context.ts'
import { BODACC_PAGE_SIZE, bodaccLegalEntity, fetchBodaccSales, fetchRegistryCompany, type BodaccCreation } from './sources.ts'
import { daysAgo, isCivilCompany, isNonDiffusible, matchesExcludedKeyword, summarizeActivity, toTitleCase } from './rules.ts'
import { alreadyKnownReason, insertCompany, insertDirectors, insertSignal, knownCompanies } from './store.ts'
import { eventExpiry, readTakeover, type Takeover } from '../_shared/company-events.ts'

// Premier passage : deux semaines de reprises
const FIRST_RUN_LOOKBACK_DAYS = 14
// Garde-fou : nombre d'annonces examinées au plus par passage
const MAX_RECORDS_PER_RUN = 500

export async function detectRecentTakeovers(
  admin: SupabaseClient,
  settings: Settings,
  context: Context,
  budget: Budget
): Promise<{ stats: SourceStats; cursor: string | null }> {
  const stats = newSourceStats()
  const since = settings.bodacc_takeovers_cursor ?? daysAgo(FIRST_RUN_LOOKBACK_DAYS)
  stats.since = since
  let newest: string | null = null
  let offset = 0
  let total = Infinity

  pages: while (offset < total && stats.seen < MAX_RECORDS_PER_RUN) {
    const page = await fetchBodaccSales(settings.departments, since, offset)
    total = page.total
    offset += BODACC_PAGE_SIZE
    if (page.records.length === 0) break

    const takeovers = page.records.map((record) => ({ record, takeover: readTakeover(record) }))
    // Déjà suivies (règle unique des doublons) : le nom de l'acheteur n'est connu qu'après lecture du
    // registre, la reconnaissance se fait donc par SIREN
    const sirens = takeovers.map(({ takeover }) => takeover?.siren).filter((siren): siren is string => !!siren)
    const known = await knownCompanies(admin, context.userId, sirens.map((siren) => ({ siren })))

    for (const { record, takeover } of takeovers) {
      if (budget.remaining <= 0 || stats.seen >= MAX_RECORDS_PER_RUN) break pages
      stats.seen++
      if (!newest || record.dateparution > newest) newest = record.dateparution

      if (!takeover) {
        skip(stats, 'Apport ou fusion, pas une reprise')
        continue
      }
      if (takeover.buyerType !== 'pm') {
        skip(stats, 'Repris par une personne (entrepreneur individuel)')
        continue
      }
      if (!takeover.siren) {
        skip(stats, 'SIREN illisible')
        continue
      }
      const knownReason = alreadyKnownReason(known, takeover.siren)
      if (knownReason) {
        skip(stats, knownReason)
        continue
      }

      const reason = await processTakeover(admin, settings, context, stats, record, takeover, takeover.siren)
      if (reason) {
        skip(stats, reason)
      } else {
        known.set(takeover.siren, 'registration')
        budget.remaining--
      }
    }
  }

  stats.until = newest
  return { stats, cursor: newest }
}

/** Crée l'entreprise et son signal ; renvoie la raison de l'exclusion le cas échéant */
async function processTakeover(
  admin: SupabaseClient,
  settings: Settings,
  context: Context,
  stats: SourceStats,
  record: BodaccCreation,
  takeover: Takeover,
  siren: string
): Promise<string | null> {
  const entity = bodaccLegalEntity(record)
  if (entity && isCivilCompany(entity.formeJuridique)) return 'Société civile (SCI…)'

  const registry = await fetchRegistryCompany(siren)
  if (registry?.opposition_diffusion_commerciale) return 'Refuse la prospection commerciale (registre)'
  if (registry && isNonDiffusible(registry.nom_complet)) return 'Données non diffusibles'
  if (registry?.etat_administratif && registry.etat_administratif !== 'A') return 'Entreprise fermée'

  const section = registry?.section_activite_principale ?? null
  if (section && settings.excluded_naf_sections.includes(section)) return 'Secteur exclu'

  const name = registry?.nom_raison_sociale ?? entity?.denomination ?? record.commercant
  if (!name || isNonDiffusible(name)) return 'Nom manquant'

  const excludedKeyword = matchesExcludedKeyword(`${name} ${takeover.activity ?? ''}`, context.excludedKeywords)
  if (excludedKeyword) return `Mot-clé exclu (${excludedKeyword})`

  const city = takeover.city ?? record.ville
  const companyId = await insertCompany(
    admin,
    context,
    {
      name,
      registrationId: siren,
      website: null,
      legalForm: entity?.formeJuridique ?? null,
      city: city ? toTitleCase(city) : null,
      postalCode: takeover.postalCode ?? record.cp,
      notes: takeover.activity ? `Fonds repris : ${summarizeActivity(takeover.activity)}` : null,
      foundedOn: null,
      discoveredBy: 'bodacc',
    },
    registry
  )
  if (!companyId) return 'Déjà dans vos entreprises'

  stats.created++
  stats.createdCompanies.push({ id: companyId, name })

  await insertDirectors(admin, context.userId, companyId, registry)
  await insertSignal(admin, context.userId, companyId, takeoverSignal(record, takeover))
  return null
}

/** Signal « Reprise d'un commerce » (même forme pour la source et pour la veille) */
export function takeoverSignal(record: { id: string; dateparution: string; url_complete: string | null }, takeover: Takeover) {
  return {
    type: 'business_takeover',
    dedupeKey: `bodacc:${record.id}:business_takeover`,
    sourceUrl: record.url_complete,
    expiresAt: eventExpiry(record.dateparution),
    evidence: {
      source: 'bodacc',
      date_parution: record.dateparution,
      activite: takeover.activity,
      ville: takeover.city ? toTitleCase(takeover.city) : null,
    },
  }
}
