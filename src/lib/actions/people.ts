'use server'

// Personnes, côté écrans : la règle métier est dans src/lib/services/prospects.ts. Ici, seulement ce qui est
// propre aux écrans : rafraîchir les pages, ranger dans une liste, les statistiques et le format de réponse.

import { revalidatePath } from 'next/cache'
import { captureServerEvent } from '@/lib/posthog-server'
import { addContactsToList } from '@/lib/actions/prospect-lists'
import { actionError, type ActionResult } from '@/lib/actions/result'
import { withAppContext } from '@/lib/actions/context'
import * as prospects from '@/lib/services/prospects'
import type { ServiceError } from '@/lib/services/types'
import type { PersonInput } from '@/lib/validations/company'

/** Erreur à afficher ; un doublon renvoie aussi sa fiche (« Voir sa fiche ») */
function errorWithFiche(error: ServiceError): ActionResult<{ companyId: string; contactId?: string }> {
  return error.existing ? { ...actionError(error), data: { companyId: error.existing.companyId } } : actionError(error)
}

/**
 * Ajoute une personne, seule ou dans une entreprise (existante ou créée ici). Renvoie la fiche où elle se
 * trouve : la sienne, ou celle de son entreprise. Une personne dont le profil LinkedIn ou l'e-mail est déjà
 * suivi n'est pas ajoutée une seconde fois.
 */
export async function createPerson(input: PersonInput): Promise<ActionResult<{ companyId: string; contactId?: string }>> {
  return withAppContext(async (ctx) => {
    const result = await prospects.createProspect(ctx, input)
    if (!result.ok) return errorWithFiche(result.error)
    const { companyId, contactId } = result.data

    // La personne est enregistrée même si le rangement dans la liste échoue (secondaire, signalé dans les journaux)
    if (input.listName?.trim()) {
      const listed = await addContactsToList({ listName: input.listName }, [contactId])
      if (!listed.success) console.error('Create person list error:', listed.error)
    }

    captureServerEvent(ctx.userId, 'person_created', {
      origin: input.origin ?? 'manual',
      company_mode: input.companyMode,
      has_email: !!input.email,
      has_linkedin: !!input.linkedinUrl,
      added_to_list: !!input.listName?.trim(),
    })

    revalidatePath('/people')
    revalidatePath('/companies')
    return { success: true, data: { companyId, contactId } }
  }, { unexpected: 'Impossible d\'ajouter la personne' })
}

/**
 * Rattache une personne seule à une entreprise déjà suivie, ou à une entreprise créée à partir de son nom.
 * La base déplace contact, échanges, relances et signaux en une seule transaction, puis supprime la fiche de
 * la personne.
 */
export async function attachIndividualToCompany(
  individualId: string,
  target: { companyId: string } | { companyName: string }
): Promise<ActionResult<{ companyId: string }>> {
  return withAppContext(async (ctx) => {
    const result = await prospects.attachIndividual(ctx, individualId, target)
    if (!result.ok) return actionError(result.error)

    revalidatePath('/people')
    revalidatePath('/companies')
    revalidatePath(`/companies/${result.data.companyId}`)
    return { success: true, data: { companyId: result.data.companyId } }
  }, { unexpected: 'Impossible de rattacher la personne' })
}
