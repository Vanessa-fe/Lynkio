// Veille des entreprises déjà suivies : à chaque passage complet, Sophie vérifie quelques
// entreprises (les moins récemment vérifiées) dans les sources officielles et gratuites, sans IA :
//   - BODACC : nouveau dirigeant, siège transféré, reprise d'un commerce ;
//   - registre : nouvel établissement ;
//   - site (quand il est connu) : constats sur la page d'accueil, propres à certains métiers.
// Aucune entreprise n'est créée : la veille ajoute seulement des signaux prouvés (annonce ou fiche
// officielle, avec sa date). Une source qui ne répond pas n'arrête ni la veille ni le passage.

import type { SupabaseClient } from '@supabase/supabase-js'
import { newSourceStats, skip, type Context, type SourceStats } from './context.ts'
import { fetchBoampAwards, fetchBodaccChanges, fetchRegistryCompany, fetchRegistryEstablishments, type RegistryCompany } from './sources.ts'
import { daysAgo, sizeCategoryFromHeadcount, toTitleCase } from './rules.ts'
import { insertSignal } from './store.ts'
import { takeoverSignal } from './detect-takeovers.ts'
import { publicPage } from '../_shared/public-page.ts'
import { observeSite } from '../_shared/site-observations.ts'
import {
  COMPANY_EVENT_WINDOW_DAYS,
  bodaccAdministration,
  bodaccChangeText,
  bodaccHeadquartersCity,
  classifyBodaccChange,
  leaderChange,
  HEADCOUNT_LABELS,
  eventExpiry,
  headcountGrew,
  isContractWinner,
  readTakeover,
  revenueGrowth,
  recentBranches,
  type CompanyEventType,
} from '../_shared/company-events.ts'

// Entreprises vérifiées au plus par passage, et délai avant de revérifier la même
const WATCH_PER_RUN = 30
const RECHECK_DAYS = 7
// Temps maximal de la veille dans un passage : au-delà, les entreprises restantes attendent le suivant
// (la fonction a une durée limitée ; les recherches passent avant)
const WATCH_MAX_MS = 45_000
const SIREN = /^\d{9}$/
// Sites relus au plus par passage, délai avant de relire le même, et temps maximal
const SITES_PER_RUN = 15
const SITE_RECHECK_DAYS = 30
const SITES_MAX_MS = 20_000

type WatchedCompany = {
  id: string
  name: string
  registration_id: string | null
  founded_on: string | null
  headcount_code: string | null
  revenue: number | null
  finances_year: number | null
}

// Les signaux de croissance n'ont pas de date d'événement précise : valables un an après leur constat
const GROWTH_VALIDITY_DAYS = 365

export async function watchCompanyEvents(admin: SupabaseClient, context: Context): Promise<SourceStats> {
  const stats = newSourceStats()
  const recheckBefore = new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString()

  const { data, error } = await admin
    .from('companies')
    .select('id, name, registration_id, founded_on, headcount_code, revenue, finances_year')
    .eq('user_id', context.userId)
    .eq('country', 'FR')
    .not('registration_id', 'is', null)
    .or(`events_checked_at.is.null,events_checked_at.lt.${recheckBefore}`)
    .order('events_checked_at', { ascending: true, nullsFirst: true })
    .limit(WATCH_PER_RUN)
  if (error) throw error

  const since = daysAgo(COMPANY_EVENT_WINDOW_DAYS)
  const deadline = Date.now() + WATCH_MAX_MS
  for (const company of (data ?? []) as WatchedCompany[]) {
    if (Date.now() > deadline) break
    const siren = company.registration_id?.replace(/\s/g, '') ?? ''
    if (!SIREN.test(siren)) continue
    stats.seen++

    try {
      stats.signalsAdded += await checkBodacc(admin, context, company, siren, since)
    } catch (cause) {
      console.error('watch bodacc', company.id, cause)
      skip(stats, 'BODACC indisponible pour une vérification')
    }
    try {
      stats.signalsAdded += await checkEstablishments(admin, context, company, siren)
    } catch (cause) {
      console.error('watch registry', company.id, cause)
      skip(stats, 'Registre indisponible pour une vérification')
    }
    let registry: RegistryCompany | null = null
    try {
      registry = await fetchRegistryCompany(siren)
      if (registry) stats.signalsAdded += await checkGrowth(admin, context, company, siren, registry)
    } catch (cause) {
      console.error('watch growth', company.id, cause)
      skip(stats, 'Registre indisponible pour une vérification')
    }
    try {
      const siret = registry?.siege?.siret
      if (siret) stats.signalsAdded += await checkPublicContracts(admin, context, company, registry!, siret, since)
    } catch (cause) {
      console.error('watch boamp', company.id, cause)
      skip(stats, 'BOAMP indisponible pour une vérification')
    }

    const { error: updateError } = await admin
      .from('companies')
      .update({ events_checked_at: new Date().toISOString() })
      .eq('id', company.id)
      .eq('user_id', context.userId)
    if (updateError) console.error('watch checked_at', updateError)
  }

  try {
    stats.signalsAdded += await checkWebsites(admin, context, stats)
  } catch (cause) {
    console.error('watch websites', cause)
    skip(stats, 'Sites indisponibles pour une vérification')
  }

  return stats
}

