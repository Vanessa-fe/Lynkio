// Appels planifiés (pg_cron → prospection-run en mode « scheduled », sophie-email) : la tâche envoie le
// secret partagé dans l'en-tête x-cron-secret (fonction SQL call_scheduled_function, migration 00102). La base
// le compare au secret gardé dans Vault (is_valid_cron_secret) : il n'existe qu'à cet endroit, aucune copie
// dans les variables d'environnement des fonctions.
//
// Sans import à l'exécution : testé par `npm run check` (src/lib/__checks__/cron-auth.check.ts).

import type { SupabaseClient } from '@supabase/supabase-js'

export const CRON_SECRET_HEADER = 'x-cron-secret'

/**
 * L'appel vient-il de pg_cron ? Sans en-tête : non, sans interroger la base. Base injoignable ou erreur :
 * non (une tâche manquée repart à l'heure suivante ; mieux vaut ne rien faire que laisser passer).
 */
export async function isScheduledCall(admin: Pick<SupabaseClient, 'rpc'>, request: Request): Promise<boolean> {
  const secret = request.headers.get(CRON_SECRET_HEADER)?.trim()
  if (!secret) return false
  const { data, error } = await admin.rpc('is_valid_cron_secret', { p_secret: secret })
  if (error) {
    console.error('is_valid_cron_secret', error)
    return false
  }
  return data === true
}
