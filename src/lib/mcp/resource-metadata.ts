// Serveur MCP, étape O3 : métadonnées OAuth du serveur (RFC 9728, « Protected Resource Metadata »).
// Un assistant qui appelle /api/mcp sans jeton reçoit un 401 dont l'en-tête WWW-Authenticate donne l'adresse de
// ce document ; le document lui dit quel serveur OAuth délivre les jetons (celui de Supabase).
// Fonctions pures, sans import à l'exécution : testées par `npm run check` (mcp-resource-metadata.check.ts).

/** Chemin du serveur MCP (route src/app/api/mcp) */
export const MCP_PATH = '/api/mcp'

/** Préfixe des métadonnées RFC 9728 ; le chemin de la ressource s'ajoute derrière (section 3.1 de la RFC) */
export const RESOURCE_METADATA_PREFIX = '/.well-known/oauth-protected-resource'

/**
 * Identifiant du serveur MCP (« resource ») : l'adresse exacte de /api/mcp. Toujours construit depuis l'adresse
 * publique du site (SITE_URL), jamais depuis l'hôte de la requête : un en-tête Host trafiqué ne change rien.
 */
export function mcpResourceUrl(siteOrigin: string): string {
  return `${siteOrigin}${MCP_PATH}`
}

/**
 * Adresse du document, avec le chemin de la ressource. Pas de document à la racine du site : la RFC veut que
 * « resource » corresponde à l'adresse d'où le document est lu, et la racine désignerait tout filonea.fr.
 */
export function resourceMetadataUrl(siteOrigin: string): string {
  return `${siteOrigin}${RESOURCE_METADATA_PREFIX}${MCP_PATH}`
}

/**
 * Émetteur du serveur OAuth de Supabase (https://<ref>.supabase.co/auth/v1), ou null si l'adresse du projet
 * manque ou est invalide. Les assistants trouvent sa fiche à /.well-known/oauth-authorization-server/auth/v1,
 * la première adresse que la spec MCP leur fait essayer.
 */
export function authorizationServerOf(supabaseUrl: string | null | undefined): string | null {
  const trimmed = supabaseUrl?.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return `${url.origin}/auth/v1`
  } catch {
    return null
  }
}

export type ProtectedResourceMetadata = {
  resource: string
  authorization_servers: string[]
  bearer_methods_supported: ['header']
  resource_name: string
}

/**
 * Document publié. Pas de `scopes_supported` : nos outils n'utilisent pas de portées (les droits viennent de la
 * RLS et du durcissement O1), et celles de Supabase (openid, email…) ne les décrivent pas. Sans ce champ, la spec
 * MCP dit au client de ne demander aucune portée.
 */
export function protectedResourceMetadata(siteOrigin: string, authorizationServer: string): ProtectedResourceMetadata {
  return {
    resource: mcpResourceUrl(siteOrigin),
    authorization_servers: [authorizationServer],
    // Le jeton n'est accepté que dans l'en-tête Authorization (ni dans l'adresse, ni dans le corps)
    bearer_methods_supported: ['header'],
    resource_name: 'Filonea',
  }
}
