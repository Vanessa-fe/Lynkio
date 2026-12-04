import type { z } from 'zod'
import {
  newCompanyDetailsSchema,
  normalizeLinkedinProfileUrl,
  personSchema,
  type NewCompanyDetailsInput,
} from '@/lib/validations/company'
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from '@/lib/db-errors'
import type { MatchedBy } from '../../../supabase/functions/_shared/company-match'
import { matchCompany } from './companies'
import { companyColumns } from './company-rows'
import { contactPhone, findContactByEmail, findContactByLinkedin } from './contacts'
import { defaultStageId } from './pipeline'
import { newProspectCompany, newProspectContact, type NewCompanyDetails } from './prospect-rows'
import { LINKEDIN_SOURCE, sourceIdByName } from './sources'
import { findSameNamePerson, personKey } from './write-rules'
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

/** Colonnes de la fiche créée pour ce que l'assistant sait en plus de son nom (vide pour l'app) */
function detailColumns(details: z.output<typeof newCompanyDetailsSchema>, now: Date): NewCompanyDetails {
  const columns = companyColumns(details, now)
  return {
    website: columns.website,
    registration_id: columns.registration_id,
    city: columns.city,
    postal_code: columns.postal_code,
    sector: columns.sector,
    notes: columns.notes,
  }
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

/**
 * Options réservées au serveur MCP (outil create_prospect). « Nouvelle personne » dans l'app n'en passe aucune :
 * son résultat ne change pas.
 */
export type CreateProspectOptions = {
  // Site, SIREN, ville, code postal, activité, notes de la fiche créée avec la personne ; le site et le SIREN
  // servent aussi à reconnaître une entreprise déjà suivie
  company?: NewCompanyDetailsInput
  // Une personne du même nom déjà dans la fiche (ou une fiche de personne seule à ce nom) = déjà là : un assistant
  // peut répéter son appel, et sans e-mail ni LinkedIn une personne ne se reconnaît que par son nom (décision du 4/12)
  sameNameIsDuplicate?: boolean
}

/** Personne du même nom dans la fiche, ou fiche de personne seule à ce nom (option sameNameIsDuplicate) */
async function sameNamePerson(
  { supabase, userId }: ReadContext,
  person: z.output<typeof personSchema>,
  companyId: string | null
): Promise<{ companyId: string } | null> {
  if (!personKey(person.firstName, person.lastName)) return null
  const query = companyId
    ? supabase.from('company_contacts').select('first_name, last_name, company_id').eq('user_id', userId).eq('company_id', companyId)
    : supabase
        .from('company_contacts')
        .select('first_name, last_name, company_id, company:companies!inner(kind)')
        .eq('user_id', userId)
        .eq('company.kind', 'individual')
  const { data, error } = await query.limit(2000)
  if (error) console.error('Same name person error:', error)
  const found = findSameNamePerson(data ?? [], person)
  return found ? { companyId: found.company_id } : null
}

export async function createProspect(
  ctx: ServiceContext,
  input: CreateProspectData,
  options: CreateProspectOptions = {}
): Promise<Result<CreatedProspect>> {
  const valid = validate(personSchema, input)
  if (!valid.ok) return valid
  const person = valid.data
  const validDetails = validate(newCompanyDetailsSchema, options.company ?? {})
  if (!validDetails.ok) return validDetails
  const details = validDetails.data

  // 1. Déjà suivie ? (profil LinkedIn, puis e-mail) : rien n'est écrit, on montre sa fiche
  const byLinkedin = await findContactByLinkedin(ctx, person.linkedinUrl)
  if (byLinkedin) {
    return fail('duplicate', `${byLinkedin.name} est déjà dans Filonea`, { companyId: byLinkedin.companyId, by: 'linkedin' })
  }
  const byEmail = await findContactByEmail(ctx, person.email)
  if (byEmail) return fail('duplicate', 'Une personne avec cet e-mail existe déjà', { companyId: byEmail.companyId, by: 'email' })

  // 2. Sa fiche : choisie, reconnue par la règle unique des doublons (nom, et site ou SIREN s'ils sont connus), ou
  // à créer
  let companyId: string | null = null
  let matchedBy: MatchedBy | null = null
  if (person.companyMode === 'existing') {
    if (!person.companyId || !(await ownsOrganization(ctx, person.companyId))) return fail('not_found', 'Entreprise introuvable')
    companyId = person.companyId
  } else if (person.companyMode === 'new') {
    const match = await matchCompany(ctx, {
      name: person.companyName,
      ...(details.website && { website: details.website }),
      ...(details.registrationId && { registrationId: details.registrationId }),
    })
    // Vérification impossible : une fiche est créée (comme avant) ; la base refuse de toute façon un doublon
    // de site ou de SIREN
    if (match.ok && match.data) {
      companyId = match.data.companyId
      matchedBy = match.data.matchedBy
    }
  }

  // 2 bis. (MCP) Même personne, reconnue par son nom, dans la fiche existante ou parmi les personnes seules : rien
  // n'est écrit. Une fiche qui va être créée ne peut pas déjà la contenir.
  if (options.sameNameIsDuplicate && (companyId || person.companyMode === 'none')) {
    const same = await sameNamePerson(ctx, person, companyId)
    if (same) {
      const name = [person.firstName, person.lastName].filter(Boolean).join(' ')
      return fail('duplicate', `${name} est déjà dans cette fiche`, { companyId: same.companyId, by: 'same_name' })
    }
  }

  // 3. Téléphone au format E.164, lu selon le pays de la fiche (une fiche créée ici est en France)
  const phone = await contactPhone(ctx, companyId, person.phone)
  if (!phone.ok) return phone

  // 4. Une seule écriture : la fiche (si besoin) et la personne, tout ou rien
  const origin = manualOrigin(ctx.via)
  const sourceId = companyId ? null : await newCompanySourceId(ctx, person)
  const now = new Date()
  const newCompany = companyId
    ? null
    : newProspectCompany(person, {
        origin,
        stageId: person.stageId ?? (await defaultStageId(ctx)),
        sourceId,
        now,
        details: detailColumns(details, now),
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
    // Deux ajouts croisés : l'index unique refusé dit si c'est l'entreprise (site, SIREN) ou la personne (e-mail)
    if (error?.code === UNIQUE_VIOLATION) {
      return /uq_companies_/.test(error.message ?? '')
        ? fail('duplicate', 'Une entreprise avec ce site ou ce SIREN existe déjà')
        : fail('duplicate', 'Une personne avec cet e-mail existe déjà')
    }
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
