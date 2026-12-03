import type { z } from 'zod'
import { companyInteractionSchema } from '@/lib/validations/company'
import { FOREIGN_KEY_VIOLATION, isOptedOut, OPTED_OUT_MESSAGE } from '@/lib/db-errors'
import { ownsCompany } from './companies'
import { fail, ok, validate, type Result, type ServiceContext, type ServiceError } from './types'

// Échanges : note, e-mail, message LinkedIn ou WhatsApp, appel, rendez-vous. Appelé par les écrans
// (src/lib/actions/company-interactions.ts), par Sophie après confirmation, et demain par le serveur MCP
// (log_interaction).
//
// Ce que la base fait toute seule, quelle que soit la porte d'entrée (triggers) : date du dernier échange de
// la fiche, passage « en démarche », avancement de l'étape, et refus d'un échange sortant vers une personne
// opposée (migration 00098 : ce service traduit seulement ce refus en message).

export type LogInteractionData = z.input<typeof companyInteractionSchema>

export type InteractionChange = { interactionId: string; companyId: string }

/** Ce qui a été enregistré, pour les statistiques des écrans */
export type LoggedInteraction = InteractionChange & {
  type: string
  status: string
  direction: 'incoming' | 'outgoing' | null
}

export type ContactExchange = {
  type: 'linkedin_message' | 'email' | 'whatsapp'
  direction: 'outgoing' | 'incoming'
}

/** Erreur de la base lors de l'écriture d'un échange → message clair */
function writeError(error: { code?: string | null }, fallback: string): ServiceError {
  if (isOptedOut(error)) return { code: 'opted_out', message: OPTED_OUT_MESSAGE }
  if (error.code === FOREIGN_KEY_VIOLATION) {
    return { code: 'not_found', message: 'Cette personne ne fait pas partie de cette entreprise' }
  }
  console.error(fallback, error)
  return { code: 'failed', message: fallback }
}

/** Échange avec une entreprise (et, si on la connaît, une de ses personnes) */
export async function logInteraction(ctx: ServiceContext, input: LogInteractionData): Promise<Result<LoggedInteraction>> {
  const valid = validate(companyInteractionSchema, input)
  if (!valid.ok) return valid
  const interaction = valid.data

  if (!(await ownsCompany(ctx, interaction.companyId))) return fail('not_found', 'Entreprise introuvable')

  // Une note n'a pas de sens : ni entrant ni sortant
  const direction = interaction.type === 'note' ? null : (interaction.direction ?? null)

  const { data, error } = await ctx.supabase
    .from('company_interactions')
    .insert({
      user_id: ctx.userId,
      company_id: interaction.companyId,
      created_via: ctx.via,
      contact_id: interaction.contactId ?? null,
      type: interaction.type,
      status: interaction.status,
      direction,
      subject: interaction.subject,
      content: interaction.content,
      occurred_at: interaction.occurredAt.toISOString(),
    })
    .select('id')
    .single()

  if (error || !data) {
    return { ok: false, error: writeError(error ?? {}, 'Impossible d\'enregistrer l\'échange') }
  }
  return ok({
    interactionId: data.id,
    companyId: interaction.companyId,
    type: interaction.type,
    status: interaction.status,
    direction,
  })
}

/** Envoi ou réponse noté en un clic avec une personne, daté de maintenant */
export async function logContactExchange(
  ctx: ServiceContext,
  contactId: string,
  exchange: ContactExchange
): Promise<Result<InteractionChange>> {
  const { data: contact } = await ctx.supabase
    .from('company_contacts')
    .select('company_id')
    .eq('id', contactId)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (!contact) return fail('not_found', 'Personne introuvable')

  const { data, error } = await ctx.supabase
    .from('company_interactions')
    .insert({
      user_id: ctx.userId,
      company_id: contact.company_id,
      contact_id: contactId,
      created_via: ctx.via,
      type: exchange.type,
      direction: exchange.direction,
      status: 'done',
      occurred_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (error || !data) {
    return { ok: false, error: writeError(error ?? {}, 'Impossible d\'enregistrer l\'échange') }
  }
  return ok({ interactionId: data.id, companyId: contact.company_id })
}

/**
 * Le brouillon a été envoyé : il devient un échange effectué, daté de maintenant. Un brouillon WhatsApp se
 * confirme depuis le bloc WhatsApp du contact, qui tient le plafond du jour.
 */
export async function markInteractionSent(
  ctx: ServiceContext,
  interactionId: string,
  companyId: string
): Promise<Result<InteractionChange>> {
  const { data: draft } = await ctx.supabase
    .from('company_interactions')
    .select('type')
    .eq('id', interactionId)
    .eq('company_id', companyId)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (draft?.type === 'whatsapp') return fail('invalid', 'Confirmez ce message depuis le bloc WhatsApp du contact')

  const { error } = await ctx.supabase
    .from('company_interactions')
    .update({ status: 'done', occurred_at: new Date().toISOString() })
    .eq('id', interactionId)
    .eq('company_id', companyId)
    .eq('user_id', ctx.userId)
    .eq('status', 'draft')

  if (error) return { ok: false, error: writeError(error, 'Impossible de marquer le message comme envoyé') }
  return ok({ interactionId, companyId })
}

/** Suppression d'un échange ; la base remet l'étape de la fiche si l'échange l'avait fait avancer */
export async function deleteInteraction(
  ctx: ServiceContext,
  interactionId: string,
  companyId: string
): Promise<Result<InteractionChange>> {
  const { error } = await ctx.supabase
    .from('company_interactions')
    .delete()
    .eq('id', interactionId)
    .eq('company_id', companyId)
    .eq('user_id', ctx.userId)

  if (error) {
    console.error('Delete company interaction error:', error)
    return fail('failed', 'Impossible de supprimer l\'échange')
  }
  return ok({ interactionId, companyId })
}
