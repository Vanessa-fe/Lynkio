// Relances ouvertes, côté TypeScript : lecture des lignes de la vue reminders_open et leurs libellés.
//
// La règle « du jour / en retard » vit dans la base, dans le fuseau du compte (migrations 00105, 00106) :
// due_on (jour de l'échéance), days_until (0 aujourd'hui, -1 hier, 1 demain), is_due, is_overdue. « En retard »
// veut dire prévue un jour précédent : une relance de 9 h reste « du jour » toute la journée. Ce fichier ne
// recalcule jamais « aujourd'hui » : il vérifie et convertit les lignes, puis les met en mots.
//
// Partagé par l'app (src/lib) et par Sophie (supabase/functions/sophie-chat). Sans import : testé par
// `npm run check` (src/lib/__checks__/open-reminders.check.ts).

/** Colonnes lues par tous les lecteurs de la vue : la même liste partout */
export const OPEN_REMINDER_COLUMNS =
  'id, company_id, company_name, company_kind, title, priority, due_at, due_on, days_until, is_due, is_overdue, created_via'

/** Ligne de la vue telle que la base la renvoie : toutes les colonnes d'une vue peuvent être vides */
export type OpenReminderRow = {
  id: string | null
  company_id: string | null
  company_name: string | null
  company_kind: string | null
  title: string | null
  priority: string | null
  due_at: string | null
  due_on: string | null
  days_until: number | null
  is_due: boolean | null
  is_overdue: boolean | null
  created_via: string | null
}

/** Relance ouverte, vérifiée : ce que les écrans et Sophie utilisent */
export type OpenReminder = {
  id: string
  companyId: string | null
  companyName: string | null
  companyKind: 'organization' | 'individual' | null
  title: string
  priority: 'low' | 'medium' | 'high'
  // Instant de l'échéance (ISO) : l'heure affichée
  dueAt: string
  // Jour de l'échéance dans le fuseau du compte (AAAA-MM-JJ)
  dueOn: string
  // 0 aujourd'hui, -1 hier, 1 demain
  daysUntil: number
  // Du jour ou en retard
  isDue: boolean
  // Prévue un jour précédent
  isOverdue: boolean
  createdVia: 'app' | 'mcp'
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const PRIORITIES = ['low', 'medium', 'high'] as const

/**
 * Une ligne vérifiée et convertie. null si une colonne indispensable manque ou n'a pas la forme attendue :
 * la relance est alors ignorée plutôt que mal affichée. Priorité absente : « medium », comme à la création.
 */
export function toOpenReminder(row: OpenReminderRow): OpenReminder | null {
  if (
    !row.id ||
    !row.title ||
    !row.due_at ||
    !row.due_on ||
    !DAY.test(row.due_on) ||
    typeof row.days_until !== 'number' ||
    !Number.isInteger(row.days_until) ||
    typeof row.is_due !== 'boolean' ||
    typeof row.is_overdue !== 'boolean'
  ) {
    return null
  }
  return {
    id: row.id,
    companyId: row.company_id,
    companyName: row.company_name,
    companyKind: row.company_kind === 'organization' || row.company_kind === 'individual' ? row.company_kind : null,
    title: row.title,
    priority: (PRIORITIES as readonly string[]).includes(row.priority ?? '') ? (row.priority as OpenReminder['priority']) : 'medium',
    dueAt: row.due_at,
    dueOn: row.due_on,
    daysUntil: row.days_until,
    isDue: row.is_due,
    isOverdue: row.is_overdue,
    createdVia: row.created_via === 'mcp' ? 'mcp' : 'app',
  }
}

/**
 * Seule fonction de lecture : toutes les lignes, vérifiées et converties. Une ligne illisible est écartée et
 * signalée dans les journaux (jamais une erreur pour l'écran).
 */
export function toOpenReminders(rows: readonly OpenReminderRow[] | null | undefined): OpenReminder[] {
  const reminders: OpenReminder[] = []
  for (const row of rows ?? []) {
    const reminder = toOpenReminder(row)
    if (reminder) reminders.push(reminder)
    else console.error('Relance illisible ignorée (reminders_open) :', row.id ?? 'sans identifiant')
  }
  return reminders
}

export type ReminderTone = 'overdue' | 'today' | 'soon' | 'later'

/** En retard (un jour précédent), du jour, bientôt (dans les 7 prochains jours), plus tard */
export function reminderTone(daysUntil: number): ReminderTone {
  if (daysUntil < 0) return 'overdue'
  if (daysUntil === 0) return 'today'
  return daysUntil <= 7 ? 'soon' : 'later'
}

const FORMATS = {
  // « lundi 8 décembre »
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  // « lundi 8 »
  weekday: { weekday: 'long', day: 'numeric' },
  // « 8 décembre »
  medium: { day: 'numeric', month: 'long' },
  // « 8 déc. »
  short: { day: 'numeric', month: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>

/** Année, mois, jour d'un jour AAAA-MM-JJ (déjà vérifié par toOpenReminder ou produit par shiftDay) */
function dayParts(day: string): { year: number; month: number; date: number } {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number)
  return { year, month, date }
}

/**
 * Un jour (AAAA-MM-JJ) en mots. C'est un jour du calendrier, pas un instant : il s'affiche tel quel, sans
 * conversion de fuseau.
 */
export function formatDueOn(dueOn: string, style: keyof typeof FORMATS = 'long'): string {
  const { year, month, date } = dayParts(dueOn)
  return new Intl.DateTimeFormat('fr-FR', { ...FORMATS[style], timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, date)))
}

/** « aujourd’hui », « demain », « hier », sinon « le lundi 8 décembre » (ou « le 8 déc. » en court) */
export function dueDayPhrase(reminder: Pick<OpenReminder, 'daysUntil' | 'dueOn'>, style: keyof typeof FORMATS = 'long'): string {
  if (reminder.daysUntil === 0) return 'aujourd’hui'
  if (reminder.daysUntil === 1) return 'demain'
  if (reminder.daysUntil === -1) return 'hier'
  return `le ${formatDueOn(reminder.dueOn, style)}`
}

/** Le jour décalé de n jours (AAAA-MM-JJ), sans fuseau : « 2026-12-31 » + 1 = « 2027-01-01 » */
export function shiftDay(day: string, days: number): string {
  const { year, month, date } = dayParts(day)
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10)
}

/**
 * Aujourd'hui (AAAA-MM-JJ) dans le fuseau du compte, tel que la base l'a compté pour ces relances (jour de
 * l'échéance moins les jours restants). null sans relance : l'écran prend alors son propre jour d'affichage.
 */
export function todayOf(reminders: readonly Pick<OpenReminder, 'dueOn' | 'daysUntil'>[]): string | null {
  const first = reminders[0]
  return first ? shiftDay(first.dueOn, -first.daysUntil) : null
}
