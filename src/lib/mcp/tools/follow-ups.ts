import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { readOpenReminders } from '@/lib/services/reminders'
import { followUpCounts } from '@/lib/services/prospect-read-rows'
import type { ReadContext } from '@/lib/services/types'
import { READ_ONLY, followUpSchema, guarded, toFollowUp, toolError, toolResult } from '../format'

// Outil list_follow_ups_due : les relances à faire (étape 8 du plan MCP). « Aujourd'hui », « en retard » et les
// jours restants viennent de la vue reminders_open, dans le fuseau du compte : rien n'est recalculé ici.

const MAX_FOLLOW_UPS = 100

const input = z.object({
  within_days: z
    .number()
    .int('Nombre entier attendu')
    .min(0, 'Au moins 0 jour')
    .max(30, 'Au plus 30 jours')
    .default(0)
    .describe('0 (par défaut) : relances du jour et en retard ; 7 : jusqu’à dans 7 jours, retards compris (30 au plus)'),
})

const output = z.object({
  withinDays: z.number().int(),
  counts: z
    .object({ overdue: z.number().int(), today: z.number().int(), upcoming: z.number().int() })
    .describe('Nombre de relances en retard, du jour et à venir, parmi celles rendues'),
  followUps: z.array(followUpSchema).describe('De la plus ancienne à la plus lointaine : les retards d’abord'),
  truncated: z.boolean().describe(`Vrai s’il y en a plus de ${MAX_FOLLOW_UPS} : seules les ${MAX_FOLLOW_UPS} plus proches sont rendues`),
})

export function registerFollowUpTools(server: McpServer, ctx: ReadContext): void {
  server.registerTool(
    'list_follow_ups_due',
    {
      title: 'Relances à faire',
      description:
        'Relances à faire dans Filonea : par défaut celles du jour et en retard ; within_days élargit aux prochains ' +
        'jours. Les jours sont comptés dans le fuseau du compte ; dueDay les donne en mots (« aujourd’hui », « hier »…).',
      inputSchema: input,
      outputSchema: output,
      annotations: READ_ONLY,
    },
    async ({ within_days }) =>
      guarded('list_follow_ups_due', async () => {
        const reminders = await readOpenReminders(ctx, { withinDays: within_days, limit: MAX_FOLLOW_UPS + 1 })
        if (!reminders.ok) return toolError(reminders.error.message)
        const kept = reminders.data.slice(0, MAX_FOLLOW_UPS)
        return toolResult({
          withinDays: within_days,
          counts: followUpCounts(kept),
          followUps: kept.map(toFollowUp),
          truncated: reminders.data.length > MAX_FOLLOW_UPS,
        } satisfies z.infer<typeof output>)
      })
  )
}
