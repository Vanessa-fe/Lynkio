// Lien de l'annonce d'une fiche (companies.source_url, migration 00103). Sans import à l'exécution : testé par
// `npm run check` (src/lib/__checks__/source-url.check.ts). La base refuse de toute façon ce qui ne commence pas
// par http(s) ou dépasse 2 000 caractères.

export const MAX_SOURCE_URL_LENGTH = 2000

const INVALID = 'Le lien n’est pas valide : collez l’adresse complète de l’annonce (https://…)'

/**
 * Lien saisi ou reçu d'un assistant → lien enregistré.
 * - Vide : null.
 * - Sans protocole (« exemple.fr/offre ») : https:// devant, comme pour le site web.
 * - Autre protocole (javascript:, mailto:, ftp:…) : refusé, jamais affiché comme lien cliquable.
 */
export function normalizeSourceUrl(value: string | null | undefined): { value: string | null } | { error: string } {
  const raw = value?.trim() ?? ''
  if (!raw) return { value: null }

  // « nom: » suivi d'autre chose qu'un port (« exemple.fr:8080 ») : un protocole
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(raw)?.[1]?.toLowerCase()
  if (scheme && scheme !== 'http' && scheme !== 'https') return { error: INVALID }
  const url = scheme ? raw : `https://${raw}`

  if (/\s/.test(url)) return { error: INVALID }
  if (url.length > MAX_SOURCE_URL_LENGTH) return { error: 'Le lien de l’annonce est trop long' }
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost') return { error: INVALID }
  } catch {
    return { error: INVALID }
  }
  return { value: url }
}
