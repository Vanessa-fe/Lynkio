// Règles des écritures datées venues d'un assistant (serveur MCP) : jours permis pour une relance ou un échange,
// sens d'un message, et doublons (un assistant relance parfois son appel). Fonctions pures, sans import à
// l'exécution : testées par `npm run check` (src/lib/__checks__/write-rules.check.ts).
//
// « Aujourd'hui » n'est jamais calculé ici : il vient de la base (account_clock, dans le fuseau du compte) et
// arrive en paramètre, avec sa forme en mots pour les messages.

import type { CompanyInteractionType, InteractionDirection } from '@/types/models'

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Échange en double : même fiche, même type, même sens, même contenu, noté il y a moins de 10 minutes */
export const DUPLICATE_EXCHANGE_MINUTES = 10

/** Messages : leur sens (envoyé ou reçu) est indispensable (il fait avancer l'étape de la fiche) */
export const MESSAGE_TYPES = ['email', 'linkedin_message', 'whatsapp'] as const satisfies readonly CompanyInteractionType[]

/** Jour du calendrier qui existe vraiment (« 2026-02-30 » n'existe pas) */
export function isCalendarDay(day: string): boolean {
  if (!DAY_PATTERN.test(day)) return false
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number)
  const value = new Date(Date.UTC(year, month - 1, date))
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === date
}

/** Le même jour, `years` ans plus tard (ou plus tôt) ; un 29 février devient le 28 */
export function shiftYears(day: string, years: number): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  const target = year + years
  const lastDay = new Date(Date.UTC(target, month, 0)).getUTCDate()
  return `${String(target).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(date, lastDay)).padStart(2, '0')}`
}

type Today = { today: string; todayLabel: string }

export const INVALID_DAY = 'Date invalide : une date au format AAAA-MM-JJ est attendue'

/** Relance : d'aujourd'hui à dans un an. null si le jour est permis ; sinon le message, avec la date du jour */
export function followUpDayError(day: string, { today, todayLabel }: Today): string | null {
  if (!isCalendarDay(day)) return INVALID_DAY
  if (day < today) return `Date passée : aujourd’hui, c’est le ${todayLabel}. Une relance se programme aujourd’hui ou plus tard.`
  if (day > shiftYears(today, 1)) {
    return `Date trop lointaine : une relance se programme au plus tard dans un an (aujourd’hui, c’est le ${todayLabel}).`
  }
  return null
}

/** Échange : d'il y a un an à aujourd'hui. null si le jour est permis ; sinon le message, avec la date du jour */
export function exchangeDayError(day: string, { today, todayLabel }: Today): string | null {
  if (!isCalendarDay(day)) return INVALID_DAY
  if (day > today) {
    return `Date à venir : un échange se note une fois qu’il a eu lieu (aujourd’hui, c’est le ${todayLabel}). Pour plus tard, programme une relance.`
  }
  if (day < shiftYears(today, -1)) {
    return `Date trop ancienne : un échange se note au plus un an en arrière (aujourd’hui, c’est le ${todayLabel}).`
  }
  return null
}

/** Un message (e-mail, LinkedIn, WhatsApp) sans son sens est refusé ; null si tout va bien */
export function directionError(type: CompanyInteractionType, direction: InteractionDirection | null | undefined): string | null {
  if (!direction && (MESSAGE_TYPES as readonly string[]).includes(type)) {
    return 'Précise le sens du message : outgoing (envoyé) ou incoming (reçu)'
  }
  return null
}

/** Texte comparé sans casse ni différence d'espaces ; vide = absent */
export function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const normalize = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  return normalize(a) === normalize(b)
}

/** Relance déjà programmée : même fiche (ou aucune), même jour, même titre. Son identifiant, sinon null */
export function findDuplicateFollowUp(
  open: readonly { id: string; companyId: string | null; dueOn: string; title: string }[],
  wanted: { companyId: string | null; day: string; title: string }
): string | null {
  const found = open.find(
    (reminder) => reminder.companyId === wanted.companyId && reminder.dueOn === wanted.day && sameText(reminder.title, wanted.title)
  )
  return found?.id ?? null
}

/** Nom d'une personne comparé sans casse, accents ni différence d'espaces (« Léa  DURAND » = « lea durand ») */
export function personKey(firstName: string | null | undefined, lastName: string | null | undefined): string {
  return [firstName, lastName]
    .map((part) => (part ?? '').normalize('NFD').replace(/[̀-ͯ]/g, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Personne déjà là sous le même nom (serveur MCP seulement : un assistant peut répéter son appel, et une
 * personne sans e-mail ni LinkedIn ne se reconnaît que par son nom). La première trouvée, sinon null.
 */
export function findSameNamePerson<T extends { first_name: string | null; last_name: string | null }>(
  people: readonly T[],
  wanted: { firstName?: string | null; lastName?: string | null }
): T | null {
  const key = personKey(wanted.firstName, wanted.lastName)
  if (!key) return null
  return people.find((person) => personKey(person.first_name, person.last_name) === key) ?? null
}

export type RecentExchange = {
  id: string
  type: CompanyInteractionType
  direction: InteractionDirection | null
  content: string | null
  occurred_at: string
  created_at: string
}

/**
 * Échange déjà noté : même type, même sens, même contenu, enregistré il y a moins de DUPLICATE_EXCHANGE_MINUTES
 * (les lignes sont déjà celles de la fiche). La ligne trouvée, sinon null.
 */
export function findDuplicateExchange(
  recent: readonly RecentExchange[],
  wanted: { type: CompanyInteractionType; direction: InteractionDirection | null; content: string | null | undefined },
  now: Date
): RecentExchange | null {
  const since = now.getTime() - DUPLICATE_EXCHANGE_MINUTES * 60 * 1000
  return (
    recent.find(
      (row) =>
        row.type === wanted.type &&
        (row.direction ?? null) === (wanted.direction ?? null) &&
        sameText(row.content, wanted.content) &&
        new Date(row.created_at).getTime() >= since
    ) ?? null
  )
}
