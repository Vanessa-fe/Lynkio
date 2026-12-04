import { formatDueOn } from '../../../supabase/functions/_shared/open-reminders'
import { DAY_PATTERN } from './write-rules'
import { fail, ok, type ReadContext, type Result } from './types'

// Horloge du compte, lue dans la base (fonction account_clock, 00107) : le fuseau, « aujourd'hui » et l'instant
// d'un jour à une heure donnée, dans ce fuseau. Le code ne recalcule jamais ces valeurs (même règle que la vue
// des relances).

export type AccountClock = {
  timezone: string
  // Aujourd'hui dans le fuseau du compte (AAAA-MM-JJ)
  today: string
  // Le même jour en mots (« vendredi 4 décembre »), pour les messages
  todayLabel: string
  // Instant du jour demandé à l'heure demandée (ISO) ; null sans jour
  at: string | null
}

/** Heure d'une relance programmée par jour, et d'un échange noté pour un jour passé (comme Sophie) */
export const FOLLOW_UP_TIME = '09:00'
export const PAST_EXCHANGE_TIME = '12:00'

export async function readAccountClock(
  { supabase }: ReadContext,
  day: string | null = null,
  time: string = FOLLOW_UP_TIME
): Promise<Result<AccountClock>> {
  const { data, error } = await supabase.rpc('account_clock', { p_day: day, p_time: time }).single()
  if (error || !data || !DAY_PATTERN.test(data.today)) {
    console.error('Account clock error:', error)
    return fail('failed', 'Impossible de lire la date du jour')
  }
  return ok({ timezone: data.timezone, today: data.today, todayLabel: formatDueOn(data.today), at: data.at ?? null })
}
