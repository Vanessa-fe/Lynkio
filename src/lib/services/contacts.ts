import { DEFAULT_COUNTRY } from '@/lib/countries'
import { contactDisplayName, normalizeLinkedinProfileUrl } from '@/lib/validations/company'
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

/** Personne déjà suivie : son nom et la fiche où elle se trouve */
export type KnownContact = { id: string; name: string; companyId: string }

/** Personne déjà suivie avec ce profil LinkedIn (comparé au format standard), ou null */
export async function findContactByLinkedin(
  { supabase, userId }: ReadContext,
  linkedinUrl: string | null | undefined
): Promise<KnownContact | null> {
  const profile = normalizeLinkedinProfileUrl(linkedinUrl)
  if (!profile) return null
  const { data } = await supabase
    .from('company_contacts')
    .select('id, first_name, last_name, company_id')
    .eq('user_id', userId)
    .eq('linkedin_url', profile)
    .limit(1)
    .maybeSingle()
  return data ? { id: data.id, name: contactDisplayName(data), companyId: data.company_id } : null
}

/**
 * Personne déjà suivie avec cet e-mail (sans tenir compte des majuscules, comme l'index unique
 * uq_company_contacts_email), ou null
 */
export async function findContactByEmail(
  { supabase, userId }: ReadContext,
  email: string | null | undefined
): Promise<KnownContact | null> {
  if (!email) return null
  const { data } = await supabase
    .from('company_contacts')
    .select('id, first_name, last_name, email, company_id')
    .eq('user_id', userId)
    .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
    .limit(1)
    .maybeSingle()
  return data ? { id: data.id, name: contactDisplayName(data), companyId: data.company_id } : null
}
