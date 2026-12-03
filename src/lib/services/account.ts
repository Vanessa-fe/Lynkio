import { fail, ok, type ReadContext, type Result } from './types'

// Compte de l'utilisatrice, lu avec SES droits (RLS) : sert à l'outil MCP « whoami », qui vérifie toute la chaîne
// jeton → contexte → RLS → base.

export type Account = {
  userId: string
  firstName: string | null
  businessName: string | null
}

export async function readAccount({ supabase, userId }: ReadContext): Promise<Result<Account>> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('id, first_name, business_name')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    console.error('Read account error:', error)
    return fail('failed', 'Impossible de lire le compte')
  }
  // Profil invisible : la RLS ne l'a pas montré (jeton d'un autre compte, ou client mal lié au jeton)
  if (!data) return fail('not_found', 'Compte introuvable')
  return ok({ userId: data.id, firstName: data.first_name, businessName: data.business_name })
}
