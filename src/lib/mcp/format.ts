import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { SITE_URL } from '@/lib/site'
import { reminderPriorities } from '@/lib/validations/reminder'
import { STAGE_KINDS } from '@/lib/services/prospect-read-rows'
import type { ProspectSummary } from '@/lib/services/prospect-reads'
import { dueDayPhrase, type OpenReminder } from '../../../supabase/functions/_shared/open-reminders'
import { ERROR_META_KEY } from './calls'

// Mise en forme des réponses des outils MCP : la même pour tous les outils.
// - Les données typées (structuredContent, vérifiées par le SDK avec le schéma de sortie de l'outil) et leur copie
//   en JSON dans le texte : certains assistants ne lisent que le texte (recommandation du protocole).
// - Une erreur : un message en français, jamais le détail technique (qui reste dans les journaux).

/** Outils qui ne font que lire, et seulement dans Filonea */
export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: false }

/**
 * Outils qui écrivent dans Filonea : ils ajoutent, n'écrasent ni ne suppriment rien. idempotentHint : un second
 * appel identique ne crée rien de plus (doublon reconnu et renvoyé).
 */
export function writes(idempotent: boolean): ToolAnnotations {
  return { readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false }
}

export const READ_FAILED = 'Lecture impossible pour le moment'
export const WRITE_FAILED = 'Enregistrement impossible pour le moment'

/** Longueur maximale des textes reçus d'un assistant (décision du 4/12) */
export const MCP_TEXT_LIMITS = { title: 200, subject: 300, content: 5000 } as const

/** Jour reçu d'un assistant : la date seule, dans le fuseau du compte */
export const dayInput = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')
    .describe(`${what} (AAAA-MM-JJ, dans le fuseau du compte ; whoami donne la date du jour)`)

export function toolResult<T extends Record<string, unknown>>(data: T): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

/**
 * Erreur d'un outil : le message pour l'assistant, et le code pour le journal des appels (champ technique _meta,
 * lu par la route /api/mcp) : celui du service (invalid, not_found, duplicate, opted_out, failed) ou un code propre
 * au serveur MCP (unexpected, reread_failed)
 */
export function toolError(message: string, code: string = 'failed'): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true, _meta: { [ERROR_META_KEY]: code } }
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
    return toolError(message, 'unexpected')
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

/** Fiche après une écriture : son étape a pu avancer, elle a pu entrer en démarche (triggers de la base) */
export const prospectSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  stage: stageSchema,
  engagedAt: z.string().nullable().describe('En démarche depuis (instant ISO 8601, en UTC) ; null : pas encore en démarche'),
  lastInteractionAt: z.string().nullable().describe('Dernier échange (instant ISO 8601, en UTC)'),
  url: urlSchema,
})

export function toProspectSummary(summary: ProspectSummary): z.infer<typeof prospectSummarySchema> {
  return { ...summary, url: prospectUrl(summary.id) }
}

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
