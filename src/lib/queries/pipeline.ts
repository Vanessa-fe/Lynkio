import { createClient } from '@/lib/supabase/server'
import { getAuthUser } from '@/lib/supabase/auth'
import type { Company, CompanyContact } from '@/types'
import { getOpenReminders } from '@/lib/queries/reminders'
import type { OpenReminder } from '../../../supabase/functions/_shared/open-reminders'

export type PipelineCard = Pick<Company, 'id' | 'name' | 'kind' | 'city' | 'score' | 'stage_id'> & {
  // Personnes rattachées à la fiche (pour une personne seule : elle-même)
  contacts: Pick<CompanyContact, 'id' | 'first_name' | 'last_name'>[]
  // Prochaine relance non faite, la plus proche (classée par la base : jours restants, en retard)
  nextReminder: Pick<OpenReminder, 'title' | 'dueAt' | 'dueOn' | 'daysUntil' | 'isOverdue'> | null
}

/**
 * Toutes les fiches du pipeline commercial : entreprises et personnes seules,
 * avec leurs personnes et leur prochaine relance
 */
export async function getPipelineCards(limit = 1000): Promise<PipelineCard[]> {
  const user = await getAuthUser()
  if (!user) return []

  const supabase = await createClient()
  const [companiesResult, reminders] = await Promise.all([
    supabase
      .from('companies')
      .select('id, name, kind, city, score, stage_id, contacts:company_contacts(id, first_name, last_name)')
      .eq('user_id', user.id)
      // Pipeline actif : les entreprises en démarche ; les découvertes restent dans la liste (lot 1.8b)
      .not('engaged_at', 'is', null)
      .order('score', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(limit),
    getOpenReminders({ withCompanyOnly: true }),
  ])

  if (companiesResult.error || !companiesResult.data) {
    if (companiesResult.error) console.error('Pipeline query error:', companiesResult.error)
    return []
  }
  // Les relances arrivent triées par date : la première vue pour une fiche est la plus proche
  const nextByCompany = new Map<string, NonNullable<PipelineCard['nextReminder']>>()
  for (const { companyId, title, dueAt, dueOn, daysUntil, isOverdue } of reminders) {
    if (companyId && !nextByCompany.has(companyId)) nextByCompany.set(companyId, { title, dueAt, dueOn, daysUntil, isOverdue })
  }

  return companiesResult.data.map(({ contacts, ...company }) => ({
    ...company,
    contacts: contacts ?? [],
    nextReminder: nextByCompany.get(company.id) ?? null,
  }))
}
