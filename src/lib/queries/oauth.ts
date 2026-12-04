import 'server-only'
import { z } from 'zod'
import { getAuthUser } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { isFollowableRedirect, redirectHostOf } from '@/lib/mcp/consent-copy'

// Serveur OAuth de Supabase, côté personne connectée (étape O2) : lire une demande d'accès d'un assistant, lister
// les assistants autorisés. Tout passe par la session de la personne (cookie), jamais par la clé service_role.

// Identifiant de demande du serveur OAuth de Supabase : 32 caractères alphanumériques (vu le 4/12, Auth 2.199), pas un
// UUID. Format large mais sans aucun caractère qui changerait l'adresse de l'API où il est placé.
export const authorizationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/)

export type AuthorizationRequest =
  // La personne doit décider : la page affiche la demande
  | { kind: 'consent'; authorizationId: string; clientName: string; redirectHost: string | null; email: string }
  // Accord déjà donné à cet assistant : Supabase rend directement l'adresse de retour (avec un code)
  | { kind: 'redirect'; url: string }
  // Demande absente, illisible, expirée ou déjà utilisée
  | { kind: 'invalid' }

/** Demande d'accès `authorization_id`, lue avec la session de la personne connectée (ce qui la lie à son compte) */
export async function readAuthorization(rawId: unknown): Promise<AuthorizationRequest> {
  const parsed = authorizationIdSchema.safeParse(rawId)
  if (!parsed.success) return { kind: 'invalid' }
  // Session normale seulement (un jeton OAuth placé dans le cookie compte comme « pas connectée », étape O1)
  const user = await getAuthUser()
  if (!user) return { kind: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(parsed.data)
  if (error || !data) return { kind: 'invalid' }
  if ('redirect_url' in data) {
    return isFollowableRedirect(data.redirect_url) ? { kind: 'redirect', url: data.redirect_url } : { kind: 'invalid' }
  }
  return {
    kind: 'consent',
    authorizationId: data.authorization_id,
    clientName: data.client.name?.trim() || 'Un assistant',
    redirectHost: redirectHostOf(data.redirect_uri),
    email: data.user.email,
  }
}

export type ConnectedAssistant = { clientId: string; name: string; host: string | null; grantedAt: string }

/**
 * Assistants autorisés par la personne connectée. `unavailable` : la liste n'a pas pu être lue (serveur OAuth
 * coupé, en production avant l'étape O4, ou Supabase injoignable) ; la page affiche alors une liste vide.
 */
export async function getConnectedAssistants(): Promise<{ assistants: ConnectedAssistant[]; unavailable: boolean }> {
  const user = await getAuthUser()
  if (!user) return { assistants: [], unavailable: true }
  const supabase = await createClient()
  const { data, error } = await supabase.auth.oauth.listGrants()
  if (error || !Array.isArray(data)) {
    // Journal du serveur seulement : avant O4, chaque visite de la page passerait par ici
    console.error('listGrants error:', error?.message ?? 'unreadable response')
    return { assistants: [], unavailable: true }
  }
  const assistants = data
    .map((grant) => ({
      clientId: grant.client.id,
      name: grant.client.name?.trim() || 'Assistant sans nom',
      host: grant.client.uri ? redirectHostOf(grant.client.uri) : null,
      grantedAt: grant.granted_at,
    }))
    .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt))
  return { assistants, unavailable: false }
}
