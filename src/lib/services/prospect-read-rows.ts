// Lectures d'une fiche et de la recherche (services/prospect-reads.ts, serveur MCP) : les lignes de la base,
// vérifiées et converties en objets propres, en fonctions pures. Sans import à l'exécution : testé par
// `npm run check` (src/lib/__checks__/prospect-read-rows.check.ts).
//
// Les colonnes d'une fonction SQL peuvent toutes être vides pour TypeScript : elles sont vérifiées ici, jamais
// prises pour sûres. Les tables, elles, ont leurs contraintes (valeurs permises, non vides) : leurs types suffisent.

import type { Database } from '@/types/database'
import type {
  CompanyInteractionStatus,
  CompanyInteractionType,
  CompanyKind,
  CompanyOrigin,
  InteractionDirection,
  PipelineStageKind,
  SizeCategory,
} from '@/types/models'
import type { OpenReminder } from '../../../supabase/functions/_shared/open-reminders'

type Tables = Database['public']['Tables']

export const COMPANY_KINDS = ['organization', 'individual'] as const satisfies readonly CompanyKind[]
export const STAGE_KINDS = ['open', 'won', 'lost', 'excluded'] as const satisfies readonly PipelineStageKind[]
export const COMPANY_ORIGINS = ['manual', 'import', 'detector', 'mcp'] as const satisfies readonly CompanyOrigin[]
export const INTERACTION_DIRECTIONS = ['incoming', 'outgoing'] as const satisfies readonly InteractionDirection[]
/** Ce qui a fait trouver la fiche : son nom, son site, son SIREN ou numéro BCE, une de ses personnes */
export const MATCHED_ON = ['name', 'website', 'registration', 'contact'] as const
export type MatchedOn = (typeof MATCHED_ON)[number]

/** Ce qu'une fiche rend au plus (décisions du 3/12, étape 8) */
export const PROSPECT_LIMITS = { contacts: 20, exchanges: 10 } as const
/** Textes libres envoyés en extraits, coupés avec « … » (décision du 3/12) */
export const TEXT_LIMITS = { subject: 200, exchange: 300, notes: 1000 } as const

const DAY = /^\d{4}-\d{2}-\d{2}$/

const isOneOf = <T extends string>(values: readonly T[], value: string | null | undefined): value is T =>
  (values as readonly string[]).includes(value ?? '')

/** Texte d'une ligne, espaces resserrés, coupé à `max` caractères avec « … ». null s'il est vide. */
export function excerpt(text: string | null | undefined, max: number): string | null {
  const compact = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!compact) return null
  // Par caractères (et non par unités UTF-16) : un émoji n'est jamais coupé en deux
  const characters = Array.from(compact)
  if (characters.length <= max) return compact
  return `${characters.slice(0, max - 1).join('').trimEnd()}…`
}

/** Prénom et nom, ou null si les deux sont vides */
export function personName(firstName: string | null | undefined, lastName: string | null | undefined): string | null {
  return [firstName, lastName].map((part) => part?.trim()).filter(Boolean).join(' ') || null
}

export type ProspectStage = { name: string; kind: PipelineStageKind }

// ---------------------------------------------------------------------------------------------------------
// Recherche (fonction SQL search_prospects, 00105)
// ---------------------------------------------------------------------------------------------------------

export type SearchProspectRow = Database['public']['Functions']['search_prospects']['Returns'][number]

export type ProspectMatch = {
  id: string
  name: string
  kind: CompanyKind
  city: string | null
  website: string | null
  stage: ProspectStage | null
  // En démarche depuis (null : découverte, pas encore en démarche)
  engagedAt: string | null
  lastInteractionAt: string | null
  // Jour de la prochaine relance à faire, dans le fuseau du compte (AAAA-MM-JJ)
  nextFollowUpOn: string | null
  // null pour la liste (recherche vide)
  matchedOn: MatchedOn | null
  // Personne qui a fait trouver la fiche (matchedOn = « contact »)
  matchedContact: string | null
}

