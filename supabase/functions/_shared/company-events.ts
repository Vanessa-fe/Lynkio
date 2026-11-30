// Lecture des annonces officielles d'une entreprise déjà suivie (veille de prospection-run), sans IA.
// Règles pures, vérifiées par src/lib/__checks__/company-events.check.ts.
//
//   BODACC « Modifications diverses » / immatriculation :
//     - administration modifiée                → manager_change (nouveau dirigeant)
//     - nouveau siège, transfert du siège       → headquarters_move
//     - dissolution, cessation, liquidation…    → rien (l'entreprise ferme : pas une opportunité)
//   Registre : établissement secondaire en activité créé récemment → branch_opened,
//     sauf s'il date de la création de l'entreprise (déjà couvert par « Création récente »).
//
// Ce fichier n'importe rien : il est lu par l'application (Node) comme par les fonctions (Deno).

/** Fenêtre de recherche : la durée de validité des trois signaux (signal_types.default_ttl_days) */
export const COMPANY_EVENT_WINDOW_DAYS = 180

export type CompanyEventType = 'manager_change' | 'headquarters_move'

/** Les champs JSON du BODACC sont des chaînes ; un champ illisible vaut un objet vide */
function parseJson(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object') return value as Record<string, unknown>
  if (typeof value !== 'string' || !value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ')
}

/** Description de l'annonce (modification ou immatriculation) */
export function bodaccChangeText(record: { modificationsgenerales?: unknown; acte?: unknown }): string {
  const changes = parseJson(record.modificationsgenerales)
  const act = parseJson(record.acte)
  const registration = parseJson(act.immatriculation)
  return [changes.descriptif, act.descriptif, registration.categorieImmatriculation]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .trim()
}

const CLOSING = /dissolution|cessation|liquidation|radiation|transmission universelle|mise en sommeil|fermeture/
const MANAGER = /administration|dirigeant|g[ée]rant|pr[ée]sident/
const MOVE = /nouveau si[èe]ge|transfert de l'[ée]tablissement principal|transfert (de son |du )?si[èe]ge|adresse du si[èe]ge|nouvel [ée]tablissement principal/

// Rôles de dirigeant ; les commissaires aux comptes sont aussi dans « administration » mais n'en sont pas
const LEADER_ROLE = /pr[ée]sident|g[ée]rant|directeur g[ée]n[ée]ral|administrateur/
const AUDITOR = /commissaire aux comptes/

/**
 * Rôle de dirigeant qui change d'après le champ « administration » de l'annonce, ou null :
 * « nomination du Président : X » → « président » ; une annonce qui ne touche que le commissaire
 * aux comptes → null.
 */
export function leaderChange(administration: string | null): { role: string | null } | null {
  if (!administration) return null
  const parts = normalize(administration)
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter((part) => part && !AUDITOR.test(part) && LEADER_ROLE.test(part))
  if (parts.length === 0) return null
  const nomination = parts.map((part) => part.match(/nomination du (co-g[ée]rant|g[ée]rant|pr[ée]sident|directeur g[ée]n[ée]ral)/)).find(Boolean)
  return { role: nomination?.[1] ?? null }
}

/**
 * Signaux d'une annonce : aucun si l'entreprise ferme. Un changement d'administration ne compte
 * comme nouveau dirigeant que si le champ « administration » nomme un dirigeant (pas un commissaire
 * aux comptes) ; sans ce détail, on ne suppose rien.
 */
export function classifyBodaccChange(text: string, administration: string | null = null): CompanyEventType[] {
  const value = normalize(text)
  if (!value || CLOSING.test(value)) return []
  const types: CompanyEventType[] = []
  if (MANAGER.test(value) && leaderChange(administration)) types.push('manager_change')
  if (MOVE.test(value)) types.push('headquarters_move')
  return types
}

/** Champ « administration » de la personne morale de l'annonce */
export function bodaccAdministration(record: { listepersonnes?: unknown }): string | null {
  const people = parseJson(record.listepersonnes)
  const person = parseJson(Array.isArray(people.personne) ? people.personne[0] : people.personne)
  return typeof person.administration === 'string' && person.administration.trim() ? person.administration.trim() : null
}

/** Ville du siège indiquée dans l'annonce (pour la phrase de la fiche) */
export function bodaccHeadquartersCity(record: { listepersonnes?: unknown }): string | null {
  const people = parseJson(record.listepersonnes)
  const person = parseJson(Array.isArray(people.personne) ? people.personne[0] : people.personne)
  const address = parseJson(person.adresseSiegeSocial ?? person.adressePP)
  return typeof address.ville === 'string' && address.ville.trim() ? address.ville.trim() : null
}

export type EstablishmentLike = {
  siret: string
  date_creation: string | null
  est_siege: boolean | null
  etat_administratif: string | null
}

const DAY = 86_400_000

/**
 * Établissements ouverts récemment : secondaires, en activité, créés dans la fenêtre, et au moins
 * 90 jours après l'entreprise elle-même (sinon c'est sa création, déjà signalée).
 */
export function recentBranches<T extends EstablishmentLike>(
  establishments: T[],
  companyCreatedOn: string | null,
  now: Date = new Date()
): T[] {
  const windowStart = now.getTime() - COMPANY_EVENT_WINDOW_DAYS * DAY
  const companyStart = companyCreatedOn ? new Date(companyCreatedOn).getTime() : NaN
  return establishments.filter((establishment) => {
    if (establishment.est_siege || establishment.etat_administratif !== 'A' || !establishment.date_creation) return false
    const opened = new Date(establishment.date_creation).getTime()
    if (Number.isNaN(opened) || opened < windowStart || opened > now.getTime()) return false
    return Number.isNaN(companyStart) || opened - companyStart >= 90 * DAY
  })
}

/** Fin de validité d'un signal : date de l'événement + fenêtre */
export function eventExpiry(eventDate: string): string | null {
  const start = new Date(eventDate).getTime()
  return Number.isNaN(start) ? null : new Date(start + COMPANY_EVENT_WINDOW_DAYS * DAY).toISOString()
}
