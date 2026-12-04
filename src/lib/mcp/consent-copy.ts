// Ce que la page de consentement (/oauth/consent, étape O2) annonce à la personne avant qu'elle autorise un
// assistant. Une ligne par outil du serveur MCP : un test (`npm run check`, consent-copy.check.ts) échoue si un
// outil est ajouté sans sa ligne, pour que la page ne promette jamais moins que ce que l'assistant peut faire.
// Sans import à l'exécution.

/** Ce que l'assistant pourra faire, par outil MCP (même ordre que la page) */
export const CONSENT_TOOL_LINES = {
  search_prospects: 'Chercher dans vos fiches (entreprises et personnes)',
  get_prospect: 'Lire une fiche : contacts, échanges, relances et notes',
  list_follow_ups_due: 'Voir vos relances à faire',
  create_prospect: 'Créer une fiche, avec la mission repérée',
  schedule_follow_up: 'Programmer une relance',
  log_interaction: 'Noter un échange (appel, e-mail, rendez-vous…)',
  whoami: 'Voir votre prénom, le nom de votre activité et la date du jour',
} as const satisfies Record<string, string>

/** Ce que l'assistant ne pourra pas faire (RLS et gardes de l'étape O1) */
export const CONSENT_CANNOT_LINES = [
  'Supprimer quoi que ce soit',
  'Envoyer un message ou un e-mail à votre place',
  'Voir votre abonnement, vos clés ou vos conversations avec Sophie',
  'Changer votre mot de passe, votre e-mail ou vos réglages',
] as const

/**
 * Hôte de l'adresse de retour d'un assistant (« claude.ai »), seule donnée fiable de la demande : le nom, lui, est
 * choisi par l'assistant. null si l'adresse est illisible.
 */
export function redirectHostOf(redirectUri: string): string | null {
  try {
    const url = new URL(redirectUri)
    return url.host || url.protocol.replace(/:$/, '') || null
  } catch {
    return null
  }
}

// Adresses de retour jamais suivies, même si Supabase les rendait : elles exécuteraient du code dans la page
const UNSAFE_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'])

/** L'adresse rendue par Supabase après la décision peut-elle être suivie ? */
export function isFollowableRedirect(url: string): boolean {
  try {
    return !UNSAFE_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}
