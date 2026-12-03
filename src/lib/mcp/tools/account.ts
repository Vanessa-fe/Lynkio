import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { readAccount } from '@/lib/services/account'
import type { ReadContext } from '@/lib/services/types'
import { READ_ONLY, guarded, toolError, toolResult } from '../format'

// Outil whoami : le compte auquel l'assistant est branché (étape 7, gardé à l'étape 8). Lu dans la base avec le
// client du jeton : il valide toute la chaîne jeton → contexte → RLS → base.

const output = z.object({
  userId: z.string().describe('Identifiant du compte Filonea'),
  firstName: z.string().nullable().describe('Prénom'),
  businessName: z.string().nullable().describe('Nom de l’activité'),
})

export function registerAccountTools(server: McpServer, ctx: ReadContext): void {
  server.registerTool(
    'whoami',
    {
      title: 'Compte Filonea connecté',
      description: 'Donne le compte Filonea auquel l’assistant est connecté : identifiant, prénom, nom de l’activité.',
      outputSchema: output,
      annotations: READ_ONLY,
    },
    async () =>
      guarded('whoami', async () => {
        const account = await readAccount(ctx)
        if (!account.ok) return toolError(account.error.message)
        return toolResult(account.data satisfies z.infer<typeof output>)
      })
  )
}