/** Une ligne vérifiée ; null si l'identifiant, le nom ou la nature manquent (ligne ignorée plutôt que fausse) */
export function toProspectMatch(row: SearchProspectRow): ProspectMatch | null {
  if (!row.company_id || !row.name || !isOneOf(COMPANY_KINDS, row.kind)) return null
  return {
    id: row.company_id,
    name: row.name,
    kind: row.kind,
    city: row.city ?? null,
    website: row.website ?? null,
    stage: row.stage_name && isOneOf(STAGE_KINDS, row.stage_kind) ? { name: row.stage_name, kind: row.stage_kind } : null,
    engagedAt: row.engaged_at ?? null,
    lastInteractionAt: row.last_interaction_at ?? null,
    nextFollowUpOn: row.next_reminder_on && DAY.test(row.next_reminder_on) ? row.next_reminder_on : null,
    matchedOn: isOneOf(MATCHED_ON, row.matched_on) ? row.matched_on : null,
    matchedContact: row.matched_contact ?? null,
  }
}

/** Seule lecture des résultats de search_prospects : une ligne illisible est écartée et signalée */
export function toProspectMatches(rows: readonly SearchProspectRow[] | null | undefined): ProspectMatch[] {
  const matches: ProspectMatch[] = []
  for (const row of rows ?? []) {
    const match = toProspectMatch(row)
    if (match) matches.push(match)
    else console.error('Résultat de recherche illisible ignoré (search_prospects) :', row.company_id ?? 'sans identifiant')
  }
  return matches
}

// ---------------------------------------------------------------------------------------------------------
// Fiche
// ---------------------------------------------------------------------------------------------------------

/** Colonnes lues pour une fiche (avec son étape) */
export const PROSPECT_COLUMNS =
  'id, name, kind, sector, city, postal_code, country, website, registration_id, legal_form, size_category, origin, source_url, created_at, engaged_at, next_action, estimated_amount, score, notes, last_interaction_at, stage:pipeline_stages(name, kind)'

export type ProspectCompanyRow = Pick<
  Tables['companies']['Row'],
  | 'id' | 'name' | 'kind' | 'sector' | 'city' | 'postal_code' | 'country' | 'website' | 'registration_id'
  | 'legal_form' | 'size_category' | 'origin' | 'source_url' | 'created_at' | 'engaged_at' | 'next_action'
  | 'estimated_amount' | 'score' | 'notes' | 'last_interaction_at'
> & { stage: Pick<Tables['pipeline_stages']['Row'], 'name' | 'kind'> | null }

export const PROSPECT_CONTACT_COLUMNS =
  'id, first_name, last_name, role, is_decision_maker, email, phone, linkedin_url, opted_out_at'

export type ProspectContactRow = Pick<
  Tables['company_contacts']['Row'],
  'id' | 'first_name' | 'last_name' | 'role' | 'is_decision_maker' | 'email' | 'phone' | 'linkedin_url' | 'opted_out_at'
>

export const PROSPECT_EXCHANGE_COLUMNS =
  'id, type, direction, status, occurred_at, subject, content, contact:company_contacts(first_name, last_name)'

export type ProspectExchangeRow = Pick<
  Tables['company_interactions']['Row'],
  'id' | 'type' | 'direction' | 'status' | 'occurred_at' | 'subject' | 'content'
> & { contact: Pick<Tables['company_contacts']['Row'], 'first_name' | 'last_name'> | null }

export type ProspectContact = {
  id: string
  name: string | null
  role: string | null
  isDecisionMaker: boolean
  // Ne souhaite plus être contactée : aucune coordonnée n'est donnée (décision du 3/12)
  optedOut: boolean
  email: string | null
  phone: string | null
  linkedinUrl: string | null
}

export type ProspectExchange = {
  id: string
  // Les événements notés par Filonea (system_event) ne sont pas des échanges : jamais rendus
  type: Exclude<CompanyInteractionType, 'system_event'>
  direction: InteractionDirection | null
  status: CompanyInteractionStatus
  occurredAt: string
  contactName: string | null
  subject: string | null
  // Début du contenu (TEXT_LIMITS.exchange caractères)
  excerpt: string | null
}

