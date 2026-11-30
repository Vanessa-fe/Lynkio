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

// ---------------------------------------------------------------------------------------------
// Reprise d'un commerce (BODACC « Ventes et cessions ») : achat d'un fonds par l'entreprise.
// Gardé : « Achat d'un … », « Mise en activité d'une société suite à achat », et « Autre achat,
// apport, attribution » seulement quand l'origine du fonds parle d'achat ou de cession.
// Écarté : apports, fusions, absorptions, scissions (une réorganisation entre sociétés, pas un
// nouveau propriétaire), location-gérance.

const TAKEOVER_CATEGORY = /^(achat d|mise en activit[ée] d'une soci[ée]t[ée] suite [àa] achat)/
const MIXED_CATEGORY = /^autre achat/
const PURCHASE_WORDS = /\bachat\b|acquis|cession|c[ée]d[ée]/
const NOT_A_TAKEOVER = /fusion|absorption|scission|apport/

export type Takeover = {
  /** SIREN de l'acheteur (personne de l'annonce) */
  siren: string | null
  /** Acheteur : société (pm) ou personne (pp) */
  buyerType: string | null
  /** Activité du fonds repris (« restaurant, bar, crêperie… ») */
  activity: string | null
  city: string | null
  postalCode: string | null
}

function firstOf(value: unknown): Record<string, unknown> {
  return parseJson(Array.isArray(value) ? value[0] : value)
}

/** Reprise d'un fonds d'après une annonce « vente » du BODACC, ou null */
export function readTakeover(record: { acte?: unknown; listepersonnes?: unknown; listeetablissements?: unknown }): Takeover | null {
  const act = parseJson(record.acte)
  const sale = parseJson(act.vente)
  const category = normalize(typeof sale.categorieVente === 'string' ? sale.categorieVente : '')
  const establishment = firstOf(parseJson(record.listeetablissements).etablissement)
  const origin = normalize(
    [act.descriptif, establishment.origineFonds].filter((part): part is string => typeof part === 'string').join(' ')
  )

  if (!category) return null
  // « Autre achat, apport, attribution » : le mot « apport » est dans l'intitulé, l'origine du fonds tranche
  if (MIXED_CATEGORY.test(category)) {
    if (!PURCHASE_WORDS.test(origin) || NOT_A_TAKEOVER.test(origin)) return null
  } else if (!TAKEOVER_CATEGORY.test(category) || NOT_A_TAKEOVER.test(category)) {
    return null
  }

  const person = firstOf(parseJson(record.listepersonnes).personne)
  const registration = parseJson(person.numeroImmatriculation)
  const rawSiren = typeof registration.numeroIdentification === 'string' ? registration.numeroIdentification.replace(/\s/g, '') : ''
  const address = parseJson(establishment.adresse)
  const activity = typeof establishment.activite === 'string' ? establishment.activite.replace(/\s+/g, ' ').trim() : ''
  return {
    siren: /^\d{9}$/.test(rawSiren) ? rawSiren : null,
    buyerType: typeof person.typePersonne === 'string' ? person.typePersonne : null,
    activity: activity ? activity.slice(0, 300) : null,
    city: typeof address.ville === 'string' && address.ville.trim() ? address.ville.trim() : null,
    postalCode: typeof address.codePostal === 'string' ? address.codePostal : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Croissance (veille des entreprises suivies), à partir du registre et du BOAMP :
//   - effectif en hausse : la tranche de salariés du registre passe au-dessus de celle notée ;
//   - chiffre d'affaires en hausse : comptes d'une année plus récente, au moins +20 % ;
//   - marché public remporté : avis d'attribution du BOAMP qui cite le SIRET ET le nom de l'entreprise.

// Tranches d'effectif INSEE, dans l'ordre (NN = non renseigné, ignoré)
const HEADCOUNT_ORDER = ['00', '01', '02', '03', '11', '12', '21', '22', '31', '32', '41', '42', '51', '52', '53']
export const HEADCOUNT_LABELS: Record<string, string> = {
  '00': '0 salarié', '01': '1 ou 2 salariés', '02': '3 à 5 salariés', '03': '6 à 9 salariés',
  '11': '10 à 19 salariés', '12': '20 à 49 salariés', '21': '50 à 99 salariés', '22': '100 à 199 salariés',
  '31': '200 à 249 salariés', '32': '250 à 499 salariés', '41': '500 à 999 salariés', '42': '1 000 à 1 999 salariés',
  '51': '2 000 à 4 999 salariés', '52': '5 000 à 9 999 salariés', '53': '10 000 salariés et plus',
}

/** Vrai si la tranche connue passe à une tranche supérieure (deux tranches renseignées) */
export function headcountGrew(before: string | null, after: string | null): boolean {
  const from = before ? HEADCOUNT_ORDER.indexOf(before) : -1
  const to = after ? HEADCOUNT_ORDER.indexOf(after) : -1
  return from >= 0 && to > from
}

/** Hausse minimale du chiffre d'affaires, et chiffre d'affaires de départ minimal (pas de +500 % sur 1 000 €) */
export const REVENUE_GROWTH_MIN = 0.2
const REVENUE_BASE_MIN = 20_000

export type RevenueGrowth = { fromYear: number; toYear: number; from: number; to: number; percent: number }

/**
 * Hausse du chiffre d'affaires entre les comptes notés et des comptes plus récents. Comparaison
 * seulement entre exercices proches (2 ans d'écart au plus) et récents (2 ans au plus avant
 * l'année en cours) : une hausse 2019 → 2023 n'est pas un signal d'aujourd'hui.
 */
export function revenueGrowth(
  before: { revenue: number | null; year: number | null },
  after: { revenue: number; year: number } | null,
  now: Date = new Date()
): RevenueGrowth | null {
  if (!after || !before.revenue || !before.year) return null
  if (after.year <= before.year || before.revenue < REVENUE_BASE_MIN) return null
  if (after.year - before.year > 2 || after.year < now.getFullYear() - 2) return null
  const ratio = after.revenue / before.revenue - 1
  if (ratio < REVENUE_GROWTH_MIN) return null
  return { fromYear: before.year, toYear: after.year, from: before.revenue, to: after.revenue, percent: Math.round(ratio * 100) }
}

const LEGAL_FORMS = /\b(sas|sasu|sarl|eurl|sa|sci|snc|selarl|scop|sca|groupe|group|france|societe|ste|et|cie|the|de|du|des|la|le|les)\b/g

function nameKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(LEGAL_FORMS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Le titulaire du marché est-il bien cette entreprise ? (noms comparés sans forme juridique) */
export function isContractWinner(winners: string[], companyNames: string[]): boolean {
  const names = companyNames.map(nameKey).filter((name) => name.length >= 3)
  return winners.map(nameKey).some((winner) =>
    winner.length >= 3 && names.some((name) => winner === name || (name.length >= 5 && (winner.includes(name) || name.includes(winner))))
  )
}
