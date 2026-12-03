import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { SITE_URL } from '@/lib/site'
import { reminderPriorities } from '@/lib/validations/reminder'
import { STAGE_KINDS } from '@/lib/services/prospect-read-rows'
import { dueDayPhrase, type OpenReminder } from '../../../supabase/functions/_shared/open-reminders'

// Mise en forme des réponses des outils MCP : la même pour tous les outils.
// - Les données typées (structuredContent, vérifiées par le SDK avec le schéma de sortie de l'outil) et leur copie
//   en JSON dans le texte : certains assistants ne lisent que le texte (recommandation du protocole).
// - Une erreur : un message en français, jamais le détail technique (qui reste dans les journaux).

/** Outils qui ne font que lire, et seulement dans Filonea */
export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: false }

export const READ_FAILED = 'Lecture impossible pour le moment'

export function toolResult<T extends Record<string, unknown>>(data: T): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

export function toolError(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

/**
 * Exécute un outil ; une erreur inattendue donne un message sans détail (le SDK, lui, renverrait le message
 * technique de l'erreur). Le journal nomme l'outil, jamais ses arguments.
 */
export async function guarded(
  tool: string,
  run: () => Promise<CallToolResult>,
  message: string = READ_FAILED
): Promise<CallToolResult> {
  try {
    return await run()
  } catch (error) {
    console.error(`MCP tool ${tool} failed:`, error instanceof Error ? error.message : 'unknown error')
    return toolError(message)
  }
}

/** Lien vers une fiche dans Filonea */
export function prospectUrl(companyId: string): string {
  return `${SITE_URL}/companies/${companyId}`
}

export const urlSchema = z.string().describe('Lien vers la fiche dans Filonea')

export const stageSchema = z
  .object({ name: z.string(), kind: z.enum(STAGE_KINDS) })
  .nullable()
  .describe('Étape de la démarche : son nom, et sa nature : open (en cours), won (signée), lost (non concrétisée), excluded (hors cible)')

export const followUpSchema = z.object({
  id: z.string(),
  title: z.string(),
  dueOn: z.string().describe('Jour de la relance, dans le fuseau du compte (AAAA-MM-JJ)'),
  dueDay: z.string().describe('Le même jour en mots : « aujourd’hui », « demain », « hier », « le lundi 8 décembre »'),
  daysUntil: z.number().int().describe('Jours restants : 0 aujourd’hui, -1 hier, 1 demain'),
  isOverdue: z.boolean().describe('En retard : prévue un jour précédent'),
  priority: z.enum(reminderPriorities),
  prospect: z
    .object({ id: z.string(), name: z.string().nullable(), url: urlSchema })
    .nullable()
    .describe('Fiche de la relance ; null pour une relance sans fiche'),
})

export function toFollowUp(reminder: OpenReminder): z.infer<typeof followUpSchema> {
  return {
    id: reminder.id,
    title: reminder.title,
    dueOn: reminder.dueOn,
    dueDay: dueDayPhrase(reminder),
    daysUntil: reminder.daysUntil,
    isOverdue: reminder.isOverdue,
    priority: reminder.priority,
    prospect: reminder.companyId
      ? { id: reminder.companyId, name: reminder.companyName, url: prospectUrl(reminder.companyId) }
      : null,
  }
}
