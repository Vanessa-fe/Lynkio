import type { z } from 'zod'
import { companyInteractionSchema } from '@/lib/validations/company'
import { FOREIGN_KEY_VIOLATION, isOptedOut, OPTED_OUT_MESSAGE } from '@/lib/db-errors'
import type { CompanyInteractionType, InteractionDirection } from '@/types/models'
import { PAST_EXCHANGE_TIME, readAccountClock } from './clock'
import { ownsCompany } from './companies'
import {
  DUPLICATE_EXCHANGE_MINUTES,
  directionError,
  exchangeDayError,
  findDuplicateExchange,
  INVALID_DAY,
  isCalendarDay,
} from './write-rules'
import { fail, ok, PROSPECT_NOT_FOUND, validate, type Result, type ServiceContext, type ServiceError } from './types'

// Échanges : note, e-mail, message LinkedIn ou WhatsApp, appel, rendez-vous. Appelé par les écrans
// (src/lib/actions/company-interactions.ts), par Sophie après confirmation, et par le serveur MCP
// (log_interaction, par logDatedInteraction).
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

export type DatedInteractionData = {
  companyId: string
  contactId?: string | null
  type: Exclude<CompanyInteractionType, 'system_event'>
  direction?: InteractionDirection | null
  subject?: string | null
  content?: string | null
  // Jour de l'échange (AAAA-MM-JJ, fuseau du compte) ; absent : aujourd'hui
  day?: string | null
}

export type DatedInteraction = LoggedInteraction & {
  occurredAt: string
  // Jour de l'échange dans le fuseau du compte ; null pour un échange déjà noté (son instant : occurredAt)
  occurredOn: string | null
  // Déjà noté il y a moins de DUPLICATE_EXCHANGE_MINUTES : rien n'a été écrit
  alreadyExisted: boolean
}

/**
 * Échange noté pour un jour (serveur MCP), toujours « fait ». Aujourd'hui : maintenant ; un jour passé : 12 h ce
 * jour-là dans le fuseau du compte (horloge de la base). Jour permis : d'il y a un an à aujourd'hui. Un message
 * doit dire son sens. Le même échange (même fiche, type, sens et contenu) noté il y a moins de 10 minutes est
 * renvoyé au lieu d'être noté deux fois.
 */
export async function logDatedInteraction(ctx: ServiceContext, input: DatedInteractionData): Promise<Result<DatedInteraction>> {
  // Avant l'horloge : la base refuserait un jour qui n'existe pas (« 2026-02-30 ») par une erreur
  if (input.day && !isCalendarDay(input.day)) return fail('invalid', INVALID_DAY)
  const clock = await readAccountClock(ctx, input.day ?? null, PAST_EXCHANGE_TIME)
  if (!clock.ok) return clock
  const { today } = clock.data
  const day = input.day ?? today
  const dayError = exchangeDayError(day, clock.data)
  if (dayError) return fail('invalid', dayError)
  const missingDirection = directionError(input.type, input.direction)
  if (missingDirection) return fail('invalid', missingDirection)
  if (!(await ownsCompany(ctx, input.companyId))) return fail('not_found', PROSPECT_NOT_FOUND)

  // Une note n'a pas de sens (comme logInteraction)
  const direction = input.type === 'note' ? null : (input.direction ?? null)
  const now = new Date()
  const { data: recent, error: recentError } = await ctx.supabase
    .from('company_interactions')
    .select('id, type, direction, content, occurred_at, created_at')
    .eq('company_id', input.companyId)
    .eq('user_id', ctx.userId)
    .eq('type', input.type)
    .gte('created_at', new Date(now.getTime() - DUPLICATE_EXCHANGE_MINUTES * 60 * 1000).toISOString())
  if (recentError) console.error('Recent interactions error:', recentError)
  const duplicate = findDuplicateExchange(recent ?? [], { type: input.type, direction, content: input.content }, now)
  if (duplicate) {
    return ok({
      interactionId: duplicate.id,
      companyId: input.companyId,
      type: duplicate.type,
      status: 'done',
      direction: duplicate.direction,
      occurredAt: duplicate.occurred_at,
      occurredOn: null,
      alreadyExisted: true,
    })
  }

  const occurredAt = day === today ? now.toISOString() : clock.data.at
  if (!occurredAt) return fail('failed', 'Impossible de lire la date du jour')
  const logged = await logInteraction(ctx, {
    companyId: input.companyId,
    contactId: input.contactId ?? null,
    type: input.type,
    status: 'done',
    direction,
    subject: input.subject ?? null,
    content: input.content ?? null,
    occurredAt,
  })
  if (!logged.ok) return logged
  return ok({ ...logged.data, occurredAt, occurredOn: day, alreadyExisted: false })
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
