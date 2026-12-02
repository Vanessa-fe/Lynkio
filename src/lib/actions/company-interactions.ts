'use server'

import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { createClient } from '@/lib/supabase/server'
import {
  companyInteractionSchema,
  type CompanyInteractionInput,
} from '@/lib/validations/company'
import { getAuthUser } from '@/lib/supabase/auth'
import { captureServerEvent } from '@/lib/posthog-server'
import { exchangeErrorMessage, isOptedOut, OPTED_OUT_MESSAGE } from '@/lib/db-errors'

type ActionResult = {
  success: boolean
  error?: string
}

/**
 * Enregistre un échange. La date du dernier échange de l'entreprise est mise à jour
 * par un trigger de la base, uniquement pour les échanges effectués (pas les brouillons).
 * Un échange sortant vers une personne opposée est refusé par la base (migration 00098).
 */
export async function createCompanyInteraction(
  input: CompanyInteractionInput
): Promise<ActionResult> {
  try {
    const validated = companyInteractionSchema.parse(input)
    const supabase = await createClient()

    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    const { error } = await supabase.from('company_interactions').insert({
      user_id: user.id,
      company_id: validated.companyId,
      contact_id: validated.contactId ?? null,
      type: validated.type,
      status: validated.status,
      // Une note n'a pas de sens : ni entrant ni sortant
      direction: validated.type === 'note' ? null : (validated.direction ?? null),
      subject: validated.subject,
      content: validated.content,
      occurred_at: validated.occurredAt.toISOString(),
    })

    if (error) {
      if (!isOptedOut(error)) console.error('Create company interaction error:', error)
      return { success: false, error: exchangeErrorMessage(error, 'Impossible d\'enregistrer l\'échange') }
    }

    captureServerEvent(user.id, 'interaction_created', {
      type: validated.type,
      status: validated.status,
      direction: validated.direction ?? null,
    })

    revalidatePath(`/companies/${validated.companyId}`)
    revalidatePath('/companies')
    return { success: true }
  } catch (error) {
    if (error instanceof ZodError) {
      return { success: false, error: error.issues[0]?.message ?? 'Données invalides' }
    }
    console.error('Create company interaction error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

export async function deleteCompanyInteraction(
  interactionId: string,
  companyId: string
): Promise<ActionResult> {
  try {
    const supabase = await createClient()

    const { error } = await supabase
      .from('company_interactions')
      .delete()
      .eq('id', interactionId)
      .eq('company_id', companyId)

    if (error) {
      console.error('Delete company interaction error:', error)
      return { success: false, error: 'Impossible de supprimer l\'échange' }
    }

    // L'étape de la fiche a pu revenir en arrière (annulation de l'avancement automatique)
    revalidatePath('/companies')
    revalidatePath(`/companies/${companyId}`)
    return { success: true }
  } catch (error) {
    console.error('Delete company interaction error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * Note en un clic un envoi ou une réponse avec une personne, daté de maintenant.
 * La base en déduit son statut (vue contact_outreach) et fait avancer l'étape de sa
 * fiche (trigger advance_stage_on_exchange).
 */
export async function logContactExchange(
  contactId: string,
  exchange: { type: 'linkedin_message' | 'email' | 'whatsapp'; direction: 'outgoing' | 'incoming' }
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    const { data: contact } = await supabase
      .from('company_contacts')
      .select('company_id, opted_out_at')
      .eq('id', contactId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (!contact) return { success: false, error: 'Personne introuvable' }
    if (contact.opted_out_at && exchange.direction === 'outgoing') {
      return { success: false, error: OPTED_OUT_MESSAGE }
    }

    const { error } = await supabase.from('company_interactions').insert({
      user_id: user.id,
      company_id: contact.company_id,
      contact_id: contactId,
      type: exchange.type,
      direction: exchange.direction,
      status: 'done',
      occurred_at: new Date().toISOString(),
    })

    if (error) {
      if (!isOptedOut(error)) console.error('Log contact exchange error:', error)
      return { success: false, error: exchangeErrorMessage(error, 'Impossible d\'enregistrer l\'échange') }
    }

    // direction « incoming » : le prospect a répondu
    captureServerEvent(user.id, 'exchange_logged', { type: exchange.type, direction: exchange.direction })

    revalidatePath('/people')
    revalidatePath('/companies')
    revalidatePath(`/companies/${contact.company_id}`)
    revalidatePath('/dashboard')
    return { success: true }
  } catch (error) {
    console.error('Log contact exchange error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}

/**
 * Le brouillon a été envoyé : il devient un échange effectué, daté de maintenant.
 * La base met alors à jour la date du dernier échange de l'entreprise (trigger).
 */
export async function markCompanyInteractionSent(
  interactionId: string,
  companyId: string
): Promise<ActionResult> {
  try {
    const supabase = await createClient()

    // Un brouillon WhatsApp se confirme depuis le contact (« C'est envoyé »), qui tient le plafond du jour
    const { data: draft } = await supabase
      .from('company_interactions')
      .select('type')
      .eq('id', interactionId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (draft?.type === 'whatsapp') {
      return { success: false, error: 'Confirmez ce message depuis le bloc WhatsApp du contact' }
    }

    const { error } = await supabase
      .from('company_interactions')
      .update({ status: 'done', occurred_at: new Date().toISOString() })
      .eq('id', interactionId)
      .eq('company_id', companyId)
      .eq('status', 'draft')

    if (error) {
      if (!isOptedOut(error)) console.error('Mark company interaction sent error:', error)
      return { success: false, error: exchangeErrorMessage(error, 'Impossible de marquer le message comme envoyé') }
    }

    revalidatePath(`/companies/${companyId}`)
    revalidatePath('/companies')
    return { success: true }
  } catch (error) {
    console.error('Mark company interaction sent error:', error)
    return { success: false, error: 'Une erreur est survenue' }
  }
}
