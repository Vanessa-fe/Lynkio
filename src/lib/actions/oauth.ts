'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/lib/actions/result'
import { getAccess } from '@/lib/billing'
import { getBilling } from '@/lib/queries/billing'
import { isFollowableRedirect } from '@/lib/mcp/consent-copy'
import { authorizationIdSchema } from '@/lib/queries/oauth'
import { getAuthUser } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { captureServerError, captureServerEvent } from '@/lib/posthog-server'

// Décisions de la personne connectée sur l'accès d'un assistant (étape O2) : accord ou refus sur la page
// /oauth/consent, déconnexion dans Paramètres > Assistants connectés. Server actions : Next vérifie l'origine de
// la requête (une autre page ne peut pas décider à la place de la personne), et la session reste côté serveur.

const decisionSchema = z.object({
  authorizationId: authorizationIdSchema,
  decision: z.enum(['approve', 'deny']),
})

/**
 * Accord ou refus d'une demande d'accès, puis retour vers l'assistant (adresse rendue par Supabase : code ou
 * erreur `access_denied`). En cas d'échec, retour sur la page de consentement, qui dira « demande plus valable ».
 */
export async function decideAuthorization(formData: FormData): Promise<void> {
  const parsed = decisionSchema.safeParse({
    authorizationId: formData.get('authorization_id'),
    decision: formData.get('decision'),
  })
  if (!parsed.success) redirect('/oauth/consent')
  const { authorizationId, decision } = parsed.data

  const user = await getAuthUser()
  if (!user) redirect(`/login?redirect=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`)

  // Même règle que la page : sans accès (essai terminé), pas d'accord, même par un formulaire fabriqué
  if (decision === 'approve' && !getAccess(await getBilling()).allowed) {
    redirect(`/oauth/consent?authorization_id=${authorizationId}`)
  }

  const supabase = await createClient()
  const { data, error } =
    decision === 'approve'
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })

  if (error || !data?.redirect_url || !isFollowableRedirect(data.redirect_url)) {
    if (error) captureServerError(error, user.id, { action: 'decideAuthorization', decision })
    redirect(`/oauth/consent?authorization_id=${authorizationId}`)
  }
  captureServerEvent(user.id, decision === 'approve' ? 'assistant_authorized' : 'assistant_denied')
  redirect(data.redirect_url)
}

/** Déconnecte un assistant : Supabase supprime ses sessions et ses jetons de rafraîchissement */
export async function disconnectAssistant(clientId: string): Promise<ActionResult> {
  const parsed = z.string().uuid().safeParse(clientId)
  if (!parsed.success) return { success: false, error: 'Assistant introuvable' }
  const user = await getAuthUser()
  if (!user) return { success: false, error: 'Non authentifié' }

  const supabase = await createClient()
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId: parsed.data })
  if (error) {
    captureServerError(error, user.id, { action: 'disconnectAssistant' })
    return { success: false, error: 'La déconnexion n’a pas abouti, réessayez.' }
  }
  captureServerEvent(user.id, 'assistant_disconnected')
  revalidatePath('/settings/assistants')
  return { success: true }
}
