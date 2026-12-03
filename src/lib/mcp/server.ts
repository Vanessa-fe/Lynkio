import 'server-only'
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { readAccount } from '@/lib/services/account'
import type { ServiceContext } from '@/lib/services/types'

// Serveur MCP de Filonea : les outils proposés aux assistants (Claude, ChatGPT…). Aucune règle métier ici : chaque
// outil valide son entrée, appelle un service (src/lib/services) avec le contexte du jeton, et met le résultat en
// forme. Un serveur neuf par requête (sans état), lié à l'utilisatrice qui appelle.

const INSTRUCTIONS =
  'Filonea est le CRM de prospection de l’utilisatrice (freelance) : ses entreprises, ses contacts, ses échanges et ' +
  'ses relances. Tout ce que tu lis ou écris ici est dans SON compte, avec ses droits.'

const accountSchema = z.object({
  userId: z.string().describe('Identifiant du compte Filonea'),
  firstName: z.string().nullable().describe('Prénom'),
  businessName: z.string().nullable().describe('Nom de l’activité'),
})

export function buildFiloneaServer(ctx: ServiceContext): McpServer {
  const server = new McpServer({ name: 'filonea', version: '0.1.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'whoami',
    {
      title: 'Compte Filonea connecté',
      description: 'Donne le compte Filonea auquel l’assistant est connecté : identifiant, prénom, nom de l’activité.',
      outputSchema: accountSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const account = await readAccount(ctx)
      if (!account.ok) return { content: [{ type: 'text', text: account.error.message }], isError: true }
      const { firstName, businessName } = account.data
      const name = [firstName, businessName].filter(Boolean).join(' · ') || 'compte sans nom'
      return {
        content: [{ type: 'text', text: `Connecté au compte Filonea de ${name}.` }],
        structuredContent: account.data,
      }
    }
  )

  return server
}
