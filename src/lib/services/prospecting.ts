import { planStartProspecting, type MeaningStage } from '@/lib/stage-meaning'
import { ownsCompany, updateCompany } from './companies'
import { fail, ok, type Result, type ServiceContext } from './types'

// Démarche commerciale : une découverte entre dans le suivi (« Commencer à prospecter ») ou en sort
// (« Retirer du suivi »). Appelé par les écrans (src/lib/actions/companies.ts), dont les actions de Sophie
// confirmées (src/lib/actions/sophie.ts). La décision (quelle étape, écarter ou non) est une fonction pure,
// planStartProspecting (src/lib/stage-meaning.ts) ; ici, seulement les lectures et les écritures.
//
// Un double clic ou deux onglets ne font pas entrer (ou sortir) la fiche deux fois : l'écriture n'a lieu que
// si la fiche est encore dans l'état de départ, et la chronologie n'est notée qu'une fois.

export type ProspectingStarted =
  | { outcome: 'excluded' } // « Hors cible » : écartée, pas en démarche
  | { outcome: 'stage_changed' } // déjà en démarche : étape changée
  | { outcome: 'already_engaged' } // déjà en démarche : rien à faire
  | { outcome: 'started'; stageMoved: boolean; stageChosen: boolean }

/**
 * Entrée ou sortie du suivi, dans la chronologie de la fiche (exclue des compteurs d'échanges). La démarche
 * est enregistrée même si la note échoue : seulement signalé dans les journaux.
 */
async function noteSystemEvent({ supabase, userId, via }: ServiceContext, companyId: string, subject: string) {
  const { error } = await supabase
    .from('company_interactions')
    .insert({ user_id: userId, company_id: companyId, type: 'system_event', status: 'done', subject, created_via: via })
  if (error) console.error('System event error:', error)
}

/** « Commencer à prospecter », avec ou sans étape choisie */
export async function startProspecting(
  ctx: ServiceContext,
  companyId: string,
  stageId?: string
): Promise<Result<ProspectingStarted>> {
  const [company, stages] = await Promise.all([
    ctx.supabase
      .from('companies')
      .select('stage_id, engaged_at')
      .eq('id', companyId)
      .eq('user_id', ctx.userId)
      .maybeSingle(),
    ctx.supabase.from('pipeline_stages').select('id, name, kind, role, order, is_default').eq('user_id', ctx.userId),
  ])
  if (company.error || stages.error) {
    console.error('Start prospecting read error:', company.error ?? stages.error)
    return fail('failed', 'Impossible de commencer la prospection')
  }
  if (!company.data) return fail('not_found', 'Entreprise introuvable')

  const plan = planStartProspecting(company.data, (stages.data ?? []) as MeaningStage[], stageId)
  switch (plan.kind) {
    case 'unknown_stage':
      return fail('not_found', 'Étape introuvable')

    case 'exclude': {
      const { error } = await ctx.supabase
        .from('companies')
        .update({ stage_id: plan.stage.id })
        .eq('id', companyId)
        .eq('user_id', ctx.userId)
      if (error) {
        console.error('Exclude discovery error:', error)
        return fail('failed', 'Impossible de changer l\'étape')
      }
      return ok({ outcome: 'excluded' })
    }

    case 'change_stage': {
      const changed = await updateCompany(ctx, companyId, { stageId: plan.stage.id })
      return changed.ok ? ok({ outcome: 'stage_changed' }) : changed
    }

    case 'nothing':
      return ok({ outcome: 'already_engaged' })

    case 'start': {
      const { data, error } = await ctx.supabase
        .from('companies')
        .update({ engaged_at: new Date().toISOString(), ...(plan.stage ? { stage_id: plan.stage.id } : {}) })
        .eq('id', companyId)
        .eq('user_id', ctx.userId)
        .is('engaged_at', null)
        .select('id')
        .maybeSingle()
      if (error) {
        console.error('Start prospecting error:', error)
        return fail('failed', 'Impossible de commencer la prospection')
      }
      // Entrée entre-temps (double clic, autre onglet) : déjà fait, rien de plus
      if (!data) return ok({ outcome: 'already_engaged' })

      await noteSystemEvent(ctx, companyId, 'Ajoutée au suivi commercial')
      return ok({ outcome: 'started', stageMoved: !!plan.stage, stageChosen: plan.chosen })
    }
  }
}

/**
 * « Retirer du suivi » : l'entreprise redevient une découverte. Échanges, étape et historique sont gardés ;
 * la sortie est notée dans sa chronologie. `stopped` : false si elle n'était déjà plus en démarche.
 */
export async function stopProspecting(ctx: ServiceContext, companyId: string): Promise<Result<{ stopped: boolean }>> {
  const { data, error } = await ctx.supabase
    .from('companies')
    .update({ engaged_at: null })
    .eq('id', companyId)
    .eq('user_id', ctx.userId)
    .not('engaged_at', 'is', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('Stop prospecting error:', error)
    return fail('failed', 'Impossible de retirer l\'entreprise du suivi')
  }
  if (!data) {
    return (await ownsCompany(ctx, companyId)) ? ok({ stopped: false }) : fail('not_found', 'Entreprise introuvable')
  }

  await noteSystemEvent(ctx, companyId, 'Retirée du suivi commercial')
  return ok({ stopped: true })
}