/**
 * Constats sur la page d'accueil des entreprises dont le site est connu (toutes, même hors de
 * France) ; la base transforme les constats en signaux (sync_website_observation_signals).
 */
async function checkWebsites(admin: SupabaseClient, context: Context, stats: SourceStats): Promise<number> {
  const recheckBefore = new Date(Date.now() - SITE_RECHECK_DAYS * 86_400_000).toISOString()
  const { data, error } = await admin
    .from('companies')
    .select('id, website')
    .eq('user_id', context.userId)
    .not('website', 'is', null)
    .neq('website', '')
    .or(`website_observed_at.is.null,website_observed_at.lt.${recheckBefore}`)
    .order('website_observed_at', { ascending: true, nullsFirst: true })
    .limit(SITES_PER_RUN)
  if (error) throw error

  const deadline = Date.now() + SITES_MAX_MS
  let observed = 0
  for (const company of (data ?? []) as { id: string; website: string }[]) {
    if (Date.now() > deadline) break
    let observations
    try {
      const page = await publicPage(company.website)
      observations = observeSite(page.finalUrl, page.html)
    } catch (cause) {
      // Site injoignable ou lecture refusée : on réessaiera au prochain délai, sans rien conclure
      console.error('watch website read', company.website, cause instanceof Error ? cause.message : cause)
      skip(stats, 'Site illisible pour une vérification')
      const { error: dateError } = await admin
        .from('companies')
        .update({ website_observed_at: new Date().toISOString() })
        .eq('id', company.id)
        .eq('user_id', context.userId)
        .eq('website', company.website)
      if (dateError) console.error('watch website date', dateError)
      continue
    }
    const { error: updateError } = await admin
      .from('companies')
      .update({ website_observations: observations, website_observed_at: observations.observedAt })
      .eq('id', company.id)
      .eq('user_id', context.userId)
      .eq('website', company.website)
    if (updateError) console.error('watch website', updateError)
    else observed += observations.signals.length
  }
  return observed
}

/** Nouveau dirigeant, siège transféré : seulement l'annonce la plus récente de chaque sorte */
async function checkBodacc(
  admin: SupabaseClient,
  context: Context,
  company: WatchedCompany,
  siren: string,
  since: string
): Promise<number> {
  const records = await fetchBodaccChanges(siren, since)
  const done = new Set<CompanyEventType>()
  let added = 0
  let takeoverDone = false

  // Les annonces arrivent de la plus récente à la plus ancienne
  for (const record of records) {
    // Reprise d'un commerce : seulement si c'est bien cette entreprise qui achète
    if (record.familleavis === 'vente') {
      const takeover = readTakeover(record)
      if (!takeoverDone && takeover?.siren === siren) {
        takeoverDone = true
        if (await insertSignal(admin, context.userId, company.id, takeoverSignal(record, takeover))) added++
      }
      continue
    }
    const text = bodaccChangeText(record)
    const administration = bodaccAdministration(record)
    for (const type of classifyBodaccChange(text, administration)) {
      if (done.has(type)) continue
      done.add(type)
      const inserted = await insertSignal(admin, context.userId, company.id, {
        type,
        dedupeKey: `bodacc:${record.id}:${type}`,
        sourceUrl: record.url_complete,
        expiresAt: eventExpiry(record.dateparution),
        evidence: {
          source: 'bodacc',
          date_parution: record.dateparution,
          descriptif: text.slice(0, 300),
          ...(type === 'headquarters_move' ? { ville: bodaccHeadquartersCity(record) } : {}),
          // Rôle nommé (« président », « gérant »…), sans le nom de la personne
          ...(type === 'manager_change' ? { role: leaderChange(administration)?.role ?? null } : {}),
        },
      })
      if (inserted) added++
    }
  }
  return added
}

