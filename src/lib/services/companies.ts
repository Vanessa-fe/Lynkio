import { UNIQUE_VIOLATION } from '@/lib/db-errors'
import { DEFAULT_COUNTRY } from '@/lib/countries'
import { fetchRegistryRecord } from '@/lib/registry'
import { blockedReason } from '@/lib/registry-parse'
import {
  companySchemaFor,
  createCompanySchema,
  type CreateCompanyInput,
  type UpdateCompanyInput,
} from '@/lib/validations/company'
import {
  isCertainMatch,
  toMatches,
  toRefs,
  toSqlCandidates,
  type CompanyCandidate,
  type CompanyMatch,
  type CompanyRef,
} from '../../../supabase/functions/_shared/company-match'
import { companyColumns, directorContacts, newCompanyRow } from './company-rows'
import { defaultStageId } from './pipeline'
import { fail, manualOrigin, ok, validate, type ReadContext, type Result, type ServiceContext } from './types'

// Entreprises : la règle unique des doublons (matchCompanies…, utilisée aussi par l'ajout d'une personne),
// puis l'ajout et la modification d'une fiche. Appelé par les écrans (src/lib/actions/companies.ts), dont
// l'identification d'une offre France Travail (src/lib/actions/prospection.ts).

/**
 * Entreprises déjà suivies, pour une liste de candidats : la règle unique des doublons (fonction SQL
 * match_companies). Un seul appel, quel que soit le nombre de candidats (un import entier).
 * Ce qu'on fait d'une correspondance dépend de la porte d'entrée : refuser, réutiliser la fiche, ignorer.
 */
export async function matchCompanies(
  { supabase, userId }: ReadContext,
  candidates: CompanyCandidate[]
): Promise<Result<(CompanyMatch | null)[]>> {
  if (candidates.length === 0) return ok([])
  const { data, error } = await supabase.rpc('match_companies', {
    p_user_id: userId,
    p_candidates: toSqlCandidates(candidates),
  })
  if (error) {
    console.error('Match companies error:', error)
    return fail('failed', 'Impossible de vérifier si l’entreprise est déjà suivie')
  }
  return ok(toMatches(data ?? [], candidates.length))
}

/** Une seule entreprise : la fiche déjà suivie, ou null */
export async function matchCompany(ctx: ReadContext, candidate: CompanyCandidate): Promise<Result<CompanyMatch | null>> {
  const result = await matchCompanies(ctx, [candidate])
  return result.ok ? ok(result.data[0] ?? null) : result
}

/**
 * Pour un lot (import CSV) : les références de chaque candidat, fiches du compte et candidats plus haut dans le
 * lot, de la plus sûre à la moins sûre (fonction SQL match_company_refs). L'import choisit la première dont il
 * connaît la fiche.
 */
export async function matchCompanyRefs(
  { supabase, userId }: ReadContext,
  candidates: CompanyCandidate[]
): Promise<Result<CompanyRef[][]>> {
  if (candidates.length === 0) return ok([])
  const { data, error } = await supabase.rpc('match_company_refs', {
    p_user_id: userId,
    p_candidates: toSqlCandidates(candidates),
  })
  if (error) {
    console.error('Match company refs error:', error)
    return fail('failed', 'Impossible de vérifier quelles entreprises sont déjà suivies')
  }
  return ok(toRefs(data ?? [], candidates.length))
}

/**
 * La fiche appartient-elle à l'utilisatrice ? La RLS et les clés étrangères composites (company_id, user_id)
 * refusent de toute façon une fiche d'un autre compte : ce contrôle sert à donner un message clair, utile
 * aussi quand l'identifiant vient d'un assistant (MCP).
 */
export async function ownsCompany({ supabase, userId }: ReadContext, companyId: string): Promise<boolean> {
  const { data } = await supabase.from('companies').select('id').eq('id', companyId).eq('user_id', userId).maybeSingle()
  return !!data
}

/**
 * Entreprise déjà suivie avec le même identifiant officiel (dans le même pays) ou le même site : la règle
 * unique des doublons, limitée ici aux critères certains, comme les index uniques de la base. Un nom proche
 * n'empêche pas d'ajouter une fiche à la main. La base refuse de toute façon le doublon : cette vérification
 * sert à nommer la fiche concernée. Vérification impossible : la base tranche.
 */
