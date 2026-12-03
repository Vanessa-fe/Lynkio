import type { z } from 'zod'
import { normalizeLinkedinProfileUrl, personSchema } from '@/lib/validations/company'
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from '@/lib/db-errors'
import type { MatchedBy } from '../../../supabase/functions/_shared/company-match'
import { matchCompany } from './companies'
import { contactPhone, findContactByEmail, findContactByLinkedin } from './contacts'
import { defaultStageId } from './pipeline'
import { newProspectCompany, newProspectContact } from './prospect-rows'
import { LINKEDIN_SOURCE, sourceIdByName } from './sources'
import { fail, manualOrigin, ok, validate, type ReadContext, type Result, type ServiceContext } from './types'

// Prospects : ajouter une personne (seule, dans une entreprise suivie, ou dans une entreprise créée ici), et
// rattacher une personne seule à une entreprise. Appelé par les écrans (src/lib/actions/people.ts) et demain
// par le serveur MCP (create_prospect).
//
// Jamais d'état à moitié écrit : tout ce qui peut faire échouer l'ajout est vérifié AVANT d'écrire (profil
// LinkedIn ou e-mail déjà suivis, fiche introuvable, téléphone illisible), puis la fiche et la personne sont
// écrites dans une seule transaction (fonctions SQL create_prospect et attach_individual_to_new_company,
// migration 00101). Si deux ajouts se croisent (même e-mail au même moment), la base refuse le second en
// entier : aucune fiche vide ne reste.

export type CreateProspectData = z.input<typeof personSchema>

export type CreatedProspect = {
  companyId: string
  contactId: string
  // Fiche créée par cet ajout ; sinon la personne a rejoint une fiche existante…
  companyCreated: boolean
  // …choisie par la personne qui ajoute (null), ou reconnue par la règle unique des doublons
  matchedBy: MatchedBy | null
  // Source demandée par son nom (sourceName) : retrouvée ou non ; null si aucune demandée ou fiche existante
  sourceMatched: boolean | null
}

/**
 * Source d'une fiche créée avec la personne : celle nommée (assistant IA), sinon « LinkedIn » pour un profil
 * ou un post LinkedIn. Jamais créée : un nom inconnu laisse la fiche sans source.
 */
async function newCompanySourceId(ctx: ReadContext, person: z.output<typeof personSchema>): Promise<string | null> {
  if (person.sourceName) return sourceIdByName(ctx, person.sourceName)
  return person.origin === 'manual' ? null : sourceIdByName(ctx, LINKEDIN_SOURCE)
}

/** Organisation de l'utilisatrice (pas une fiche de personne seule) */
async function ownsOrganization({ supabase, userId }: ReadContext, companyId: string): Promise<boolean> {
  const { data } = await supabase
    .from('companies')
    .select('id')
    .eq('id', companyId)
    .eq('user_id', userId)
    .eq('kind', 'organization')
    .maybeSingle()
  return !!data
}

