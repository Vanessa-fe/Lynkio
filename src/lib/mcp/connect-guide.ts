// Guide « Connecter votre assistant IA à Filonea » (étape O6) : textes de la page publique et des encarts de
// l'app. Règle de Vanessa (5/12) : ne jamais viser un seul assistant. On parle de « serveur MCP » et d'« assistant
// IA », sans nommer de marque (sauf dans les métadonnées SEO de la page). Les libellés varient d'un assistant à
// l'autre (« connecteur personnalisé », « serveur MCP personnalisé »…) : les étapes donnent les deux.
// Ce que l'assistant pourra ou ne pourra pas faire n'est PAS ici : la page le lit dans consent-copy.ts, comme la
// page d'autorisation, pour que le guide ne promette jamais autre chose qu'elle.
// Guillemets avec espaces insécables : un guillemet ne se retrouve jamais seul en début de ligne.
// Sans import à l'exécution : testé par `npm run check` (connect-guide.check.ts).

/** Chemin de la page publique du guide (l'ancienne adresse /connecter-claude y est redirigée, next.config.js) */
export const CONNECT_GUIDE_PATH = '/connecter-assistant-ia'

/** Exemples de demandes à faire à l'assistant une fois connecté (chacune passe par un outil MCP existant) */
export const CONNECT_EXAMPLES = [
  'Ajoute cette mission dans Filonea et programme une relance jeudi.',
  'Quelles relances dois-je faire aujourd’hui dans Filonea ?',
  'Note dans Filonea que j’ai appelé Acme ce matin : ils me rappellent la semaine prochaine.',
] as const

export type ConnectStep = { title: string; detail: string }

/**
 * Étapes dans l'assistant, dans l'ordre. L'adresse du serveur s'affiche à part, avec un bouton « Copier », entre
 * l'étape 2 et l'étape 3.
 */
export const CONNECT_STEPS: readonly ConnectStep[] = [
  {
    title: 'Ouvrez les réglages de votre assistant IA',
    detail: 'Cherchez la partie consacrée aux connecteurs, aux plugins ou aux serveurs MCP.',
  },
  {
    title: 'Ajoutez un serveur MCP personnalisé',
    detail:
      'Le bouton s’appelle selon l’assistant « Ajouter un serveur MCP personnalisé » ou « Ajouter un connecteur personnalisé ».',
  },
  {
    title: 'Collez l’adresse de Filonea',
    detail:
      'Dans le champ de l’adresse (« URL du serveur »), collez l’adresse ci-dessus et validez. Si l’assistant demande un mode de connexion, choisissez OAuth.',
  },
  {
    title: 'Autorisez l’assistant dans Filonea',
    detail:
      'Une page de Filonea s’ouvre (connectez-vous si besoin). Elle dit ce que l’assistant pourra et ne pourra pas faire. Vérifiez que le retour se fait vers le site de votre assistant, puis cliquez sur « Autoriser ».',
  },
  {
    title: 'Activez Filonea dans une conversation',
    detail: 'Selon l’assistant, Filonea est disponible tout de suite ou s’active dans la liste des outils de la conversation.',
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
  if (distinct.length === 1) return `L’assistant peut faire jusqu’à ${distinct[0]}.`
  const perPlan = plans.map(([plan, planLimits]) => `${describe(planLimits)} avec l’offre ${labels[plan] ?? plan}`)
  return `L’assistant peut faire jusqu’à ${perPlan.join(', et ')}.`
}
