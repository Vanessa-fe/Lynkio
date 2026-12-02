import {
  toMatches,
  toRefs,
  toSqlCandidates,
  type CompanyCandidate,
  type CompanyMatch,
  type CompanyRef,
} from '../../../supabase/functions/_shared/company-match'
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

/**
 * Pour un lot (import CSV) : les références de chaque candidat, fiches du compte et candidats plus haut dans le
 * lot, de la plus sûre à la moins sûre (fonction SQL match_company_refs). L'import choisit la première dont il
 * connaît la fiche.
 */
export async function matchCompanyRefs(
  { supabase, userId }: ReadContext,
  candidates: CompanyCandidate[]
): Promise<Result<CompanyRef[][]>> {
  if (candidates.length === 0) return ok([])
  const { data, error } = await supabase.rpc('match_company_refs', {
    p_user_id: userId,
    p_candidates: toSqlCandidates(candidates),
  })
  if (error) {
    console.error('Match company refs error:', error)
    return fail('failed', 'Impossible de vérifier quelles entreprises sont déjà suivies')
  }
  return ok(toRefs(data ?? [], candidates.length))
}

/**
 * La fiche appartient-elle à l'utilisatrice ? La RLS et les clés étrangères composites (company_id, user_id)
 * refusent de toute façon une fiche d'un autre compte : ce contrôle sert à donner un message clair, utile
 * aussi quand l'identifiant vient d'un assistant (MCP).
 */
export async function ownsCompany({ supabase, userId }: ReadContext, companyId: string): Promise<boolean> {
  const { data } = await supabase.from('companies').select('id').eq('id', companyId).eq('user_id', userId).maybeSingle()
  return !!data
}
