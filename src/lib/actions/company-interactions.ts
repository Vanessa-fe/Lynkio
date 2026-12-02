'use server'

// Échanges, côté écrans : la règle métier est dans src/lib/services/interactions.ts. Ici, seulement ce qui
// est propre aux écrans : rafraîchir les pages, les statistiques et le format de réponse des formulaires.

import { revalidatePath } from 'next/cache'
import { captureServerEvent } from '@/lib/posthog-server'
import { actionError, type ActionResult } from '@/lib/actions/result'
import { withAppContext } from '@/lib/actions/context'
import * as interactions from '@/lib/services/interactions'
import type { CompanyInteractionInput } from '@/lib/validations/company'

function revalidateCompany(companyId: string) {
  revalidatePath('/companies')
  revalidatePath(`/companies/${companyId}`)
}

/**
 * Enregistre un échange (effectué, prévu ou brouillon). La base met à jour la date du dernier échange
 * (échanges effectués seulement) et refuse un échange sortant vers une personne opposée (migration 00098).
 */
export async function createCompanyInteraction(input: CompanyInteractionInput): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await interactions.logInteraction(ctx, input)
    if (!result.ok) return actionError(result.error)

    const { companyId, type, status, direction } = result.data
    captureServerEvent(ctx.userId, 'interaction_created', { type, status, direction })
    revalidateCompany(companyId)
    return { success: true }
  })
}

export async function deleteCompanyInteraction(interactionId: string, companyId: string): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await interactions.deleteInteraction(ctx, interactionId, companyId)
    if (!result.ok) return actionError(result.error)
    // L'étape de la fiche a pu revenir en arrière (annulation de l'avancement automatique)
    revalidateCompany(companyId)
    return { success: true }
  })
}

/**
 * Note en un clic un envoi ou une réponse avec une personne, daté de maintenant. La base en déduit son
 * statut (vue contact_outreach) et fait avancer l'étape de sa fiche (trigger advance_stage_on_exchange).
 */
export async function logContactExchange(
  contactId: string,
  exchange: interactions.ContactExchange
): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await interactions.logContactExchange(ctx, contactId, exchange)
    if (!result.ok) return actionError(result.error)

    // direction « incoming » : le prospect a répondu
    captureServerEvent(ctx.userId, 'exchange_logged', { type: exchange.type, direction: exchange.direction })
    revalidatePath('/people')
    revalidatePath('/dashboard')
    revalidateCompany(result.data.companyId)
    return { success: true }
  })
}

/** Le brouillon a été envoyé : il devient un échange effectué, daté de maintenant */
export async function markCompanyInteractionSent(interactionId: string, companyId: string): Promise<ActionResult> {
  return withAppContext(async (ctx) => {
    const result = await interactions.markInteractionSent(ctx, interactionId, companyId)
    if (!result.ok) return actionError(result.error)
    revalidateCompany(companyId)
    return { success: true }
  })
}
