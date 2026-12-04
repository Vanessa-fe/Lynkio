import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { reminderPriorities } from '@/lib/validations/reminder'
import { readOpenReminders, scheduleFollowUp } from '@/lib/services/reminders'
import { followUpCounts } from '@/lib/services/prospect-read-rows'
import type { ServiceContext } from '@/lib/services/types'
import {
  MCP_TEXT_LIMITS,
  READ_ONLY,
  WRITE_FAILED,
  dayInput,
  followUpSchema,
  guarded,
  toFollowUp,
  toolError,
  toolResult,
  writes,
} from '../format'

// Relances : list_follow_ups_due (étape 8) et schedule_follow_up (étape 9A). « Aujourd'hui », « en retard », les
// jours restants et l'heure d'une relance viennent de la base, dans le fuseau du compte : rien n'est recalculé ici.

const MAX_FOLLOW_UPS = 100

// ---------------------------------------------------------------------------------------------------------
// list_follow_ups_due
// ---------------------------------------------------------------------------------------------------------

const listInput = z.object({
  within_days: z
    .number()
    .int('Nombre entier attendu')
    .min(0, 'Au moins 0 jour')
    .max(30, 'Au plus 30 jours')
    .default(0)
    .describe('0 (par défaut) : relances du jour et en retard ; 7 : jusqu’à dans 7 jours, retards compris (30 au plus)'),
})

const listOutput = z.object({
  withinDays: z.number().int(),
  counts: z
    .object({ overdue: z.number().int(), today: z.number().int(), upcoming: z.number().int() })
    .describe('Nombre de relances en retard, du jour et à venir, parmi celles rendues'),
  followUps: z.array(followUpSchema).describe('De la plus ancienne à la plus lointaine : les retards d’abord'),
  truncated: z.boolean().describe(`Vrai s’il y en a plus de ${MAX_FOLLOW_UPS} : seules les ${MAX_FOLLOW_UPS} plus proches sont rendues`),
})

// ---------------------------------------------------------------------------------------------------------
// schedule_follow_up
// ---------------------------------------------------------------------------------------------------------

const scheduleInput = z.object({
  prospect_id: z
    .string()
    .uuid('Identifiant de fiche invalide')
    .optional()
    .describe('Fiche de la relance, donnée par search_prospects ; absent : relance sans fiche'),
  title: z
    .string({ error: 'Titre requis' })
    .trim()
    .min(1, 'Titre requis')
    .max(MCP_TEXT_LIMITS.title, `Titre trop long (${MCP_TEXT_LIMITS.title} caractères au plus)`)
    .describe('Ce qu’il faudra faire (« Relancer Marie pour le devis »)'),
  due_date: dayInput('Jour de la relance, d’aujourd’hui à dans un an'),
  priority: z.enum(reminderPriorities).default('medium').describe('low, medium (par défaut) ou high'),
})

const scheduleOutput = z.object({
  alreadyExisted: z
    .boolean()
    .describe('Vrai si la même relance (même fiche, même jour, même titre) existait déjà : rien n’a été créé'),
  followUp: followUpSchema,
})

export function registerFollowUpTools(server: McpServer, ctx: ServiceContext): void {
  server.registerTool(
    'list_follow_ups_due',
    {
      title: 'Relances à faire',
      description:
        'Relances à faire dans Filonea : par défaut celles du jour et en retard ; within_days élargit aux prochains ' +
        'jours. Les jours sont comptés dans le fuseau du compte ; dueDay les donne en mots (« aujourd’hui », « hier »…).',
      inputSchema: listInput,
      outputSchema: listOutput,
      annotations: READ_ONLY,
    },
    async ({ within_days }) =>
      guarded('list_follow_ups_due', async () => {
        const reminders = await readOpenReminders(ctx, { withinDays: within_days, limit: MAX_FOLLOW_UPS + 1 })
        if (!reminders.ok) return toolError(reminders.error.message, reminders.error.code)
        const kept = reminders.data.slice(0, MAX_FOLLOW_UPS)
        return toolResult({
          withinDays: within_days,
          counts: followUpCounts(kept),
          followUps: kept.map(toFollowUp),
          truncated: reminders.data.length > MAX_FOLLOW_UPS,
        } satisfies z.infer<typeof listOutput>)
      })
  )

  server.registerTool(
    'schedule_follow_up',
    {
      title: 'Programmer une relance',
      description:
        'Programme une relance dans Filonea, à 9 h le jour donné (fuseau du compte), sur une fiche ou sans fiche. ' +
        'Pour un jour relatif (« jeudi »), lis d’abord la date du jour avec whoami. La réponse redonne le jour en mots : ' +
        'vérifie-le avec l’utilisatrice. Une relance identique déjà programmée est renvoyée, pas recréée.',
      inputSchema: scheduleInput,
      outputSchema: scheduleOutput,
      annotations: writes(true),
    },
    async ({ prospect_id, title, due_date, priority }) =>
      guarded(
        'schedule_follow_up',
        async () => {
          const scheduled = await scheduleFollowUp(ctx, { companyId: prospect_id ?? null, title, day: due_date, priority })
          if (!scheduled.ok) return toolError(scheduled.error.message, scheduled.error.code)
          // Relue dans la vue : jour en mots et jours restants comptés par la base
          const reread = await readOpenReminders(ctx, { reminderId: scheduled.data.reminderId })
          const followUp = reread.ok ? reread.data[0] : undefined
          if (!followUp) return toolError('Relance enregistrée, mais impossible de la relire : vérifie avec list_follow_ups_due', 'reread_failed')
          return toolResult({ alreadyExisted: scheduled.data.alreadyExisted, followUp: toFollowUp(followUp) } satisfies z.infer<
            typeof scheduleOutput
          >)
        },
        WRITE_FAILED
      )
  )
}
