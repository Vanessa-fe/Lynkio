import { toMatches, toSqlCandidates, type CompanyCandidate, type CompanyMatch } from '../../../supabase/functions/_shared/company-match'
import { fail, ok, type ReadContext, type Result } from './types'

/**
 * Entreprises déjà suivies, pour une liste de candidats : la règle unique des doublons (fonction SQL
 * match_companies). Un seul appel, quel que soit le nombre de candidats (un import entier).
 * Ce qu'on fait d'une correspondance dépend de la porte d'entrée : refuser, réutiliser la fiche, ignorer.
 */
export async function matchCompanies(
  { supabase, userId }: ReadContext,
  candidates: CompanyCandidate[]
): Promise<Result<(CompanyMatch | null)[]>> {
  if (candidates.length === 0) return ok([])
  const { data, error } = await supabase.rpc('match_companies', {
    p_user_id: userId,
    p_candidates: toSqlCandidates(candidates),
  })
  if (error) {
    console.error('Match companies error:', error)
    return fail('failed', 'Impossible de vérifier si l’entreprise est déjà suivie')
  }
  return ok(toMatches(data ?? [], candidates.length))
}

/** Une seule entreprise : la fiche déjà suivie, ou null */
export async function matchCompany(ctx: ReadContext, candidate: CompanyCandidate): Promise<Result<CompanyMatch | null>> {
  const result = await matchCompanies(ctx, [candidate])
  return result.ok ? ok(result.data[0] ?? null) : result
}