async function certainDuplicate(
  ctx: ReadContext,
  candidate: { website?: string | null; registrationId?: string | null; country: string; excludeId?: string }
): Promise<CompanyMatch | null> {
  // Ni site ni identifiant officiel (modification de la prochaine action…) : aucun critère certain à vérifier
  if (!candidate.website && !candidate.registrationId) return null
  const match = await matchCompany(ctx, candidate)
  return match.ok && isCertainMatch(match.data) ? match.data : null
}

function alreadyFollowed(match: CompanyMatch) {
  return fail('duplicate', `Cette entreprise existe déjà : ${match.name}`, { companyId: match.companyId })
}

/** Écriture refusée : doublon de site ou de SIREN (deux ajouts croisés), sinon erreur inattendue */
function writeError(error: { code?: string } | null, unexpected: string) {
  if (error?.code === UNIQUE_VIOLATION) return fail('duplicate', 'Une entreprise avec ce site ou ce SIREN existe déjà')
  console.error('Company write error:', error)
  return fail('failed', unexpected)
}

export type CreatedCompany = {
  companyId: string
  // Pré-remplie depuis le registre officiel (ni opposée à la prospection, ni masquée)
  fromRegistry: boolean
}

/**
 * Ajoute une entreprise à la main (formulaire, offre France Travail identifiée). Une entreprise déjà suivie
 * (même SIREN ou même site) n'est pas ajoutée une seconde fois : l'erreur donne sa fiche.
 * Pré-remplie depuis le registre : les données officielles sont relues ici plutôt que reçues du navigateur,
 * et une entreprise opposée à la prospection (ou aux données masquées) n'est pas enrichie.
 */
export async function createCompany(ctx: ServiceContext, input: CreateCompanyInput): Promise<Result<CreatedCompany>> {
  const valid = validate(createCompanySchema, input)
  if (!valid.ok) return valid
  const company = valid.data

  const duplicate = await certainDuplicate(ctx, {
    website: company.website,
    registrationId: company.registrationId,
    country: DEFAULT_COUNTRY,
  })
  if (duplicate) return alreadyFollowed(duplicate)

  const registry =
    company.registryLookup && company.registrationId ? await fetchRegistryRecord(company.registrationId) : null
  const official = registry && !blockedReason(registry) ? registry : null

  const row = newCompanyRow(company, {
    origin: manualOrigin(ctx.via),
    stageId: company.stageId ?? (await defaultStageId(ctx)),
    official,
    now: new Date(),
  })
  const { data, error } = await ctx.supabase
    .from('companies')
    .insert({ ...row, user_id: ctx.userId })
    .select('id')
    .single()
  if (error || !data) return writeError(error, 'Impossible d\'ajouter l\'entreprise')

  // Les dirigeants complètent la fiche, qui reste valable sans eux : un échec est seulement journalisé
  if (official && company.addDirectors && official.directors.length > 0) {
    const { error: directorsError } = await ctx.supabase
      .from('company_contacts')
      .insert(directorContacts(official).map((contact) => ({ ...contact, user_id: ctx.userId, company_id: data.id })))
    if (directorsError) console.error('Create company directors error:', directorsError)
  }

  return ok({ companyId: data.id, fromRegistry: !!official })
}

/**
 * Modifie les champs fournis d'une fiche, et seulement ceux-là. L'identifiant officiel se lit selon le pays
 * de la fiche (SIREN, numéro BCE pour une fiche belge importée…). Un site ou un identifiant déjà pris par une
 * autre fiche est refusé ; la fiche elle-même n'est pas un doublon.
 */
export async function updateCompany(ctx: ServiceContext, companyId: string, input: UpdateCompanyInput): Promise<Result> {
  const { data: current, error: readError } = await ctx.supabase
    .from('companies')
    .select('country')
    .eq('id', companyId)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (readError) return writeError(readError, 'Impossible de mettre à jour l\'entreprise')
  if (!current) return fail('not_found', 'Entreprise introuvable')

  const country = current.country ?? DEFAULT_COUNTRY
  const valid = validate(companySchemaFor(country).partial(), input)
  if (!valid.ok) return valid
  const changes = valid.data

  const duplicate = await certainDuplicate(ctx, {
    website: changes.website,
    registrationId: changes.registrationId,
    country,
    excludeId: companyId,
  })
  if (duplicate) return alreadyFollowed(duplicate)

  const { data, error } = await ctx.supabase
    .from('companies')
    .update(companyColumns(changes, new Date()))
    .eq('id', companyId)
    .eq('user_id', ctx.userId)
    .select('id')
    .maybeSingle()
  if (error) return writeError(error, 'Impossible de mettre à jour l\'entreprise')
  if (!data) return fail('not_found', 'Entreprise introuvable')
  return ok()
}
