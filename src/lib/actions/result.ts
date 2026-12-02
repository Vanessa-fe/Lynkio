// Résultat d'une server action, tel que les écrans le lisent. Un seul type pour toutes les actions CRM,
// et la traduction d'un résultat de service (src/lib/services/types.ts) vers ce format.
//
// Pas de 'use server' : ce fichier n'exporte pas d'action. Sans import à l'exécution : testé par `npm run check`.

import type { Result, ServiceError, ServiceErrorCode } from '../services/types'

/** Champ de formulaire sous lequel afficher l'erreur */
export type FormField = 'phone'

export type ActionResult<T = void> = {
  success: boolean
  error?: string
  data?: T
  field?: FormField
}

// Une erreur de service qui concerne un champ précis s'affiche sous ce champ
const FIELD_BY_CODE: Partial<Record<ServiceErrorCode, FormField>> = {
  invalid_phone: 'phone',
}

export function actionError(error: ServiceError): ActionResult<never> {
  const field = FIELD_BY_CODE[error.code]
  return field ? { success: false, error: error.message, field } : { success: false, error: error.message }
}

export function toActionResult<T>(result: Result<T>): ActionResult<T> {
  return result.ok ? { success: true, data: result.data } : actionError(result.error)
}
