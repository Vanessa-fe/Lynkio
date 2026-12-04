// Étape O1 : un jeton OAuth (claim client_id, émis à un assistant : Claude, ChatGPT…) ne sert qu'au serveur MCP
// (/api/mcp, qui lit son jeton lui-même). Placé dans un cookie de session fabriqué à la main, il serait accepté par
// getClaims() : l'app le traite comme « pas connecté ». Sans import : testé par `npm run check` (oauth-guard.check.ts).

/** Vrai si des claims déjà vérifiés viennent d'un jeton OAuth */
export function isOAuthClaims(claims: Readonly<Record<string, unknown>> | null | undefined): boolean {
  const clientId = claims?.client_id
  return typeof clientId === 'string' && clientId.length > 0
}
