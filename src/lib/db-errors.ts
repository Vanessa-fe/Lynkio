// Codes d'erreur renvoyés par la base (SQLSTATE), au même endroit pour tout le code serveur.
// Sans import : ce fichier est testé par `npm run check` (src/lib/__checks__/db-errors.check.ts).

type DbError = { code?: string | null } | null | undefined

/** Contrainte d'unicité violée (même site, même SIREN, même e-mail…) */
export const UNIQUE_VIOLATION = '23505'

/** Référence impossible : par exemple une personne qui n'appartient pas à l'entreprise indiquée */
export const FOREIGN_KEY_VIOLATION = '23503'

/** Opposition RGPD : échange sortant refusé par le trigger refuse_exchange_after_opt_out (migration 00098) */
export const OPTED_OUT = 'FLOPT'
export const OPTED_OUT_MESSAGE = 'Cette personne ne souhaite plus être contactée'

export function isOptedOut(error: DbError): boolean {
  return error?.code === OPTED_OUT
}

/** Message à afficher quand l'enregistrement d'un échange échoue */
export function exchangeErrorMessage(error: DbError, fallback: string): string {
  return isOptedOut(error) ? OPTED_OUT_MESSAGE : fallback
}

/**
 * Enregistre des échanges par lots. Un échange refusé pour opposition ne fait pas échouer tout le lot :
 * le lot est repris ligne par ligne, et les échanges refusés sont comptés. Toute autre erreur arrête l'envoi
 * (comme avant), et les lignes suivantes ne sont pas enregistrées.
 */
export async function insertSkippingOptedOut<T>(
  rows: T[],
  batchSize: number,
  insert: (batch: T[]) => PromiseLike<{ error: DbError }>
): Promise<{ inserted: number; optedOut: number; error: DbError }> {
  let inserted = 0
  let optedOut = 0
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize)
    const { error } = await insert(batch)
    if (!error) {
      inserted += batch.length
      continue
    }
    if (!isOptedOut(error)) return { inserted, optedOut, error }
    for (const row of batch) {
      const single = await insert([row])
      if (!single.error) inserted++
      else if (isOptedOut(single.error)) optedOut++
      else return { inserted, optedOut, error: single.error }
    }
  }
  return { inserted, optedOut, error: null }
}
