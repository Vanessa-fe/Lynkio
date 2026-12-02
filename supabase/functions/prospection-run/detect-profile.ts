// Détecteur « recherche par profil d'entreprise » (stratégies enregistrées, approches profile et partner)
//
// Pour chaque recherche active de l'utilisateur, Sophie interroge le registre officiel des entreprises
// (API Recherche d'entreprises : gratuite, sans clé, sans IA) avec les secteurs, la zone et les tailles
// choisis, page après page d'un passage à l'autre (curseur), et crée les entreprises qui conviennent.
// Aucun signal d'achat n'est inventé : la fiche dit seulement pourquoi elle correspond au profil.
//
// Toujours écartées : entreprises qui s'opposent à la prospection commerciale (registre), données
// non diffusibles, entrepreneurs individuels, siège hors de la zone, ancienneté non choisie, secteurs ignorés, mots-clés exclus,
// cabinets de recrutement et intérim (sauf si l'utilisateur les accepte), entreprises déjà connues.

import type { SupabaseClient } from '@supabase/supabase-js'
import { UserFacingError, newSourceStats, skip, type Budget, type Context, type Settings, type SourceStats } from './context.ts'
import { PROFILE_MAX_PAGE, searchRegistryByProfile, type ProfileQuery, type RegistryCompany } from './sources.ts'
import { isNonDiffusible, isSoleProprietor, matchesExcludedKeyword, toTitleCase, truncate } from './rules.ts'
import { alreadyKnownReason, insertCompany, insertDirectors, knownCompanies } from './store.ts'
import type { MatchedBy } from '../_shared/company-match.ts'

// Pages lues au plus par recherche et par passage (25 entreprises par page)
const MAX_PAGES_PER_STRATEGY = 12
const NAF_CODE = /^\d{2}\.\d{2}[A-Z]$/
const DEPARTMENT = /^(\d{2,3}|2A|2B)$/

const HEADCOUNT_CODES: Record<string, string[]> = {
  tpe: ['01', '02', '03'],
  pme: ['11', '12', '21', '22', '31'],
  eti: ['32', '41', '42', '51'],
}

// Ancienneté (même découpage que STRATEGY_AGES dans src/lib/constants/client-sectors.ts)
const AGE_RANGES = ['new', 'established', 'old'] as const
type AgeRange = (typeof AGE_RANGES)[number]

export function ageRange(dateCreation: string | null | undefined, now = new Date()): AgeRange | null {
  if (!dateCreation) return null
  const founded = new Date(dateCreation)
  if (Number.isNaN(founded.getTime())) return null
  const years = (now.getTime() - founded.getTime()) / (365.25 * 24 * 3600 * 1000)
  if (years < 2) return 'new'
  if (years < 10) return 'established'
  return 'old'
}

/** Anciennetés choisies (vide : toutes) */
export function strategyAges(strategy: Strategy): Set<AgeRange> {
  const ages = Array.isArray(strategy.filters.ages) ? strategy.filters.ages : []
  return new Set(ages.filter((age): age is AgeRange => AGE_RANGES.includes(age as AgeRange)))
}

// Régions et départements (même liste que src/lib/constants/regions.ts) : une zone « souple »
// s'étend aux autres départements des mêmes régions
const REGION_DEPARTMENTS: string[][] = [
  ['01', '03', '07', '15', '26', '38', '42', '43', '63', '69', '73', '74'],
  ['21', '25', '39', '58', '70', '71', '89', '90'],
  ['22', '29', '35', '56'],
  ['18', '28', '36', '37', '41', '45'],
  ['2A', '2B'],
  ['08', '10', '51', '52', '54', '55', '57', '67', '68', '88'],
  ['02', '59', '60', '62', '80'],
  ['75', '77', '78', '91', '92', '93', '94', '95'],
  ['14', '27', '50', '61', '76'],
  ['16', '17', '19', '23', '24', '33', '40', '47', '64', '79', '86', '87'],
  ['09', '11', '12', '30', '31', '32', '34', '46', '48', '65', '66', '81', '82'],
  ['44', '49', '53', '72', '85'],
  ['04', '05', '06', '13', '83', '84'],
  ['971'], ['972'], ['973'], ['974'], ['976'],
]

