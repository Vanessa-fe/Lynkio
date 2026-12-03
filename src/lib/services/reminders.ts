import type { z } from 'zod'
import { createReminderSchema, updateReminderSchema } from '@/lib/validations/reminder'
import type { Database } from '@/types/database'
import {
  OPEN_REMINDER_COLUMNS,
  toOpenReminders,
  type OpenReminder,
} from '../../../supabase/functions/_shared/open-reminders'
import { ownsCompany } from './companies'
import { fail, ok, validate, type ReadContext, type Result, type ServiceContext } from './types'

// Relances : lecture des relances à faire, création, report, clôture, suppression. Appelé par les écrans
// (src/lib/queries/reminders.ts, src/lib/actions/reminders.ts), par Sophie après confirmation, et par le serveur
// MCP (list_follow_ups_due, get_prospect ; demain schedule_follow_up).

type ReminderUpdate = Database['public']['Tables']['reminders']['Update']

export type CreateReminderData = z.input<typeof createReminderSchema>
export type UpdateReminderData = z.input<typeof updateReminderSchema>

/** Relance touchée, et les fiches dont la page affiche la relance (à rafraîchir côté écran) */
export type ReminderChange = { reminderId: string; companyIds: string[] }

const NOT_FOUND = 'Relance non trouvée'
const COMPANY_NOT_FOUND = 'Entreprise non trouvée'

const companies = (...ids: (string | null | undefined)[]) => [...new Set(ids.filter((id): id is string => !!id))]

export type OpenRemindersFilter = {
  // Relances d'une fiche
  companyId?: string
  // Du jour ou en retard (accueil)
  dueOnly?: boolean
  // Jusqu'à dans N jours, retards compris (0 : du jour et en retard)
  withinDays?: number
  // Rattachées à une fiche (pipeline)
  withCompanyOnly?: boolean
  limit?: number
}

/**
 * Relances à faire, de la plus proche à la plus lointaine : seule requête sur la vue reminders_open, pour les
 * écrans et le serveur MCP. « Du jour », « en retard » et les jours restants sont comptés par la base, dans le
 * fuseau du compte ; les lignes passent par toOpenReminders (vérifiées et converties).
 */
export async function readOpenReminders(
  { supabase, userId }: ReadContext,
  filter: OpenRemindersFilter = {}
): Promise<Result<OpenReminder[]>> {
  let query = supabase
    .from('reminders_open')
    .select(OPEN_REMINDER_COLUMNS)
    .eq('user_id', userId)
    .order('due_at', { ascending: true })
  if (filter.companyId) query = query.eq('company_id', filter.companyId)
  if (filter.dueOnly) query = query.eq('is_due', true)
  if (filter.withinDays !== undefined) query = query.lte('days_until', filter.withinDays)
  if (filter.withCompanyOnly) query = query.filter('company_id', 'not.is', null)
  if (filter.limit) query = query.limit(filter.limit)

  const { data, error } = await query
  if (error) {
    console.error('Open reminders error:', error)
    return fail('failed', 'Impossible de lire les relances')
  }
  return ok(toOpenReminders(data))
}

export async function createReminder(ctx: ServiceContext, input: CreateReminderData): Promise<Result<ReminderChange>> {
  const valid = validate(createReminderSchema, input)
  if (!valid.ok) return valid
  const { companyId, title, dueAt, priority } = valid.data

  if (companyId && !(await ownsCompany(ctx, companyId))) return fail('not_found', COMPANY_NOT_FOUND)

  const { data, error } = await ctx.supabase
    .from('reminders')
    .insert({
      user_id: ctx.userId,
      company_id: companyId ?? null,
      title,
      created_via: ctx.via,
      // La validation donne une date ; la base attend un horodatage ISO (c'était la raison des « as never »)
      due_at: dueAt.toISOString(),
      priority,
    })
    .select('id')
    .single()

  if (error || !data) {
    console.error('Create reminder error:', error)
    return fail('failed', 'Erreur lors de la création de la relance')
  }
  return ok({ reminderId: data.id, companyIds: companies(companyId) })
}

export async function updateReminder(
  ctx: ServiceContext,
  reminderId: string,
  input: UpdateReminderData
): Promise<Result<ReminderChange>> {
  const valid = validate(updateReminderSchema, input)
  if (!valid.ok) return valid
  const { companyId, title, dueAt, priority } = valid.data

  const { data: current } = await ctx.supabase
    .from('reminders')
    .select('company_id')
    .eq('id', reminderId)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (!current) return fail('not_found', NOT_FOUND)

  if (companyId && !(await ownsCompany(ctx, companyId))) return fail('not_found', COMPANY_NOT_FOUND)

  const update: ReminderUpdate = {}
  if (companyId !== undefined) update.company_id = companyId
  if (title !== undefined) update.title = title
  if (dueAt !== undefined) update.due_at = dueAt.toISOString()
  if (priority !== undefined) update.priority = priority

  const { error } = await ctx.supabase.from('reminders').update(update).eq('id', reminderId).eq('user_id', ctx.userId)
  if (error) {
    console.error('Update reminder error:', error)
    return fail('failed', 'Erreur lors de la mise à jour de la relance')
  }
  // L'ancienne fiche et la nouvelle affichent (ou affichaient) la relance
  return ok({ reminderId, companyIds: companies(current.company_id, companyId) })
}

/** Relance faite (completed) ou rouverte, en une requête : introuvable si elle n'est pas à l'utilisatrice */
export async function setReminderCompleted(
  ctx: ServiceContext,
  reminderId: string,
  completed: boolean
): Promise<Result<ReminderChange>> {
  const { data, error } = await ctx.supabase
    .from('reminders')
    .update({ completed_at: completed ? new Date().toISOString() : null })
    .eq('id', reminderId)
    .eq('user_id', ctx.userId)
    .select('company_id')
    .maybeSingle()

  if (error) {
    console.error('Set reminder completed error:', error)
    return fail('failed', completed ? 'Erreur lors du marquage de la relance' : 'Erreur lors de la réouverture de la relance')
  }
  if (!data) return fail('not_found', NOT_FOUND)
  return ok({ reminderId, companyIds: companies(data.company_id) })
}

export async function deleteReminder(ctx: ServiceContext, reminderId: string): Promise<Result<ReminderChange>> {
  const { data, error } = await ctx.supabase
    .from('reminders')
    .delete()
    .eq('id', reminderId)
    .eq('user_id', ctx.userId)
    .select('company_id')
    .maybeSingle()

  if (error) {
    console.error('Delete reminder error:', error)
    return fail('failed', 'Erreur lors de la suppression de la relance')
  }
  if (!data) return fail('not_found', NOT_FOUND)
  return ok({ reminderId, companyIds: companies(data.company_id) })
}
