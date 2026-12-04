import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { readAccount } from '@/lib/services/account'
import { readAccountClock } from '@/lib/services/clock'
import type { ReadContext } from '@/lib/services/types'
import { READ_ONLY, guarded, toolError, toolResult } from '../format'

// Outil whoami : le compte auquel l'assistant est branché (étape 7, gardé à l'étape 8) et la date du jour dans son
// fuseau (étape 9A), lue dans la base : l'assistant en a besoin pour transformer « jeudi » en date.

const output = z.object({
  userId: z.string().describe('Identifiant du compte Filonea'),
  firstName: z.string().nullable().describe('Prénom'),
  businessName: z.string().nullable().describe('Nom de l’activité'),
  timezone: z.string().describe('Fuseau du compte (« Europe/Paris »)'),
  today: z.string().describe('Aujourd’hui dans le fuseau du compte (AAAA-MM-JJ) : base des jours relatifs (« jeudi », « dans une semaine »)'),
  todayLabel: z.string().describe('Aujourd’hui en mots (« vendredi 4 décembre »)'),
})

export function registerAccountTools(server: McpServer, ctx: ReadContext): void {
  server.registerTool(
    'whoami',
    {
      title: 'Compte Filonea connecté',
      description:
        'Donne le compte Filonea auquel l’assistant est connecté (identifiant, prénom, nom de l’activité) et la date ' +
        'du jour dans son fuseau. À lire avant de programmer une relance ou de noter un échange pour un jour relatif.',
      outputSchema: output,
      annotations: READ_ONLY,
    },
    async () =>
      guarded('whoami', async () => {
        const [account, clock] = await Promise.all([readAccount(ctx), readAccountClock(ctx)])
        if (!account.ok) return toolError(account.error.message, account.error.code)
        if (!clock.ok) return toolError(clock.error.message, clock.error.code)
        const { timezone, today, todayLabel } = clock.data
        return toolResult({ ...account.data, timezone, today, todayLabel } satisfies z.infer<typeof output>)
      })
  )
}