export function expandToRegions(departments: string[]): string[] {
  const chosen = new Set(departments)
  const extra = REGION_DEPARTMENTS.filter((region) => region.some((code) => chosen.has(code))).flat()
  return [...new Set([...departments, ...extra])]
}

/** Critères souples de la recherche (taille, zone, ancienneté) */
export function strategySoft(strategy: Strategy): Set<string> {
  const soft = Array.isArray(strategy.filters.soft) ? strategy.filters.soft : []
  return new Set(soft.filter((item): item is string => typeof item === 'string'))
}

export type Strategy = {
  id: string
  name: string
  approach: 'profile' | 'partner'
  filters: { naf_codes?: unknown; departments?: unknown; sizes?: unknown; ages?: unknown; soft?: unknown }
  cursor: { page?: unknown }
}

/** Département d'un code postal (Corse : 2A/2B, outre-mer : 3 chiffres) */
export function departmentFromPostalCode(postalCode: string | null | undefined): string | null {
  if (!postalCode || !/^\d{5}$/.test(postalCode)) return null
  if (postalCode.startsWith('97') || postalCode.startsWith('98')) return postalCode.slice(0, 3)
  if (postalCode.startsWith('20')) return Number(postalCode) < 20200 ? '2A' : '2B'
  return postalCode.slice(0, 2)
}

/** Requête au registre d'après les filtres de la recherche (valeurs revérifiées ici) */
export function profileQuery(strategy: Strategy, fallbackDepartments: string[]): ProfileQuery | null {
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  const nafCodes = strings(strategy.filters.naf_codes).filter((code) => NAF_CODE.test(code))
  const chosenDepartments = strings(strategy.filters.departments).filter((code) => DEPARTMENT.test(code))
  const soft = strategySoft(strategy)
  const baseDepartments = chosenDepartments.length > 0 ? chosenDepartments : fallbackDepartments
  // Zone souple : toute la région des départements choisis
  const departments = soft.has('departments') ? expandToRegions(baseDepartments) : baseDepartments
  const sizes = strings(strategy.filters.sizes).filter((size) => size in HEADCOUNT_CODES)
  if (nafCodes.length === 0 || departments.length === 0) return null

  // Taille souple : TPE, PME et ETI (le score départage)
  const effectiveSizes = soft.has('sizes') ? ['tpe', 'pme', 'eti'] : sizes.length > 0 ? sizes : ['tpe', 'pme']
  return {
    nafCodes,
    departments,
    headcountCodes: effectiveSizes.flatMap((size) => HEADCOUNT_CODES[size] ?? []),
    // Sans ETI demandée, on écarte les filiales de groupes (catégorie INSEE autre que PME)
    categories: effectiveSizes.includes('eti') ? ['PME', 'ETI'] : ['PME'],
  }
}

export async function detectProfileMatches(
  admin: SupabaseClient,
  settings: Settings,
  context: Context,
  budget: Budget
): Promise<{ stats: SourceStats; cursor: null }> {
  const stats = newSourceStats()

  let query = admin
    .from('prospect_strategies')
    .select('id, name, approach, filters, cursor')
    .eq('user_id', context.userId)
    .in('approach', ['profile', 'partner'])
    .order('created_at')
  query = context.strategyId ? query.eq('id', context.strategyId) : query.eq('is_active', true)
  const { data, error } = await query
  if (error) throw error

  const strategies = (data ?? []) as Strategy[]
  if (context.strategyId && strategies.length === 0) throw new UserFacingError('Cette recherche n’existe plus')

  for (let index = 0; index < strategies.length; index++) {
    if (budget.remaining <= 0) break
    const strategy = strategies[index]!
    // Quota partagé équitablement entre les recherches restantes
    const share = Math.ceil(budget.remaining / (strategies.length - index))
    await runStrategy(admin, settings, context, budget, stats, strategy, share)
  }

  return { stats, cursor: null }
}

