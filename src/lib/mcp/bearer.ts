// Serveur MCP : lecture du jeton et contrôle de son contenu, en fonctions pures. La vérification de la signature
// est faite par Supabase (src/lib/supabase/token.ts) ; ici, on décide si un jeton déjà vérifié peut servir.
// Sans import à l'exécution : testé par `npm run check` (src/lib/__checks__/mcp-bearer.check.ts).

/** Seul motif d'un refus, quelle qu'en soit la raison : rien qui aide à deviner ce qui manque */
export const INVALID_TOKEN = 'invalid_token'

/**
 * En-tête d'une réponse 401 : le motif seul, sans description, et l'adresse des métadonnées OAuth du serveur
 * (étape O3, RFC 9728) pour que l'assistant sache où demander un jeton.
 */
export function wwwAuthenticate(resourceMetadataUrl: string): string {
  return `Bearer realm="filonea", error="${INVALID_TOKEN}", resource_metadata="${resourceMetadataUrl}"`
}

/** Le jeton d'un en-tête « Authorization: Bearer … », ou null (absent, vide, autre schéma) */
export function bearerToken(header: string | null | undefined): string | null {
  const match = /^Bearer[ \t]+([^\s]+)[ \t]*$/i.exec(header ?? '')
  return match?.[1] ?? null
}

/** Contenu d'un jeton Supabase dont la signature a été vérifiée */
export type TokenClaims = {
  sub?: unknown
  role?: unknown
  exp?: unknown
  aud?: unknown
  // Jeton émis par le serveur OAuth de Supabase pour une application (étape O1)
  client_id?: unknown
}

export type AcceptedToken = { userId: string; expiresAt: number; clientId: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Le jeton peut-il servir ? Seulement celui d'une utilisatrice connectée : rôle « authenticated », identifiant,
 * date d'expiration à venir. La clé publique (rôle « anon ») et la clé « service_role » sont refusées.
 */
export function acceptClaims(claims: TokenClaims | null | undefined, nowSeconds: number): AcceptedToken | null {
  if (!claims || claims.role !== 'authenticated') return null
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) return null
  if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) return null
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!audiences.includes('authenticated')) return null
  return {
    userId: claims.sub,
    expiresAt: claims.exp,
    clientId: typeof claims.client_id === 'string' && claims.client_id ? claims.client_id : null,
  }
}
