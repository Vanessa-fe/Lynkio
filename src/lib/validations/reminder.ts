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

/** Relance programmée pour un jour (serveur MCP) : l'heure est celle du compte, décidée par le service */
export const followUpByDaySchema = z.object({
  companyId: z.string().uuid('La fiche n’est pas valide').optional().nullable(),
  title: baseReminderSchema.shape.title,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide : une date au format AAAA-MM-JJ est attendue'),
  priority: z.enum(reminderPriorities).default('medium'),
})

export const updateReminderSchema = baseReminderSchema.partial()

export type CreateReminderInput = z.infer<typeof createReminderSchema>
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>