async function runStrategy(
  admin: SupabaseClient,
  settings: Settings,
  context: Context,
  budget: Budget,
  stats: SourceStats,
  strategy: Strategy,
  share: number
) {
  const query = profileQuery(strategy, settings.departments)
  if (!query) {
    skip(stats, `Recherche « ${strategy.name} » incomplète (secteur ou zone manquant)`)
    return
  }

  const departments = new Set(query.departments)
  // Ancienneté souple : on n'écarte rien, le score donne des points à l'ancienneté choisie
  const ages = strategySoft(strategy).has('ages') ? new Set<AgeRange>() : strategyAges(strategy)
  const acceptsRecruiters =
    settings.accepted_intermediaries.includes('recruiters') || settings.accepted_intermediaries.includes('staffing')
  let page = typeof strategy.cursor.page === 'number' && strategy.cursor.page >= 1 ? strategy.cursor.page : 1
  let created = 0

  for (let read = 0; read < MAX_PAGES_PER_STRATEGY && created < share && budget.remaining > 0; read++) {
    const result = await searchRegistryByProfile(query, page)
    const lastPage = Math.max(result.totalPages, 1)
    // Fin des résultats (ou plafond de l'API) : on repart du début au passage suivant
    page = page >= lastPage || page >= PROFILE_MAX_PAGE ? 1 : page + 1
    if (result.results.length === 0) break

    // Déjà suivies : même SIREN, ou même nom qu'une fiche ajoutée sans SIREN (règle unique des doublons)
    const known = await knownCompanies(
      admin,
      context.userId,
      result.results.map((company) => ({ siren: company.siren, name: company.nom_raison_sociale ?? company.nom_complet }))
    )

    for (const company of result.results) {
      if (created >= share || budget.remaining <= 0) break
      stats.seen++

      const reason = exclusionReason(company, settings, context, departments, ages, acceptsRecruiters, known)
      if (reason) {
        skip(stats, reason)
        continue
      }

      const companyId = await insertCompany(
        admin,
        context,
        {
          name: company.nom_raison_sociale ?? company.nom_complet,
          registrationId: company.siren,
          website: null,
          legalForm: null,
          city: company.siege?.libelle_commune ? toTitleCase(company.siege.libelle_commune) : null,
          postalCode: company.siege?.code_postal ?? null,
          notes: truncate(`Trouvée par votre recherche « ${strategy.name} » (registre officiel des entreprises).`, 500),
          strategyId: strategy.id,
          discoveredBy: 'registry',
        },
        company
      )
      if (!companyId) {
        skip(stats, 'Déjà dans vos entreprises')
        continue
      }

      known.set(company.siren, 'registration')
      created++
      budget.remaining--
      stats.created++
      stats.createdCompanies.push({ id: companyId, name: company.nom_raison_sociale ?? company.nom_complet })
      await insertDirectors(admin, context.userId, companyId, company)
    }
  }

  const { error } = await admin
    .from('prospect_strategies')
    .update({ cursor: { page }, last_run_at: new Date().toISOString() })
    .eq('id', strategy.id)
    .eq('user_id', context.userId)
  if (error) console.error('strategy cursor', error)
}

function exclusionReason(
  company: RegistryCompany,
  settings: Settings,
  context: Context,
  departments: Set<string>,
  ages: Set<AgeRange>,
  acceptsRecruiters: boolean,
  known: Map<string, MatchedBy>
): string | null {
  const knownReason = alreadyKnownReason(known, company.siren)
  if (knownReason) return knownReason
  if (company.opposition_diffusion_commerciale) return 'Refuse la prospection commerciale (registre)'
  if ((company.statut_diffusion && company.statut_diffusion !== 'O') || isNonDiffusible(company.nom_complet)) {
    return 'Données non diffusibles'
  }
  if (isSoleProprietor(company.nature_juridique)) return 'Entrepreneur individuel'
  const department = departmentFromPostalCode(company.siege?.code_postal)
  if (!department || !departments.has(department)) return 'Siège hors de votre zone'
  if (ages.size > 0) {
    const range = ageRange(company.date_creation)
    if (!range) return 'Date de création inconnue'
    if (!ages.has(range)) return 'Ancienneté hors de votre choix'
  }
  const section = company.section_activite_principale
  if (section && settings.excluded_naf_sections.includes(section)) return 'Secteur ignoré'
  if (company.activite_principale?.startsWith('78.') && !acceptsRecruiters) return 'Cabinet de recrutement ou intérim'
  const keyword = matchesExcludedKeyword(company.nom_complet, context.excludedKeywords)
  if (keyword) return `Mot-clé exclu (${keyword})`
  return null
}
