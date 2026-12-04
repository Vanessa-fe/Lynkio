// Étape O1 : un jeton OAuth (émis par le serveur OAuth de Supabase à un assistant : Claude, ChatGPT…) ne sert qu'au
// serveur MCP de Filonea. Les fonctions Edge de l'app le refusent, même s'il est valide : `getUser` l'accepte
// (Supabase laisse GET /user ouvert aux jetons OAuth), il faut donc regarder son contenu.
// Sans import : testé par `npm run check` (src/lib/__checks__/oauth-guard.check.ts).

/** Message et code d'une réponse 403 à un jeton OAuth */
export const OAUTH_NOT_ALLOWED = {
  error: 'Cette action se fait depuis Filonea, pas depuis un assistant connecté.',
  code: 'oauth_not_allowed',
} as const

/**
 * Vrai si le jeton porte un `client_id` (jeton OAuth). À appeler APRÈS `getUser(token)` : la signature est alors
 * vérifiée par Supabase, on ne fait que lire le contenu. Un jeton illisible rend `false` : `getUser` l'a déjà refusé.
 */
export function isOAuthToken(token: string | null | undefined): boolean {
  const payload = (token ?? '').replace(/^Bearer\s+/i, '').split('.')[1]
  if (!payload) return false
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=')
    const claims: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))))
    const clientId = (claims as { client_id?: unknown } | null)?.client_id
    return typeof clientId === 'string' && clientId.length > 0
  } catch {
    return false
  }
}