export async function createProspect(ctx: ServiceContext, input: CreateProspectData): Promise<Result<CreatedProspect>> {
  const valid = validate(personSchema, input)
  if (!valid.ok) return valid
  const person = valid.data

  // 1. Déjà suivie ? (profil LinkedIn, puis e-mail) : rien n'est écrit, on montre sa fiche
  const byLinkedin = await findContactByLinkedin(ctx, person.linkedinUrl)
  if (byLinkedin) return fail('duplicate', `${byLinkedin.name} est déjà dans Filonea`, { companyId: byLinkedin.companyId })
  const byEmail = await findContactByEmail(ctx, person.email)
  if (byEmail) return fail('duplicate', 'Une personne avec cet e-mail existe déjà', { companyId: byEmail.companyId })

  // 2. Sa fiche : choisie, reconnue par la règle unique des doublons, ou à créer
  let companyId: string | null = null
  let matchedBy: MatchedBy | null = null
  if (person.companyMode === 'existing') {
    if (!person.companyId || !(await ownsOrganization(ctx, person.companyId))) return fail('not_found', 'Entreprise introuvable')
    companyId = person.companyId
  } else if (person.companyMode === 'new') {
    const match = await matchCompany(ctx, { name: person.companyName })
    // Vérification impossible : une fiche est créée (comme avant) ; la base refuse de toute façon un doublon
    // de site ou de SIREN, et cette fiche n'en a pas
    if (match.ok && match.data) {
      companyId = match.data.companyId
      matchedBy = match.data.matchedBy
    }
  }

  // 3. Téléphone au format E.164, lu selon le pays de la fiche (une fiche créée ici est en France)
  const phone = await contactPhone(ctx, companyId, person.phone)
  if (!phone.ok) return phone

  // 4. Une seule écriture : la fiche (si besoin) et la personne, tout ou rien
  const origin = manualOrigin(ctx.via)
  const sourceId = companyId ? null : await newCompanySourceId(ctx, person)
  const newCompany = companyId
    ? null
    : newProspectCompany(person, {
        origin,
        stageId: person.stageId ?? (await defaultStageId(ctx)),
        sourceId,
        now: new Date(),
      })
  const contact = newProspectContact(person, {
    origin,
    phone: phone.data,
    linkedinUrl: normalizeLinkedinProfileUrl(person.linkedinUrl) ?? person.linkedinUrl ?? null,
  })

  const { data, error } = await ctx.supabase
    .rpc('create_prospect', { p_company_id: companyId, p_new_company: newCompany, p_contact: contact })
    .single()

  if (error || !data) {
    if (error?.code === UNIQUE_VIOLATION) return fail('duplicate', 'Une personne avec cet e-mail existe déjà')
    if (error?.code === FOREIGN_KEY_VIOLATION) return fail('not_found', 'Entreprise introuvable')
    console.error('Create prospect error:', error)
    return fail('failed', 'Impossible d\'ajouter la personne')
  }

  return ok({
    companyId: data.company_id,
    contactId: data.contact_id,
    companyCreated: data.company_created,
    matchedBy,
    sourceMatched: data.company_created && person.sourceName ? sourceId !== null : null,
  })
}

/**
 * Rattache une personne seule à une entreprise : choisie, reconnue par son nom (règle unique des doublons),
 * ou créée à partir de son nom. La base déplace contact, échanges, relances et signaux, puis supprime la
 * fiche de la personne, en une seule transaction (création comprise).
 */
export async function attachIndividual(
  ctx: ServiceContext,
  individualId: string,
  target: { companyId: string } | { companyName: string }
): Promise<Result<{ companyId: string }>> {
  let companyId: string | null = 'companyId' in target ? target.companyId : null

  if ('companyName' in target) {
    const name = target.companyName.trim()
    if (!name) return fail('invalid', 'Indiquez le nom de l\'entreprise')
    if (name.length > 200) return fail('invalid', 'Le nom de l\'entreprise est trop long')
    const match = await matchCompany(ctx, { name })
    if (match.ok && match.data) companyId = match.data.companyId

    if (!companyId) {
      const { data, error } = await ctx.supabase.rpc('attach_individual_to_new_company', {
        p_individual_id: individualId,
        p_new_company: { name, origin: manualOrigin(ctx.via), stage_id: await defaultStageId(ctx) },
      })
      if (error || !data) return attachError(error)
      return ok({ companyId: data })
    }
  }

  const { error } = await ctx.supabase.rpc('attach_individual_to_company', {
    p_individual_id: individualId,
    p_company_id: companyId!,
  })
  if (error) return attachError(error)
  return ok({ companyId: companyId! })
}

/** « Personne introuvable » / « Entreprise introuvable » de la base (P0002), ou message générique */
function attachError(error: { code?: string; message?: string } | null) {
  if (error?.code === 'P0002' && error.message) return fail('not_found', error.message)
  console.error('Attach individual error:', error)
  return fail('failed', 'Impossible de rattacher la personne')
}
