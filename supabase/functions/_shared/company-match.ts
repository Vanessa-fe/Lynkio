// Règle unique des doublons : forme des candidats et des correspondances, côté TypeScript.
// La règle elle-même vit dans la base (fonction SQL match_companies, migration 00099) ; ce fichier traduit
// seulement entre les deux. Partagé par Next (src/lib/services/companies.ts) et par les fonctions Supabase
// (prospection-run/store.ts). Sans import : testé par `npm run check` (src/lib/__checks__/company-match.check.ts).

/** Entreprise à reconnaître. Tout est facultatif : un nom seul suffit (rapprochement probable). */
export type CompanyCandidate = {
  name?: string | null
  website?: string | null
  // Déjà normalisé (normalizeRegistrationId) : SIREN, numéro BCE…
  registrationId?: string | null
  // Code ISO ; sans lui, FR pour l'identifiant officiel et aucune contrainte de pays pour le nom
  country?: string | null
  // En modification : la fiche elle-même n'est pas un doublon
  excludeId?: string | null
}

/**
 * Comment la fiche a été reconnue : même identifiant officiel (registration) ou même site (domain), deux
 * critères certains ; ou même nom sans contradiction (name), un critère probable.
 */
export type MatchedBy = 'registration' | 'domain' | 'name'

export type CompanyMatch = { companyId: string; name: string; matchedBy: MatchedBy }

type MatchRow = { candidate_index: number; company_id: string; company_name: string; matched_by: string }

const MATCHED_BY: readonly string[] = ['registration', 'domain', 'name'] satisfies MatchedBy[]

/** Candidats au format attendu par la fonction SQL (noms de colonnes de la base) */
export function toSqlCandidates(candidates: CompanyCandidate[]) {
  return candidates.map((candidate) => ({
    name: candidate.name ?? null,
    website: candidate.website ?? null,
    registration_id: candidate.registrationId ?? null,
    country: candidate.country ?? null,
    exclude_id: candidate.excludeId ?? null,
  }))
}

/** Une correspondance par candidat, dans l'ordre des candidats ; null quand la fiche n'est pas connue */
export function toMatches(rows: MatchRow[], count: number): (CompanyMatch | null)[] {
  const matches: (CompanyMatch | null)[] = Array.from({ length: count }, () => null)
  for (const row of rows) {
    if (row.candidate_index < 0 || row.candidate_index >= count || !MATCHED_BY.includes(row.matched_by)) continue
    matches[row.candidate_index] = {
      companyId: row.company_id,
      name: row.company_name,
      matchedBy: row.matched_by as MatchedBy,
    }
  }
  return matches
}

/** Identifiant officiel ou site : la même entreprise, sans aucun doute */
export function isCertainMatch(match: CompanyMatch | null): match is CompanyMatch {
  return match !== null && match.matchedBy !== 'name'
}
