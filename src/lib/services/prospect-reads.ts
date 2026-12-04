import { readOpenReminders } from './reminders'
import {
  PROSPECT_COLUMNS,
  PROSPECT_CONTACT_COLUMNS,
  PROSPECT_EXCHANGE_COLUMNS,
  PROSPECT_LIMITS,
  toProspectDetail,
  toProspectMatches,
  type ProspectDetail,
  type ProspectMatch,
  type ProspectStage,
} from './prospect-read-rows'
import { fail, ok, PROSPECT_NOT_FOUND, type ReadContext, type Result } from './types'
import type { PipelineStageKind } from '@/types/models'

// Lectures d'une fiche, avec les droits de l'utilisatrice (RLS) : la recherche (fonction SQL search_prospects,
// même règle que les doublons), la fiche complète et son résumé (après une écriture). Utilisées par le serveur
// MCP (search_prospects, get_prospect, log_interaction). Les lignes sont vérifiées et converties dans
// prospect-read-rows.ts.

const READ_FAILED = 'Lecture impossible pour le moment'

export type SearchProspectsInput = {
  // Nom, site, SIREN ou numéro BCE, nom ou e-mail d'une personne ; vide : la liste
  query?: string | null
  // Natures d'étape ; vide : toutes
  stageKinds?: readonly PipelineStageKind[] | null
  // 1 à 50 (la fonction SQL borne aussi)
  limit?: number
}

export async function searchProspects(
  { supabase }: ReadContext,
  input: SearchProspectsInput
): Promise<Result<ProspectMatch[]>> {
  // La fonction ne lit que les fiches de la personne connectée (auth.uid() du jeton), RLS comprise
  const { data, error } = await supabase.rpc('search_prospects', {
    p_query: input.query?.trim() || null,
    p_stage_kinds: input.stageKinds && input.stageKinds.length > 0 ? [...input.stageKinds] : null,
    p_limit: input.limit ?? 10,
  })
  if (error) {
    console.error('Search prospects error:', error)
    return fail('failed', READ_FAILED)
  }
  return ok(toProspectMatches(data))
}

export type ProspectSummary = {
  id: string
  name: string
  stage: ProspectStage | null
  engagedAt: string | null
  lastInteractionAt: string | null
}

/** Nom, étape, démarche et dernier échange d'une fiche : ce qu'une écriture a pu changer (triggers de la base) */
export async function readProspectSummary({ supabase, userId }: ReadContext, companyId: string): Promise<Result<ProspectSummary>> {
  const { data, error } = await supabase
    .from('companies')
    .select('id, name, engaged_at, last_interaction_at, stage:pipeline_stages(name, kind)')
    .eq('id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) {
    console.error('Read prospect summary error:', error)
    return fail('failed', READ_FAILED)
  }
  if (!data) return fail('not_found', PROSPECT_NOT_FOUND)
  return ok({
    id: data.id,
    name: data.name,
    stage: data.stage ? { name: data.stage.name, kind: data.stage.kind } : null,
    engagedAt: data.engaged_at,
    lastInteractionAt: data.last_interaction_at,
  })
}

/** Une fiche : l'entreprise et son étape, ses personnes, ses derniers échanges, ses relances à faire */
export async function readProspect(ctx: ReadContext, companyId: string): Promise<Result<ProspectDetail>> {
  const { supabase, userId } = ctx
  const [company, contacts, exchanges, followUps] = await Promise.all([
    supabase.from('companies').select(PROSPECT_COLUMNS).eq('id', companyId).eq('user_id', userId).maybeSingle(),
    supabase
      .from('company_contacts')
      .select(PROSPECT_CONTACT_COLUMNS)
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .order('is_decision_maker', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(PROSPECT_LIMITS.contacts),
    supabase
      .from('company_interactions')
      .select(PROSPECT_EXCHANGE_COLUMNS)
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .neq('type', 'system_event')
      .order('occurred_at', { ascending: false })
      .limit(PROSPECT_LIMITS.exchanges),
    readOpenReminders(ctx, { companyId }),
  ])

  const error = company.error ?? contacts.error ?? exchanges.error
  if (error) {
    console.error('Read prospect error:', error)
    return fail('failed', READ_FAILED)
  }
  if (!company.data) return fail('not_found', PROSPECT_NOT_FOUND)
  if (!followUps.ok) return fail('failed', READ_FAILED)

  return ok(
    toProspectDetail({
      company: company.data,
      contacts: contacts.data ?? [],
      exchanges: exchanges.data ?? [],
      followUps: followUps.data,
    })
  )
}
