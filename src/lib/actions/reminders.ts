'use server'

// Relances, côté écrans : la règle métier est dans src/lib/services/reminders.ts. Ici, seulement ce qui est
// propre aux écrans : rafraîchir les pages, les statistiques et le format de réponse des formulaires.

import { revalidatePath } from 'next/cache'
import { captureServerEvent } from '@/lib/posthog-server'
import { actionError, type ActionResult } from '@/lib/actions/result'
import { withAppContext } from '@/lib/actions/context'
import * as reminders from '@/lib/services/reminders'
import type { CreateReminderInput, UpdateReminderInput } from '@/lib/validations/reminder'

const NOT_CONNECTED = { notConnected: 'Non authentifié' }

/** Rafraîchit les pages qui affichent la relance : liste, tableau de bord et fiches concernées */
function revalidateReminderPages(companyIds: string[]) {
  revalidatePath('/reminders')
  revalidatePath('/dashboard')
  for (const companyId of companyIds) revalidatePath(`/companies/${companyId}`)
}

export async function createReminder(input: CreateReminderInput): Promise<ActionResult<{ id: string }>> {
  return withAppContext(async (ctx) => {
    const result = await reminders.createReminder(ctx, input)
    if (!result.ok) return actionError(result.error)

    revalidateReminderPages(result.data.companyIds)
    captureServerEvent(ctx.userId, 'reminder_created', {
      priority: input.priority,
      has_company: !!input.companyId,
    })
    return { success: true, data: { id: result.data.reminderId } }
  }, NOT_CONNECTED)
}

// Aucun écran ne l'appelle aujourd'hui (voir docs/mcp-plan.md, dette technique)
export async function updateReminder(reminderId: string, input: UpdateReminderInput): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await reminders.updateReminder(ctx, reminderId, input)
    if (!result.ok) return actionError(result.error)
    revalidateReminderPages(result.data.companyIds)
    return { success: true }
  }, NOT_CONNECTED)
}

export async function completeReminder(reminderId: string): Promise<ActionResult> {
  return setCompleted(reminderId, true)
}

export async function uncompleteReminder(reminderId: string): Promise<ActionResult> {
  return setCompleted(reminderId, false)
}

async function setCompleted(reminderId: string, completed: boolean): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await reminders.setReminderCompleted(ctx, reminderId, completed)
    if (!result.ok) return actionError(result.error)
    revalidateReminderPages(result.data.companyIds)
    return { success: true }
  }, NOT_CONNECTED)
}

export async function deleteReminder(reminderId: string): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await reminders.deleteReminder(ctx, reminderId)
    if (!result.ok) return actionError(result.error)
    revalidateReminderPages(result.data.companyIds)
    return { success: true }
  }, NOT_CONNECTED)
}
