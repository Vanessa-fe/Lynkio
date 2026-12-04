// Contrat commun des services métier (src/lib/services/).
//
// Un service contient une règle métier et rien d'autre : il reçoit un client Supabase déjà lié à
// l'utilisatrice (la RLS s'applique) au lieu d'aller le chercher dans les cookies. Il peut donc être
// appelé par trois portes d'entrée : les écrans (server actions), Sophie (après confirmation) et le
// serveur MCP. Ce qui est propre à une porte reste chez elle : rafraîchir les pages (revalidatePath),
// les statistiques (PostHog) et l'affichage d'une erreur sous un champ de formulaire restent dans les
// server actions (voir src/lib/actions/result.ts).
//
// Sans import à l'exécution (types seulement) : testé par `npm run check`.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import type { Database } from '@/types/database'

/** Porte d'entrée qui écrit : l'application (écrans, actions de Sophie confirmées) ou un assistant via MCP */
export type Channel = 'app' | 'mcp'

export type ServiceContext = {
  supabase: SupabaseClient<Database>
  userId: string
  // Traçabilité : une fiche, un échange ou une relance créés par un assistant sont marqués « mcp » (étape 5)
  via: Channel
}

/**
 * Provenance d'une fiche ou d'une personne ajoutée à la demande de l'utilisatrice : dans l'app (« manual ») ou
 * par son assistant IA (« mcp », badge « via un assistant IA »). Seul endroit de cette règle ; les échanges et
 * les relances, eux, gardent la porte d'entrée telle quelle (created_via).
 */
export function manualOrigin(via: Channel): 'manual' | 'mcp' {
  return via === 'mcp' ? 'mcp' : 'manual'
}

/**
 * Fiche demandée par son identifiant (serveur MCP) : même message pour une fiche inconnue et pour celle d'un
 * autre compte (la RLS ne montre ni l'une ni l'autre)
 */
export const PROSPECT_NOT_FOUND = 'Fiche introuvable'

/** Ce dont a besoin une lecture : le client et l'utilisatrice, pas la porte d'entrée */
export type ReadContext = Pick<ServiceContext, 'supabase' | 'userId'>

export type ServiceErrorCode =
  | 'invalid' // données refusées (validation)
  | 'invalid_phone' // numéro de téléphone illisible pour le pays de la fiche
  | 'not_found' // introuvable, ou appartient à un autre compte (la RLS ne le montre pas)
  | 'duplicate' // déjà dans Filonea
  | 'opted_out' // la personne ne souhaite plus être contactée
  | 'failed' // erreur inattendue de la base

/** Comment une personne déjà suivie a été reconnue : son e-mail, son profil LinkedIn, son nom dans la fiche (MCP) */
export type PersonMatchedBy = 'email' | 'linkedin' | 'same_name'

export type ServiceError = {
  code: ServiceErrorCode
  message: string
  // Doublon : la fiche où se trouve déjà l'entreprise ou la personne (« voir sa fiche »), et pour une personne,
  // ce qui l'a fait reconnaître
  existing?: { companyId: string; by?: PersonMatchedBy }
}

export type Result<T = void> = { ok: true; data: T } | { ok: false; error: ServiceError }

export function ok(): Result<void>
export function ok<T>(data: T): Result<T>
export function ok<T>(data?: T): Result<T | undefined> {
  return { ok: true, data }
}

export function fail(
  code: ServiceErrorCode,
  message: string,
  existing?: { companyId: string; by?: PersonMatchedBy }
): { ok: false; error: ServiceError } {
  return { ok: false, error: existing ? { code, message, existing } : { code, message } }
}

/**
 * Valide une entrée avec son schéma zod. Une erreur donne le message du premier problème (« Le titre est
 * requis »), jamais le détail technique de zod.
 */
export function validate<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(input)
  if (parsed.success) return ok(parsed.data)
  return fail('invalid', parsed.error.issues[0]?.message ?? 'Données invalides')
}
