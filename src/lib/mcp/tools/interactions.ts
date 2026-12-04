import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { companyInteractionTypes } from '@/lib/validations/company'
import { logDatedInteraction } from '@/lib/services/interactions'
import { readProspectSummary } from '@/lib/services/prospect-reads'
import { INTERACTION_DIRECTIONS } from '@/lib/services/prospect-read-rows'
import type { ServiceContext } from '@/lib/services/types'
import {
  MCP_TEXT_LIMITS,
  WRITE_FAILED,
  dayInput,
  guarded,
  prospectSummarySchema,
  toProspectSummary,
  toolError,
  toolResult,
  writes,
} from '../format'

// Outil log_interaction : noter un échange (étape 9A du plan MCP). La date, le sens d'un message et les doublons
// sont décidés par le service (logDatedInteraction) ; la base fait le reste (démarche, étape, opposition RGPD).

const input = z.object({
  prospect_id: z
    .string({ error: 'Identifiant de fiche requis' })
    .uuid('Identifiant de fiche invalide')
    .describe('Fiche de l’échange, donnée par search_prospects'),
  type: z
    .enum(companyInteractionTypes, { error: 'Type inconnu : email, linkedin_message, whatsapp, call, meeting ou note' })
    .describe('email, linkedin_message, whatsapp, call (appel), meeting (rendez-vous) ou note'),
  direction: z
    .enum(INTERACTION_DIRECTIONS, { error: 'Sens inconnu : outgoing ou incoming' })
    .optional()
    .describe('outgoing (envoyé) ou incoming (reçu) ; obligatoire pour un e-mail, un message LinkedIn ou WhatsApp ; ignoré pour une note'),
  contact_id: z
    .string()
    .uuid('Identifiant de personne invalide')
    .optional()
    .describe('Personne de la fiche concernée, donnée par get_prospect'),
  subject: z
    .string()
    .max(MCP_TEXT_LIMITS.subject, `Objet trop long (${MCP_TEXT_LIMITS.subject} caractères au plus)`)
    .optional()
    .describe('Objet ou résumé en quelques mots'),
  content: z
    .string()
    .max(MCP_TEXT_LIMITS.content, `Contenu trop long (${MCP_TEXT_LIMITS.content} caractères au plus)`)
    .optional()
    .describe('Contenu ou compte rendu ; obligatoire pour une note'),
  date: dayInput('Jour de l’échange, d’il y a un an à aujourd’hui ; absent : aujourd’hui').optional(),
})

const output = z.object({
  alreadyExisted: z
    .boolean()
    .describe('Vrai si le même échange (même fiche, type, sens et contenu) a été noté il y a moins de 10 minutes : rien n’a été écrit'),
  exchange: z.object({
    id: z.string(),
    type: z.enum(companyInteractionTypes),
    direction: z.enum(INTERACTION_DIRECTIONS).nullable(),
    occurredOn: z.string().nullable().describe('Jour de l’échange, dans le fuseau du compte (AAAA-MM-JJ) ; null s’il existait déjà'),
    occurredAt: z.string().describe('Instant de l’échange (ISO 8601, en UTC)'),
  }),
  prospect: prospectSummarySchema.describe('La fiche après l’échange : un envoi ou une réponse la met en démarche et fait avancer son étape'),
})

export function registerInteractionTools(server: McpServer, ctx: ServiceContext): void {
  server.registerTool(
    'log_interaction',
    {
      title: 'Noter un échange',
      description:
        'Note un échange qui a eu lieu (e-mail, message, appel, rendez-vous, note) sur une fiche de Filonea. Un envoi ' +
        'ou une réponse met la fiche en démarche et peut faire avancer son étape (la réponse donne la fiche après ' +
        'l’échange). Un message envoyé à une personne qui ne souhaite plus être contactée est refusé.',
      inputSchema: input,
      outputSchema: output,
      annotations: writes(false),
    },
    async (args) =>
      guarded(
        'log_interaction',
        async () => {
          const logged = await logDatedInteraction(ctx, {
            companyId: args.prospect_id,
            contactId: args.contact_id ?? null,
            type: args.type,
            direction: args.direction ?? null,
            subject: args.subject ?? null,
            content: args.content ?? null,
            day: args.date ?? null,
          })
          if (!logged.ok) return toolError(logged.error.message, logged.error.code)
          const prospect = await readProspectSummary(ctx, args.prospect_id)
          if (!prospect.ok) return toolError('Échange enregistré, mais impossible de relire la fiche : vérifie avec get_prospect', 'reread_failed')
          return toolResult({
            alreadyExisted: logged.data.alreadyExisted,
            exchange: {
              id: logged.data.interactionId,
              type: args.type,
              direction: logged.data.direction,
              occurredOn: logged.data.occurredOn,
              occurredAt: logged.data.occurredAt,
            },
            prospect: toProspectSummary(prospect.data),
          } satisfies z.infer<typeof output>)
        },
        WRITE_FAILED
      )
  )
}
