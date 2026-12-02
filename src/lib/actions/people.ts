'use server'

import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { UNIQUE_VIOLATION } from '@/lib/db-errors'
import { getAuthUser } from '@/lib/supabase/auth'
import { captureServerEvent } from '@/lib/posthog-server'
import { normalizeLinkedinProfileUrl, personSchema, type PersonInput } from '@/lib/validations/company'
import { findContactByLinkedin } from '@/lib/queries/people'
import { addContactsToList } from '@/lib/actions/prospect-lists'
import { actionError, type ActionResult } from '@/lib/actions/result'
import { defaultStageId } from '@/lib/services/pipeline'
import { contactPhone } from '@/lib/services/contacts'
import { matchCompany } from '@/lib/services/companies'
import type { ReadContext } from '@/lib/services/types'

function errorResult(error: unknown, fallback: string): ActionResult<never> {
  if (error instanceof ZodError) {
    return { success: false, error: error.issues[0]?.message ?? 'Données invalides' }
  }
  console.error(fallback, error)
  return { success: false, error: fallback }
}

/**
 * Entreprise déjà suivie sous ce nom, pour ne pas créer de doublon quand on tape le nom d'une entreprise
 * suivie : la règle unique des doublons (services/companies.ts). « Dupont SARL », « dupont » et
 * « Dupont S.A.R.L. » désignent la même fiche ; une personne seule homonyme n'en est pas une.
 * Si la vérification échoue, une nouvelle fiche est créée (comme avant).
 */
async function existingOrganizationId(ctx: ReadContext, name: string): Promise<string | null> {
  const match = await matchCompany(ctx, { name })
  return match.ok ? (match.data?.companyId ?? null) : null
}

/**
 * Ajoute une personne, seule ou dans une entreprise (existante ou créée ici).
 * Renvoie la fiche où elle se trouve : la sienne, ou celle de son entreprise.
 * Une personne dont le profil LinkedIn est déjà suivi n'est pas ajoutée une seconde fois.
 */
export async function createPerson(input: PersonInput): Promise<ActionResult<{ companyId: string; contactId?: string }>> {
  try {
    const validated = personSchema.parse(input)
    const supabase = await createClient()
    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    const duplicate = await findContactByLinkedin(supabase, user.id, validated.linkedinUrl)
    if (duplicate) {
      return {
        success: false,
        error: `${duplicate.name} est déjà dans Filonea`,
        data: { companyId: duplicate.companyId },
      }
    }

    // Venue de LinkedIn : la fiche créée prend la source « LinkedIn », si elle existe
    let sourceId: string | null = null
    if (validated.origin !== 'manual') {
      const { data: source } = await supabase
        .from('lead_sources')
        .select('id')
        .eq('user_id', user.id)
        .ilike('name', 'linkedin')
        .limit(1)
        .maybeSingle()
      sourceId = source?.id ?? null
    }

    const fullName = [validated.firstName, validated.lastName].filter(Boolean).join(' ')
    const pipeline = {
      stage_id: validated.stageId ?? (await defaultStageId({ supabase, userId: user.id })),
      next_action: validated.nextAction,
      estimated_amount: validated.estimatedAmount ?? null,
      source_id: sourceId,
      // Nouvelle fiche ajoutée à la main : en démarche tout de suite, sauf si décoché (lot 1.8b).
      // Auteur d'un post LinkedIn trouvé par Sophie : une découverte comme les autres
      engaged_at:
        validated.startProspecting === false || validated.origin === 'linkedin_post' ? null : new Date().toISOString(),
    }

    let companyId: string | null = null
    // Fiche créée ici : supprimée si la personne ne peut pas être enregistrée
    let createdCompanyId: string | null = null

    if (validated.companyMode === 'existing') {
      const { data } = await supabase
        .from('companies')
        .select('id')
        .eq('id', validated.companyId!)
        .eq('user_id', user.id)
        .eq('kind', 'organization')
        .maybeSingle()
      if (!data) return { success: false, error: 'Entreprise introuvable' }
      companyId = data.id
    } else if (validated.companyMode === 'new') {
      companyId = await existingOrganizationId({ supabase, userId: user.id }, validated.companyName!)
    }

    // Téléphone au format E.164, lu selon le pays de l'entreprise (une fiche créée ici est en France),
    // vérifié avant de créer quoi que ce soit
    const phoneResult = await contactPhone({ supabase, userId: user.id }, companyId, validated.phone)
    if (!phoneResult.ok) return actionError(phoneResult.error)
    const phone = phoneResult.data

    if (!companyId) {
      const isIndividual = validated.companyMode === 'none'
      const { data, error } = await supabase
        .from('companies')
        .insert({
          user_id: user.id,
          // Trouvée par Sophie dans un post LinkedIn
          origin: validated.origin === 'linkedin_post' ? 'detector' : 'manual',
          kind: isIndividual ? 'individual' : 'organization',
          name: isIndividual ? fullName : validated.companyName!,
          size_category: isIndividual && validated.isIndependent ? 'solo' : null,
          ...pipeline,
        })
        .select('id')
        .single()

      if (error || !data) return errorResult(error, 'Impossible de créer la fiche')
      companyId = data.id
      createdCompanyId = data.id
    }

    const { data: contact, error } = await supabase
      .from('company_contacts')
      .insert({
        user_id: user.id,
        company_id: companyId,
        first_name: validated.firstName,
        last_name: validated.lastName,
        role: validated.role,
        // Une personne seule décide pour elle-même
        is_decision_maker: validated.companyMode === 'none' || validated.isDecisionMaker,
        email: validated.email,
        email_source: validated.email ? (validated.emailSource ?? 'manual') : null,
        email_confidence: validated.email ? (validated.emailConfidence ?? null) : null,
        phone,
        linkedin_url: normalizeLinkedinProfileUrl(validated.linkedinUrl) ?? validated.linkedinUrl,
        notes: validated.notes,
        // RGPD : d'où vient la donnée
        data_source: validated.origin,
      })
      .select('id')
      .single()

    if (error || !contact) {
      if (createdCompanyId) {
        await supabase.from('companies').delete().eq('id', createdCompanyId).eq('user_id', user.id)
      }
      if (error?.code === UNIQUE_VIOLATION) {
        return { success: false, error: 'Une personne avec cet e-mail existe déjà' }
      }
      return errorResult(error, 'Impossible d\'ajouter la personne')
    }

    // La personne est enregistrée même si le rangement dans la liste échoue
    if (validated.listName) {
      const listed = await addContactsToList({ listName: validated.listName }, [contact.id])
      if (!listed.success) console.error('Create person list error:', listed.error)
    }

    captureServerEvent(user.id, 'person_created', {
      origin: validated.origin,
      company_mode: validated.companyMode,
      has_email: !!validated.email,
      has_linkedin: !!validated.linkedinUrl,
      added_to_list: !!validated.listName,
    })

    revalidatePath('/people')
    revalidatePath('/companies')
    return { success: true, data: { companyId, contactId: contact.id } }
  } catch (error) {
    return errorResult(error, 'Impossible d\'ajouter la personne')
  }
}

