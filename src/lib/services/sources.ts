// Sources d'une fiche (lead_sources : « LinkedIn », « Malt », « Bouche-à-oreille »…). Une source est retrouvée
// par son nom, jamais créée ici : les sources se gèrent dans Paramètres > Pipeline. Même règle pour le profil
// LinkedIn ajouté depuis l'extension et pour un assistant IA qui nomme la source (serveur MCP).
//
// Sans import à l'exécution : testé par `npm run check` (src/lib/__checks__/sources.check.ts).

import type { ReadContext } from './types'

export const LINKEDIN_SOURCE = 'LinkedIn'

/**
 * Nom comparé sans majuscules, accents ni espaces en trop : « linkedin » et « Réseau  pro » retrouvent
 * « LinkedIn » et « Reseau pro ». La ponctuation compte : « bouche a oreille » ne retrouve pas « Bouche-à-oreille ».
 */
export function sourceNameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

/** La source qui porte exactement ce nom (à la casse, aux accents et aux espaces près), ou null */
export function matchSourceName<T extends { name: string }>(sources: T[], name: string | null | undefined): T | null {
  const key = name ? sourceNameKey(name) : ''
  if (!key) return null
  return sources.find((source) => sourceNameKey(source.name) === key) ?? null
}

/** Identifiant de la source de l'utilisatrice qui porte ce nom, ou null (aucune source créée) */
export async function sourceIdByName({ supabase, userId }: ReadContext, name: string): Promise<string | null> {
  const { data, error } = await supabase.from('lead_sources').select('id, name').eq('user_id', userId)
  if (error) console.error('Lead sources error:', error)
  return matchSourceName(data ?? [], name)?.id ?? null
}
