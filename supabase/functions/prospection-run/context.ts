import { UserFacingError } from '../_shared/errors.ts'

// Types et outils partagés par l'orchestration et les détecteurs

// tech_users (recherche par technologie) : retirée le 19/11/2026, gardée pour lire l'historique
// profile_search : recherches enregistrées (prospect_strategies), lancées à chaque passage s'il y en a
// company_watch : veille des entreprises déjà suivies (BODACC, registre), à chaque passage complet
// recent_takeovers : reprises de commerces (BODACC « Ventes et cessions »), source à cocher
export type SourceKey = 'job_postings' | 'recent_creations' | 'recent_takeovers' | 'tech_users' | 'profile_search' | 'company_watch'

// Intermédiaires acceptés dans les offres d'emploi (prospection_settings.accepted_intermediaries)
export type Intermediary = 'consulting' | 'recruiters' | 'platforms' | 'staffing'

export type Settings = {
  departments: string[]
  excluded_naf_sections: string[]
  accepted_intermediaries: Intermediary[]
  max_companies_per_run: number
  sources: SourceKey[]
  bodacc_cursor: string | null
  bodacc_takeovers_cursor: string | null
  job_postings_cursor: string | null
}

export type Context = {
  userId: string
  professionKey: string | null
  stageId: string | null
  sourceId: string | null
  excludedKeywords: string[]
  // Mots-clés de recherche du client idéal (criteria.search_keywords) : intitulés de poste
  searchKeywords: string[]
  // Surcharge des poids des signaux par le client idéal (icp_profiles.signal_weights)
  signalWeights: Record<string, number>
  // Tailles idéales et acceptées du client idéal ; null = pas de préférence
  sizeCategories: string[] | null
  // Technologies recherchées par le client idéal (criteria.tech_stack)
  techStack: string[]
  // « Lancer cette recherche » : une seule recherche enregistrée
  strategyId?: string
  // Passage en cours (companies.pipeline_run_id des entreprises ajoutées)
  runId?: string
}

// Résultat d'un détecteur, enregistré dans pipeline_runs.details.sources
export type SourceStats = {
  seen: number
  created: number
  skipped: number
  // Signaux ajoutés à des entreprises déjà suivies (ex. elle recrute à nouveau)
  signalsAdded: number
  // Offres sans nom d'entreprise gardées pour être identifiées à la main
  unidentified: number
  skipReasons: Record<string, number>
  createdCompanies: { id: string; name: string }[]
  since?: string | null
  until?: string | null
  error?: string
}

export function newSourceStats(): SourceStats {
  return { seen: 0, created: 0, skipped: 0, signalsAdded: 0, unidentified: 0, skipReasons: {}, createdCompanies: [] }
}

export function skip(stats: SourceStats, reason: string) {
  stats.skipped++
  stats.skipReasons[reason] = (stats.skipReasons[reason] ?? 0) + 1
}

// Nombre de nouvelles entreprises encore autorisées pendant ce passage,
// partagé entre les sources (la première servie est la plus utile)
export type Budget = { remaining: number }

// Erreur dont le message peut être montré tel quel à l'utilisateur (commune aux fonctions)
export { UserFacingError }

// Coupures réseau, délais dépassés : passagères, il suffit de relancer
const NETWORK_ERROR = /error sending request|connection (reset|refused|error)|network|timed? ?out|fetch failed|dns/i

/**
 * Message montré dans l'historique : compréhensible, sans détail technique
 * (le détail reste dans les journaux de la fonction)
 */
export function errorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return error.message
  const detail = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  if (NETWORK_ERROR.test(detail)) {
    return 'Un service en ligne n\'a pas répondu (coupure passagère) : relancez la recherche dans un instant'
  }
  return 'Erreur inattendue pendant la recherche : relancez-la, et prévenez-nous si elle se répète'
}