/** Nouvel établissement : le plus récent seulement */
async function checkEstablishments(
  admin: SupabaseClient,
  context: Context,
  company: WatchedCompany,
  siren: string
): Promise<number> {
  const found = await fetchRegistryEstablishments(siren, company.name)
  if (!found) return 0
  const branches = recentBranches(found.establishments, found.company.date_creation ?? company.founded_on)
    .sort((a, b) => (b.date_creation ?? '').localeCompare(a.date_creation ?? ''))
  const branch = branches[0]
  if (!branch?.date_creation) return 0

  const inserted = await insertSignal(admin, context.userId, company.id, {
    type: 'branch_opened',
    dedupeKey: `registry:${branch.siret}`,
    sourceUrl: `https://annuaire-entreprises.data.gouv.fr/etablissement/${branch.siret}`,
    expiresAt: eventExpiry(branch.date_creation),
    evidence: {
      source: 'registry',
      date_debut_activite: branch.date_creation,
      siret: branch.siret,
      ville: branch.libelle_commune ? toTitleCase(branch.libelle_commune) : null,
      enseigne: branch.liste_enseignes?.[0] ?? branch.nom_commercial ?? null,
    },
  })
  return inserted ? 1 : 0
}

/**
 * Effectif et chiffre d'affaires en hausse, d'après le registre comparé à ce qui est noté sur la
 * fiche ; la fiche est ensuite mise à jour (la comparaison suivante part des nouvelles valeurs).
 */
async function checkGrowth(
  admin: SupabaseClient,
  context: Context,
  company: WatchedCompany,
  siren: string,
  registry: RegistryCompany
): Promise<number> {
  let added = 0
  const updates: Record<string, unknown> = {}
  const expiresAt = new Date(Date.now() + GROWTH_VALIDITY_DAYS * 86_400_000).toISOString()

  const headcount = registry.tranche_effectif_salarie ?? null
  if (headcount && headcount !== 'NN' && headcount !== company.headcount_code) {
    if (headcountGrew(company.headcount_code, headcount)) {
      const inserted = await insertSignal(admin, context.userId, company.id, {
        type: 'headcount_growth',
        dedupeKey: `registry:effectif:${siren}:${headcount}`,
        sourceUrl: `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`,
        expiresAt,
        evidence: {
          source: 'registry',
          avant: HEADCOUNT_LABELS[company.headcount_code ?? ''] ?? company.headcount_code,
          apres: HEADCOUNT_LABELS[headcount] ?? headcount,
          annee: (registry as { annee_tranche_effectif_salarie?: string | null }).annee_tranche_effectif_salarie ?? null,
        },
      })
      if (inserted) added++
    }
    updates.headcount_code = headcount
    updates.size_category = sizeCategoryFromHeadcount(headcount)
  }

  const latest = Object.entries(registry.finances ?? {})
    .filter(([year, values]) => /^\d{4}$/.test(year) && (values?.ca ?? 0) > 0)
    .map(([year, values]) => ({ year: Number(year), revenue: Math.round(values?.ca ?? 0), netIncome: values?.resultat_net ?? null }))
    .sort((a, b) => b.year - a.year)[0]
  if (latest && (!company.finances_year || latest.year > company.finances_year)) {
    const growth = revenueGrowth({ revenue: company.revenue, year: company.finances_year }, latest)
    if (growth) {
      const inserted = await insertSignal(admin, context.userId, company.id, {
        type: 'revenue_growth',
        dedupeKey: `registry:ca:${siren}:${growth.toYear}`,
        sourceUrl: `https://annuaire-entreprises.data.gouv.fr/donnees-financieres/${siren}`,
        expiresAt,
        evidence: { source: 'registry', ...growth },
      })
      if (inserted) added++
    }
    updates.revenue = latest.revenue
    updates.net_income = latest.netIncome != null ? Math.round(latest.netIncome) : null
    updates.finances_year = latest.year
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await admin.from('companies').update(updates).eq('id', company.id).eq('user_id', context.userId)
    if (error) console.error('watch growth update', error)
  }
  return added
}

/** Marché public remporté : le plus récent, si le BOAMP cite le SIRET du siège ET le nom de l'entreprise */
async function checkPublicContracts(
  admin: SupabaseClient,
  context: Context,
  company: WatchedCompany,
  registry: RegistryCompany,
  siret: string,
  since: string
): Promise<number> {
  const awards = await fetchBoampAwards(siret, since)
  const names = [company.name, registry.nom_complet, registry.nom_raison_sociale ?? '', registry.sigle ?? ''].filter(Boolean)
  const award = awards.find((item) => isContractWinner(item.titulaire ?? [], names))
  if (!award) return 0
  const inserted = await insertSignal(admin, context.userId, company.id, {
    type: 'public_contract_won',
    dedupeKey: `boamp:${award.idweb}`,
    sourceUrl: award.url_avis ?? `https://www.boamp.fr/pages/avis/?q=idweb:${award.idweb}`,
    expiresAt: eventExpiry(award.dateparution),
    evidence: {
      source: 'boamp',
      date_parution: award.dateparution,
      objet: award.objet?.slice(0, 200) ?? null,
      acheteur: award.nomacheteur ?? null,
    },
  })
  return inserted ? 1 : 0
}
