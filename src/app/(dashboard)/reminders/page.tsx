import { RemindersList } from '@/components/reminders/reminders-list'
import { ReminderFormDialog } from '@/components/reminders/reminder-form-dialog'
import { RemindersWeek } from '@/components/reminders/reminders-week'
import { countOpenReminders, getCompletedReminders, getOpenReminders } from '@/lib/queries/reminders'
import { getCompanyChoices } from '@/lib/queries/prospection'

/**
 * Suivi (lot 1.10, décision du 17/11/2026 : relances seulement, le Kanban reste dans Entreprises).
 * Les relances par jour : aujourd'hui, en retard, à venir, puis les terminées, gardées en historique.
 */
export default async function RemindersPage() {
  // Relances à faire (classées par la base, fuseau du compte), et les 50 dernières terminées pour l'historique
  // (filtre « Terminées » ou « Toutes »)
  const [open, completed, totalCount, companies] = await Promise.all([
    getOpenReminders({ limit: 200 }),
    getCompletedReminders({ limit: 50 }),
    countOpenReminders(),
    getCompanyChoices(),
  ])

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold md:text-4xl">Suivi</h1>
        </div>
        <div className="shrink-0">
          <ReminderFormDialog companies={companies} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <RemindersList open={open} completed={completed} totalCount={totalCount} companies={companies} hideCreate />
        <div className="xl:sticky xl:top-6">
          <RemindersWeek reminders={open} now={new Date()} />
        </div>
      </div>
    </div>
  )
}
