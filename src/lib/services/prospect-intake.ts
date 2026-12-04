import { createCompanySchema } from '@/lib/validations/company'
import type { MatchedBy } from '../../../supabase/functions/_shared/company-match'
import { createCompany, matchCompany } from './companies'
import { createProspect } from './prospects'
import { sourceIdByName } from './sources'
import { fail, ok, validate, type PersonMatchedBy, type Result, type ServiceContext } from './types'

// Ajout d'une fiche par un assistant (outil MCP create_prospect, étape 9B) : une entreprise, une personne, ou les
// deux, avec ce qu'on sait de la mission (lien de l'annonce, source, notes…). Aucune règle nouvelle ici : la
// règle unique des doublons (matchCompany), l'ajout d'une entreprise (createCompany) et l'ajout d'une personne en
// une seule écriture (createProspect, avec ses options réservées au MCP).
//
// Déjà suivie : rien n'est écrit (ni la fiche, ni la mission), la fiche existante est renvoyée.

export type AddProspectData = {
  company?: {
    name?: string | null
    website?: string | null
    registrationId?: string | null
    city?: string | null
    sector?: string | null
  }
  person?: {
    firstName?: string | null
    lastName?: string | null
    role?: string | null
    email?: string | null
    phone?: string | null
    linkedinUrl?: string | null
  }
  mission?: {
    sourceUrl?: string | null
    sourceName?: string | null
    notes?: string | null
    nextAction?: string | null
    estimatedAmount?: number | null
  }
}

export type AddedProspect = {
  companyId: string
  // Rien n'a été écrit : la fiche (et la personne, s'il y en avait une) était déjà là
  alreadyExisted: boolean
  companyCreated: boolean
  personAdded: boolean
  // Ce qui a fait reconnaître la fiche ou la personne déjà suivie
  matchedBy: MatchedBy | PersonMatchedBy | null
  // Source demandée par son nom : retrouvée ou non (null : aucune demandée, ou fiche existante)
  sourceMatched: boolean | null
}

const NOTHING_NAMED = 'Indique au moins le nom de l’entreprise ou le nom de la personne'

export async function addProspect(ctx: ServiceContext, input: AddProspectData): Promise<Result<AddedProspect>> {
  const { company = {}, person = {}, mission = {} } = input
  const companyName = company.name?.trim() || null
  const hasPerson = !!(person.firstName?.trim() || person.lastName?.trim())
  if (!companyName && !hasPerson) return fail('invalid', NOTHING_NAMED)

  // Une personne (seule, ou avec son entreprise) : une seule écriture, la fiche reconnue ou créée avec elle
  if (hasPerson) {
    const added = await createProspect(
      ctx,
      {
        ...person,
        companyMode: companyName ? 'new' : 'none',
        companyName,
        sourceName: mission.sourceName,
        sourceUrl: mission.sourceUrl,
        nextAction: mission.nextAction,
        estimatedAmount: mission.estimatedAmount,
      },
      {
        company: {
          website: company.website,
          registrationId: company.registrationId,
          city: company.city,
          sector: company.sector,
          notes: mission.notes,
        },
        sameNameIsDuplicate: true,
      }
    )
    if (!added.ok) {
      const existing = added.error.existing
      if (added.error.code !== 'duplicate' || !existing) return added
      return ok({
        companyId: existing.companyId,
        alreadyExisted: true,
        companyCreated: false,
        personAdded: false,
        matchedBy: existing.by ?? null,
        sourceMatched: null,
      })
    }
    return ok({
      companyId: added.data.companyId,
      alreadyExisted: false,
      companyCreated: added.data.companyCreated,
      personAdded: true,
      matchedBy: added.data.matchedBy,
      sourceMatched: added.data.sourceMatched,
    })
  }

  // Une entreprise seule. D'abord les mêmes règles que le formulaire (site, SIREN lu et normalisé, longueurs),
  // pour comparer le SIREN normalisé (« 552 100 554 » = « 552100554 »)
  const sourceId = mission.sourceName ? await sourceIdByName(ctx, mission.sourceName) : null
  const valid = validate(createCompanySchema, {
    name: companyName ?? '',
    website: company.website,
    registrationId: company.registrationId,
    city: company.city,
    sector: company.sector,
    sourceId,
    sourceUrl: mission.sourceUrl,
    notes: mission.notes,
    nextAction: mission.nextAction,
    estimatedAmount: mission.estimatedAmount,
  })
  if (!valid.ok) return valid

  // Déjà suivie (SIREN, site, même nom) → renvoyée telle quelle
  const match = await matchCompany(ctx, {
    name: valid.data.name,
    website: valid.data.website,
    registrationId: valid.data.registrationId,
  })
  if (match.ok && match.data) {
    return ok({
      companyId: match.data.companyId,
      alreadyExisted: true,
      companyCreated: false,
      personAdded: false,
      matchedBy: match.data.matchedBy,
      sourceMatched: null,
    })
  }

  const created = await createCompany(ctx, valid.data)
  if (!created.ok) {
    // Ajoutée entre-temps (deux appels croisés) : la fiche existante
    const existing = created.error.existing
    if (created.error.code !== 'duplicate' || !existing) return created
    return ok({
      companyId: existing.companyId,
      alreadyExisted: true,
      companyCreated: false,
      personAdded: false,
      matchedBy: null,
      sourceMatched: null,
    })
  }
  return ok({
    companyId: created.data.companyId,
    alreadyExisted: false,
    companyCreated: true,
    personAdded: false,
    matchedBy: null,
    sourceMatched: mission.sourceName ? sourceId !== null : null,
  })
}