/**
 * Rattache une personne seule à une entreprise déjà suivie, ou à une entreprise
 * créée à partir de son nom. La base déplace contact, échanges, relances et signaux
 * en une seule opération (attach_individual_to_company), puis supprime la fiche de la personne.
 */
export async function attachIndividualToCompany(
  individualId: string,
  target: { companyId: string } | { companyName: string }
): Promise<ActionResult<{ companyId: string }>> {
  try {
    const supabase = await createClient()
    const user = await getAuthUser()

    if (!user) {
      return { success: false, error: 'Vous devez être connecté' }
    }

    let companyId: string | null = 'companyId' in target ? target.companyId : null
    let createdCompanyId: string | null = null

    if ('companyName' in target) {
      const name = target.companyName.trim()
      if (!name) return { success: false, error: 'Indiquez le nom de l\'entreprise' }
      if (name.length > 200) return { success: false, error: 'Le nom de l\'entreprise est trop long' }

      companyId = await existingOrganizationId({ supabase, userId: user.id }, name)
      if (!companyId) {
        const { data, error } = await supabase
          .from('companies')
          .insert({
            user_id: user.id,
            origin: 'manual',
            kind: 'organization',
            name,
            stage_id: await defaultStageId({ supabase, userId: user.id }),
          })
          .select('id')
          .single()
        if (error || !data) return errorResult(error, 'Impossible de créer l\'entreprise')
        companyId = data.id
        createdCompanyId = data.id
      }
    }

    const { error } = await supabase.rpc('attach_individual_to_company', {
      p_individual_id: individualId,
      p_company_id: companyId!,
    })

    if (error) {
      if (createdCompanyId) {
        await supabase.from('companies').delete().eq('id', createdCompanyId).eq('user_id', user.id)
      }
      return errorResult(error, 'Impossible de rattacher la personne')
    }

    revalidatePath('/people')
    revalidatePath('/companies')
    revalidatePath(`/companies/${companyId}`)
    return { success: true, data: { companyId: companyId! } }
  } catch (error) {
    return errorResult(error, 'Impossible de rattacher la personne')
  }
}
