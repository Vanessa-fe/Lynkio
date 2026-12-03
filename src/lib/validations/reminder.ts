import { z } from 'zod'

export const reminderPriorities = ['low', 'medium', 'high'] as const

export type ReminderPriority = (typeof reminderPriorities)[number]

export const reminderPriorityLabels: Record<ReminderPriority, string> = {
  low: 'Faible',
  medium: 'Moyenne',
  high: 'Haute',
}

export const reminderPriorityColors: Record<ReminderPriority, string> = {
  low: 'text-gray-600',
  medium: 'text-blue-600',
  high: 'text-red-600',
}

export const reminderPriorityBadgeVariants: Record<
  ReminderPriority,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  low: 'secondary',
  medium: 'default',
  high: 'destructive',
}

const baseReminderSchema = z.object({
  companyId: z.string().uuid().optional().nullable(),
  title: z.string().min(1, 'Le titre est requis').max(200).trim(),
  dueAt: z.coerce.date(),
  priority: z.enum(reminderPriorities).default('medium'),
})

export const createReminderSchema = baseReminderSchema

export const updateReminderSchema = baseReminderSchema.partial()

export type CreateReminderInput = z.infer<typeof createReminderSchema>
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>

// Ancienne règle « en retard à l'heure près », encore lue par la liste des relances. Supprimée quand la liste
// lira la vue reminders_open (« en retard » = prévue un jour précédent, supabase/functions/_shared/open-reminders.ts)
export function isReminderOverdue(dueAt: Date, completedAt?: Date | null): boolean {
  if (completedAt) return false
  return new Date(dueAt) < new Date()
}
