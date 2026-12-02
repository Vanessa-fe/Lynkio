import { DEFAULT_COUNTRY } from '@/lib/countries'
import { INVALID_PHONE_MESSAGE, toE164 } from '@/lib/phone'
import { fail, ok, type ReadContext, type Result } from './types'

/**
 * Téléphone d'une personne au format E.164, lu selon le pays de sa fiche : « 0470 12 34 56 » est belge
 * pour une entreprise belge, français pour une entreprise française. Sans fiche (elle va être créée),
 * le pays par défaut. Champ vide : null. Numéro illisible : erreur « invalid_phone ».
 */
export async function contactPhone(
  { supabase, userId }: ReadContext,
  companyId: string | null,
  raw: string | null | undefined
): Promise<Result<string | null>> {
  if (!raw) return ok(null)

  let country = DEFAULT_COUNTRY
  if (companyId) {
    const { data } = await supabase
      .from('companies')
      .select('country')
      .eq('id', companyId)
      .eq('user_id', userId)
      .maybeSingle()
    country = data?.country ?? DEFAULT_COUNTRY
  }

  const phone = toE164(raw, country)
  return phone ? ok(phone) : fail('invalid_phone', INVALID_PHONE_MESSAGE)
}
