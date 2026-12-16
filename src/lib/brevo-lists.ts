// Liste Brevo « Inscrits Filonea » : tous les comptes confirmés (e-mails de l'essai) ; les e-mails
// marketing ne vont qu'aux contacts OPT_IN = oui (numéro de liste visible dans Contacts > Listes)
export const SIGNUP_LIST_ID = 3

/**
 * Listes où envoyer une fiche : toujours « Inscrits Filonea », plus celles calculées en base
 * (liste de la campagne du code d'essai, voir brevo_contact). Sans doublon ; une valeur inattendue
 * est ignorée plutôt que d'envoyer une liste invalide à Brevo (qui refuserait la fiche entière).
 */
export function brevoListIds(extra: unknown): number[] {
  const ids = Array.isArray(extra) ? extra.filter((id): id is number => Number.isInteger(id) && id > 0) : []
  return [...new Set([SIGNUP_LIST_ID, ...ids])]
}
