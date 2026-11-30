// Veille des entreprises déjà suivies : à chaque passage complet, Sophie vérifie quelques
// entreprises (les moins récemment vérifiées) dans les sources officielles et gratuites, sans IA :
//   - BODACC : nouveau dirigeant, siège transféré ;
//   - registre : nouvel établissement.
// Aucune entreprise n'est créée : la veille ajoute seulement des signaux prouvés (annonce ou fiche
// officielle, avec sa date). Une source qui ne répond pas n'arrête ni la veille ni le passage.

import type { SupabaseClient } from '@supabase/supabase-js'
import { newSourceStats, skip, type Context, type SourceStats } from './context.ts'
import { fetchBodaccChanges, fetchRegistryEstablishments } from './sources.ts'
import { daysAgo, toTitleCase } from './rules.ts'
import { insertSignal } from './store.ts'
import {
  COMPANY_EVENT_WINDOW_DAYS,
  bodaccAdministration,
  bodaccChangeText,
  bodaccHeadquartersCity,
  classifyBodaccChange,
  leaderChange,
  eventExpiry,
  recentBranches,
  type CompanyEventType,
} from '../_shared/company-events.ts'

// Entreprises vérifiées au plus par passage, et délai avant de revérifier la même
const WATCH_PER_RUN = 30
const RECHECK_DAYS = 7
const SIREN = /^\d{9}$/

type WatchedCompany = { id: string; name: string; registration_id: string | null; founded_on: string | null }

export async function watchCompanyEvents(admin: SupabaseClient, context: Context): Promise<SourceStats> {
  const stats = newSourceStats()
  const recheckBefore = new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString()

  const { data, error } = await admin
    .from('companies')
    .select('id, name, registration_id, founded_on')
    .eq('user_id', context.userId)
    .eq('country', 'FR')
    .not('registration_id', 'is', null)
    .or(`events_checked_at.is.null,events_checked_at.lt.${recheckBefore}`)
    .order('events_checked_at', { ascending: true, nullsFirst: true })
    .limit(WATCH_PER_RUN)
  if (error) throw error

  const since = daysAgo(COMPANY_EVENT_WINDOW_DAYS)
  for (const company of (data ?? []) as WatchedCompany[]) {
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

    const { error: updateError } = await admin
      .from('companies')
      .update({ events_checked_at: new Date().toISOString() })
      .eq('id', company.id)
      .eq('user_id', context.userId)
    if (updateError) console.error('watch checked_at', updateError)
  }

  return stats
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

  // Les annonces arrivent de la plus récente à la plus ancienne
  for (const record of records) {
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
