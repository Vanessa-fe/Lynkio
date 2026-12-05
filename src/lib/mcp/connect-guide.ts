// Guide « Connecter Claude à Filonea » (étape O6) : textes de la page publique /connecter-claude et des encarts de
// l'app. Les libellés de Claude sont ceux de son interface en français (relevés par Vanessa le 5/12/2026) : à
// revoir si Claude les change. Ce que l'assistant pourra ou ne pourra pas faire n'est PAS ici : la page le lit dans
// consent-copy.ts, comme la page d'autorisation, pour que le guide ne promette jamais autre chose qu'elle.
// Guillemets avec espaces insécables (« et ») : un guillemet ne se retrouve jamais seul en début de ligne.
// Sans import à l'exécution : testé par `npm run check` (connect-guide.check.ts).

/** Chemin de la page publique du guide */
export const CONNECT_GUIDE_PATH = '/connecter-claude'

/** Exemples de demandes à faire à Claude une fois connecté (chacune passe par un outil MCP existant) */
export const CONNECT_EXAMPLES = [
  'Ajoute cette mission dans Filonea et programme une relance jeudi.',
  'Quelles relances dois-je faire aujourd’hui dans Filonea ?',
  'Note dans Filonea que j’ai appelé Acme ce matin : ils me rappellent la semaine prochaine.',
] as const

export type ConnectStep = { title: string; detail: string }

/**
 * Étapes dans Claude, dans l'ordre. L'adresse du serveur s'affiche à part, avec un bouton « Copier », entre
 * l'étape 2 et l'étape 3.
 */
export const CONNECT_STEPS: readonly ConnectStep[] = [
  {
    title: 'Ouvrez les connecteurs de Claude',
    detail: 'Sur claude.ai ou dans l’application de bureau : menu « Personnaliser », onglet « Connecteurs ».',
  },
  {
    title: 'Ajoutez un connecteur personnalisé',
    detail: 'Cliquez sur « + », puis sur « Ajouter un connecteur personnalisé ».',
  },
  {
    title: 'Collez l’adresse de Filonea',
    detail: 'Dans le champ « URL du serveur », collez l’adresse ci-dessus, puis cliquez sur « Continuer ».',
  },
  {
    title: 'Autorisez Claude dans Filonea',
    detail:
      'Une page de Filonea s’ouvre (connectez-vous si besoin). Elle dit ce que Claude pourra et ne pourra pas faire. Vérifiez que le retour se fait vers claude.ai, puis cliquez sur « Autoriser ».',
  },
  {
    title: 'Activez Filonea dans une conversation',
    detail: 'En bas à gauche de la conversation : « + », puis « Connecteurs », et activez Filonea.',
  },
]

type CallLimits = { mcpCallsPerMinute: number; mcpCallsPerDay: number }

const count = (value: number) => new Intl.NumberFormat('fr-FR').format(value)

/**
 * Phrase des limites d'appels (PLAN_LIMITS), pour que le guide suive les valeurs réelles. Une seule phrase si
 * toutes les offres ont les mêmes limites, sinon une par offre.
 */
export function mcpLimitsSentence(limits: Record<string, CallLimits>, labels: Record<string, string>): string {
  const plans = Object.entries(limits)
  const describe = ({ mcpCallsPerMinute, mcpCallsPerDay }: CallLimits) =>
    `${count(mcpCallsPerMinute)} actions par minute et ${count(mcpCallsPerDay)} par jour`
  const distinct = [...new Set(plans.map(([, planLimits]) => describe(planLimits)))]
  if (distinct.length === 1) return `Claude peut faire jusqu’à ${distinct[0]}.`
  const perPlan = plans.map(([plan, planLimits]) => `${describe(planLimits)} avec l’offre ${labels[plan] ?? plan}`)
  return `Claude peut faire jusqu’à ${perPlan.join(', et ')}.`
}