export type ProspectDetail = {
  id: string
  name: string
  kind: CompanyKind
  sector: string | null
  city: string | null
  postalCode: string | null
  country: string
  website: string | null
  // SIREN (France) ou numéro BCE (Belgique)
  registrationId: string | null
  legalForm: string | null
  sizeCategory: SizeCategory | null
  origin: CompanyOrigin
  sourceUrl: string | null
  createdAt: string
  stage: ProspectStage | null
  engagedAt: string | null
  nextAction: string | null
  // Montant estimé, en euros hors taxes
  estimatedAmount: number | null
  // Compatibilité avec le client idéal, sur 100 (pas une probabilité de signer)
  score: number | null
  // Début des notes de la fiche (TEXT_LIMITS.notes caractères)
  notes: string | null
  lastInteractionAt: string | null
  contacts: ProspectContact[]
  recentExchanges: ProspectExchange[]
  openFollowUps: OpenReminder[]
}

/** Personne d'une fiche ; sans coordonnées si elle ne souhaite plus être contactée */
export function toProspectContact(row: ProspectContactRow): ProspectContact {
  const optedOut = row.opted_out_at !== null
  return {
    id: row.id,
    name: personName(row.first_name, row.last_name),
    role: row.role,
    isDecisionMaker: row.is_decision_maker,
    optedOut,
    email: optedOut ? null : row.email,
    phone: optedOut ? null : row.phone,
    linkedinUrl: optedOut ? null : row.linkedin_url,
  }
}

const isExchange = (row: ProspectExchangeRow): row is ProspectExchangeRow & { type: ProspectExchange['type'] } =>
  row.type !== 'system_event'

/**
 * La fiche, ses personnes (décideurs d'abord), ses derniers échanges (les plus récents d'abord, sans les
 * événements de Filonea) et ses relances à faire. Les listes sont bornées ici aussi (PROSPECT_LIMITS), même si
 * la requête les borne déjà.
 */
export function toProspectDetail(input: {
  company: ProspectCompanyRow
  contacts: readonly ProspectContactRow[]
  exchanges: readonly ProspectExchangeRow[]
  followUps: readonly OpenReminder[]
}): ProspectDetail {
  const { company } = input
  const contacts = input.contacts
    .map(toProspectContact)
    // Tri stable : les décideurs d'abord, l'ordre de la requête ensuite
    .sort((a, b) => Number(b.isDecisionMaker) - Number(a.isDecisionMaker))
    .slice(0, PROSPECT_LIMITS.contacts)
  const recentExchanges = input.exchanges
    .filter(isExchange)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
    .slice(0, PROSPECT_LIMITS.exchanges)
    .map((row) => ({
      id: row.id,
      type: row.type,
      direction: row.direction,
      status: row.status,
      occurredAt: row.occurred_at,
      contactName: row.contact ? personName(row.contact.first_name, row.contact.last_name) : null,
      subject: excerpt(row.subject, TEXT_LIMITS.subject),
      excerpt: excerpt(row.content, TEXT_LIMITS.exchange),
    }))

  return {
    id: company.id,
    name: company.name,
    kind: company.kind,
    sector: company.sector,
    city: company.city,
    postalCode: company.postal_code,
    country: company.country,
    website: company.website,
    registrationId: company.registration_id,
    legalForm: company.legal_form,
    sizeCategory: company.size_category,
    origin: company.origin,
    sourceUrl: company.source_url,
    createdAt: company.created_at,
    stage: company.stage ? { name: company.stage.name, kind: company.stage.kind } : null,
    engagedAt: company.engaged_at,
    nextAction: company.next_action,
    estimatedAmount: company.estimated_amount,
    score: company.score,
    notes: excerpt(company.notes, TEXT_LIMITS.notes),
    lastInteractionAt: company.last_interaction_at,
    contacts,
    recentExchanges,
    openFollowUps: [...input.followUps],
  }
}

// ---------------------------------------------------------------------------------------------------------
// Relances à faire
// ---------------------------------------------------------------------------------------------------------

/** En retard (prévues un jour précédent), du jour, à venir : d'après les jours restants comptés par la base */
export function followUpCounts(reminders: readonly Pick<OpenReminder, 'daysUntil'>[]) {
  return {
    overdue: reminders.filter((reminder) => reminder.daysUntil < 0).length,
    today: reminders.filter((reminder) => reminder.daysUntil === 0).length,
    upcoming: reminders.filter((reminder) => reminder.daysUntil > 0).length,
  }
}
