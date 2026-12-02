import type { ReadContext } from './types'

/**
 * Étape où arrive une nouvelle fiche quand aucune n'est choisie (« À qualifier » à la création du compte,
 * modifiable dans Paramètres > Pipeline). null si le compte n'en a pas.
 */
export async function defaultStageId({ supabase, userId }: ReadContext): Promise<string | null> {
  const { data } = await supabase
    .from('pipeline_stages')
    .select('id')
    .eq('user_id', userId)
    .eq('is_default', true)
    .maybeSingle()
  return data?.id ?? null
}
