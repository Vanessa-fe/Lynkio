import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser } from '@/lib/supabase/auth'
import type { ServiceContext } from '@/lib/services/types'
import type { ActionResult } from './result'

/**
 * Lance une action d'écran avec le contexte de service de l'utilisatrice connectée : client Supabase lié à
 * ses cookies (la RLS s'applique), porte d'entrée « app ». Hors connexion : `notConnected`. Une erreur
 * inattendue est journalisée et donne un message générique, jamais son détail technique.
 * (Pas de 'use server' : ce fichier n'exporte pas d'action.)
 */
export async function withAppContext<T>(
  run: (ctx: ServiceContext) => Promise<ActionResult<T>>,
  messages: { notConnected?: string; unexpected?: string } = {}
): Promise<ActionResult<T>> {
  try {
    const user = await getAuthUser()
    if (!user) return { success: false, error: messages.notConnected ?? 'Vous devez être connecté' }
    return await run({ supabase: await createClient(), userId: user.id, via: 'app' })
  } catch (error) {
    console.error('Action error:', error)
    return { success: false, error: messages.unexpected ?? 'Une erreur est survenue' }
  }
}
