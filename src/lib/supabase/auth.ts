import 'server-only'
import { cache } from 'react'
import { createClient } from './server'
import { isOAuthClaims } from './oauth-claims'

export type AuthUser = { id: string; email: string | null }

/**
 * Utilisateur connecté, ou null.
 *
 * getClaims() vérifie le jeton de session avec la clé publique du projet (ES256),
 * sans appel réseau : getUser() interrogeait Supabase (Londres) à chaque requête,
 * plusieurs fois par page. cache() partage le résultat entre toutes les requêtes
 * d'un même affichage de page.
 */
export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()
  const id = data?.claims?.sub
  if (error || typeof id !== 'string') return null
  // Jeton OAuth d'un assistant placé dans un cookie : il ne sert qu'au serveur MCP (étape O1)
  if (isOAuthClaims(data?.claims)) return null
  const email = data?.claims?.email
  return { id, email: typeof email === 'string' && email ? email : null }
})
