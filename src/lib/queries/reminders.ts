import { createClient } from '@/lib/supabase/server'
import type { ReminderWithRelations } from '@/types'
import { getAuthUser } from '@/lib/supabase/auth'
import {
  OPEN_REMINDER_COLUMNS,
  toOpenReminders,
  type OpenReminder,
} from '../../../supabase/functions/_shared/open-reminders'

// Relances, côté écrans. Les relances à faire passent toutes par la vue reminders_open (« du jour », « en
// retard », jours restants : comptés par la base dans le fuseau du compte) et par toOpenReminders, la seule
// lecture de ses lignes. L'historique (relances terminées) se lit dans la table.

/**
 * Relances à faire, de la plus proche à la plus lointaine.
 * - dueOnly : seulement celles du jour ou en retard (accueil).
 * - withCompanyOnly : seulement celles rattachées à une fiche (pipeline).
 */
export async function getOpenReminders(
  options: { companyId?: string; dueOnly?: boolean; withCompanyOnly?: boolean; limit?: number } = {}
): Promise<OpenReminder[]> {
  const user = await getAuthUser()
  if (!user) return []
  const supabase = await createClient()

  let query = supabase
    .from('reminders_open')
    .select(OPEN_REMINDER_COLUMNS)
    .eq('user_id', user.id)
    .order('due_at', { ascending: true })
  if (options.companyId) query = query.eq('company_id', options.companyId)
  if (options.dueOnly) query = query.eq('is_due', true)
  if (options.withCompanyOnly) query = query.filter('company_id', 'not.is', null)
  if (options.limit) query = query.limit(options.limit)

  const { data, error } = await query
  if (error) {
    console.error('Open reminders error:', error)
    return []
  }
  return toOpenReminders(data)
}

/** Nombre de relances à faire : toutes, du jour ou en retard (due), ou seulement en retard (overdue) */
export async function countOpenReminders(filter: 'all' | 'due' | 'overdue' = 'all'): Promise<number> {
  const user = await getAuthUser()
  if (!user) return 0
  const supabase = await createClient()

  let query = supabase.from('reminders_open').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
  if (filter === 'due') query = query.eq('is_due', true)
  if (filter === 'overdue') query = query.eq('is_overdue', true)

  const { count, error } = await query
  if (error) console.error('Open reminders count error:', error)
  return count ?? 0
}

/** Historique : relances terminées, les plus récentes d'abord */
export async function getCompletedReminders(
  options: { companyId?: string; limit?: number } = {}
): Promise<ReminderWithRelations[]> {
  const user = await getAuthUser()
  if (!user) return []
  const supabase = await createClient()

  let query = supabase
    .from('reminders')
    .select('*, company:companies(id, name)')
    .eq('user_id', user.id)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
  if (options.companyId) query = query.eq('company_id', options.companyId)
  if (options.limit) query = query.limit(options.limit)

  const { data, error } = await query
  if (error) {
    console.error('Completed reminders error:', error)
    return []
  }
  return (data ?? []) as ReminderWithRelations[]
}

/** Relances d'une fiche : à faire, et l'historique (la fiche le montre) */
export async function getCompanyReminders(
  companyId: string
): Promise<{ open: OpenReminder[]; completed: ReminderWithRelations[] }> {
  const [open, completed] = await Promise.all([
    getOpenReminders({ companyId }),
    getCompletedReminders({ companyId }),
  ])
  return { open, completed }
}
