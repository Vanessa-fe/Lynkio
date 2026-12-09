/**
 * Codes d'essai à usage unique (campagne testeuses, plan docs/plan-codes-essai.md, migrations 00113 à 00115).
 * La règle (usage unique, durée, date limite) vit en base ; ici, seulement la forme du code et les messages.
 */

/** Majuscules, sans espaces : même règle que normalize_trial_code en base */
export function normalizeTrialCode(input: string): string {
  return input.replace(/\s/g, '').toUpperCase()
}

/** FILO-XXXX-XXXX, alphabet de generate_trial_codes (ni 0/O, ni 1/I/L) */
export const TRIAL_CODE_PATTERN = /^FILO-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/

export function isTrialCodeFormat(input: string): boolean {
  return TRIAL_CODE_PATTERN.test(normalizeTrialCode(input))
}

/** Message unique pour code inconnu, déjà pris ou expiré : ne pas aider à deviner lequel */
export const INVALID_TRIAL_CODE_MESSAGE = 'Ce code d’essai n’est pas valable (inconnu, déjà utilisé ou expiré).'

export type RedeemReason = 'ok' | 'invalid' | 'already_used' | 'too_late' | 'subscribed' | 'exempt'

export const REDEEM_ERROR_MESSAGES: Record<Exclude<RedeemReason, 'ok'>, string> = {
  invalid: INVALID_TRIAL_CODE_MESSAGE,
  already_used: 'Vous avez déjà utilisé un code d’essai sur ce compte.',
  too_late: 'Ce code donne un essai compté depuis votre inscription, et cette période est déjà passée.',
  subscribed: 'Vous avez déjà un abonnement : le code d’essai n’est pas nécessaire.',
  exempt: 'Votre compte est déjà offert : le code d’essai n’est pas nécessaire.',
}
