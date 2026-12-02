// Registre des capacités de détection de Sophie (signaux d'opportunité, étape 2).
//
// Une capacité = une méthode RÉELLEMENT exécutée par le code aujourd'hui (rien de prévu, rien de
// supposé). Le registre dit, pour chacune : quelles données il lui faut, comment elle détecte, quand
// elle tourne, ce qu'elle coûte, sa fiabilité, la preuve qu'elle garde, et les signaux qu'elle crée.
// Sophie (étape 3) ne pourra recommander que des signaux reliés à une capacité de ce registre.
//
// Couches :
//   capacité (ce fichier)  →  signal (signal_types, en base)  →  poids et score (compute_company_score_v2)
//
// Règles vérifiées par src/lib/__checks__/signal-capabilities.check.ts :
//   - chaque signal « available » est créé par une capacité, et seulement par une capacité existante ;
//   - une capacité qui sert à comprendre l'entreprise (purpose « context ») ne crée jamais de signal ;
//   - aucune capacité payante en IA ne tourne pendant les recherches standards (trigger « during_search »).
//
// Sites web : on distingue
//   - site_context  : lire le site pour comprendre l'entreprise (texte pour les messages) ; jamais de points ;
//   - site_analysis : analyser le site pour repérer une opportunité, par domaine (SiteAnalysisArea).
// D'autres domaines (SEO, rédaction, accessibilité, performance) pourront s'ajouter comme nouvelles
// capacités site_analysis, chacune avec son propre détecteur, sans changer cette structure.
//
// Ce fichier n'importe rien : il est lu par l'application (Next.js) comme par les fonctions (Deno).

/** Famille de la capacité */
export type CapabilityFamily =
  | 'company_data' // données publiques sur l'entreprise (registre, annonces légales)
  | 'site_context' // lecture du site pour comprendre l'entreprise
  | 'site_analysis' // analyse du site qui peut révéler une opportunité
  | 'web_research' // recherche sur Internet par l'IA de l'utilisateur

/** Domaine d'une analyse de site (site_analysis). Seul « technical » existe aujourd'hui. */
export type SiteAnalysisArea = 'technical' | 'seo' | 'editorial' | 'accessibility' | 'performance'

/** À quoi sert la capacité */
export type CapabilityPurpose =
  | 'signal' // crée des signaux d'opportunité
  | 'fit' // nourrit l'adéquation au client idéal (secteur, taille, zone, ancienneté), sans signal
  | 'context' // aide à comprendre l'entreprise (rédaction des messages), sans points
  | 'sourcing' // trouve de nouvelles entreprises

/** Quand elle tourne */
export type CapabilityTrigger =
  | 'during_search' // à chaque prospection (automatique ou lancée à la main)
  | 'company_action' // sur une fiche, quand l'utilisateur le demande
  | 'on_demand' // lancée exprès par l'utilisateur (recherche ponctuelle)

/** Données dont elle a besoin */
export type CapabilityInput = 'siren' | 'company_name' | 'postal_code' | 'website' | 'user_technologies' | 'search_filters'

/** Ce qu'elle garde comme preuve */
export type CapabilityEvidence =
  | 'official_record' // fiche ou annonce officielle (registre, BODACC), avec sa date
  | 'page_url' // adresse de la page analysée, avec la date de l'analyse
  | 'consulted_url' // page réellement consultée par la recherche web de l'IA

export type CapabilityReliability = 'high' | 'medium' | 'low'

/** Source enregistrée sur le signal (company_signals.source) */
export type CapabilitySource = 'bodacc' | 'boamp' | 'registry' | 'site' | 'ai_research'

export type SignalCapability = {
  /** Identifiant stable : ne jamais le renommer (il sera enregistré dans les recommandations) */
  id: string
  label: string
  /** Ce que l'utilisateur lit : comment Sophie le repère */
  detectionLabel: string
  family: CapabilityFamily
  /** Seulement pour site_analysis */
  area?: SiteAnalysisArea
  purpose: CapabilityPurpose
  trigger: CapabilityTrigger
  inputs: CapabilityInput[]
  method: string
  cost: {
    /** Appel à l'IA de l'utilisateur (sa clé, sa facture) */
    ai: 'none' | 'generation' | 'web_search'
    /** Appel réseau : API publique, ou lecture d'une page du site */
    network: 'public_api' | 'site_fetch' | 'ai_provider'
  }
  reliability: CapabilityReliability
  source: CapabilitySource
  evidence: CapabilityEvidence
  /**
   * Durée pendant laquelle l'observation reste valable quand la capacité ne crée pas de signal.
   * Pour un signal, la durée qui compte est celle de son type (signal_types.default_ttl_days).
   */
  validityDays?: number
  /** Types de signaux créés (signal_types.key) */
  signals: string[]
  /** Où se trouve le code (pour la maintenance) */
  implementedIn: string[]
}

export const SIGNAL_CAPABILITIES: readonly SignalCapability[] = [
  {
    id: 'registry_profile',
    label: 'Registre officiel des entreprises',
    detectionLabel: 'Registre officiel, à chaque recherche',
    family: 'company_data',
    purpose: 'fit',
    trigger: 'during_search',
    inputs: ['search_filters'],
    method:
      'API Recherche d’entreprises (gratuite, sans clé) : secteur NAF, tranche d’effectif, date de création, siège, dirigeants, finances publiées',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'registry',
    evidence: 'official_record',
    validityDays: 365,
    signals: [],
    implementedIn: ['supabase/functions/prospection-run/detect-profile.ts'],
  },
  {
    id: 'bodacc_creations',
    label: 'Créations d’entreprises (BODACC)',
    detectionLabel: 'Annonces légales BODACC, à chaque recherche (si la source est cochée)',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['search_filters'],
    method: 'Annonces de création publiées au BODACC (open data), lues de la plus récente à la plus ancienne',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'bodacc',
    evidence: 'official_record',
    signals: ['recently_created'],
    implementedIn: ['supabase/functions/prospection-run/detect-recent-creations.ts'],
  },
  {
    id: 'bodacc_company_changes',
    label: 'Changements publiés au BODACC',
    detectionLabel: 'Annonces légales BODACC, vérifiées pour vos entreprises à chaque recherche',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['siren'],
    method:
      'Annonces « Modifications diverses » du BODACC (open data) des six derniers mois pour le SIREN : changement de dirigeant (administration) ou nouveau siège ; une société en dissolution ou en cessation est ignorée',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'bodacc',
    evidence: 'official_record',
    signals: ['manager_change', 'headquarters_move'],
    implementedIn: ['supabase/functions/prospection-run/detect-company-events.ts'],
  },
  {
    id: 'bodacc_takeovers',
    label: 'Reprises de commerces (BODACC)',
    detectionLabel: 'Annonces légales BODACC : à chaque recherche (si la source est cochée) et pour vos entreprises',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['search_filters', 'siren'],
    method:
      'Annonces « Ventes et cessions » du BODACC (open data) : achat d’un fonds par une société ; apports, fusions et absorptions écartés',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'bodacc',
    evidence: 'official_record',
    signals: ['business_takeover'],
    implementedIn: [
      'supabase/functions/prospection-run/detect-takeovers.ts',
      'supabase/functions/prospection-run/detect-company-events.ts',
    ],
  },
  {
    id: 'registry_establishments',
    label: 'Établissements du registre officiel',
    detectionLabel: 'Registre officiel, vérifié pour vos entreprises à chaque recherche',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['siren', 'company_name'],
    method:
      'API Recherche d’entreprises (gratuite, sans clé) : établissement secondaire en activité créé il y a moins de six mois, hors création de l’entreprise elle-même',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'registry',
    evidence: 'official_record',
    signals: ['branch_opened'],
    implementedIn: ['supabase/functions/prospection-run/detect-company-events.ts'],
  },
  {
    id: 'registry_growth',
    label: 'Croissance d’après le registre',
    detectionLabel: 'Registre officiel, vérifié pour vos entreprises à chaque recherche',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['siren'],
    method:
      'API Recherche d’entreprises : tranche d’effectif et comptes publiés comparés à ceux notés sur la fiche (effectif dans une tranche supérieure ; chiffre d’affaires d’une année plus récente en hausse d’au moins 20 %)',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'registry',
    evidence: 'official_record',
    signals: ['headcount_growth', 'revenue_growth'],
    implementedIn: ['supabase/functions/prospection-run/detect-company-events.ts'],
  },
  {
    id: 'boamp_awards',
    label: 'Marchés publics remportés (BOAMP)',
    detectionLabel: 'Avis d’attribution du BOAMP, vérifiés pour vos entreprises à chaque recherche',
    family: 'company_data',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['siren', 'company_name'],
    method:
      'Avis « Résultat de marché » du BOAMP (open data) des six derniers mois qui citent le SIRET du siège, retenus seulement si le titulaire porte le nom de l’entreprise',
    cost: { ai: 'none', network: 'public_api' },
    reliability: 'high',
    source: 'boamp',
    evidence: 'official_record',
    signals: ['public_contract_won'],
    implementedIn: ['supabase/functions/prospection-run/detect-company-events.ts'],
  },
  {
    id: 'site_context',
    label: 'Lecture du site pour comprendre l’entreprise',
    detectionLabel: 'Page d’accueil lue au moment de rédiger un message',
    family: 'site_context',
    purpose: 'context',
    trigger: 'company_action',
    inputs: ['website'],
    method: 'Texte de la page d’accueil extrait par le code (l’IA ne lit jamais le site elle-même)',
    cost: { ai: 'none', network: 'site_fetch' },
    reliability: 'medium',
    source: 'site',
    evidence: 'page_url',
    validityDays: 30,
    signals: [],
    implementedIn: ['supabase/functions/draft-message/site-text.ts'],
  },
  {
    id: 'site_technical_stack',
    label: 'Technologies du site',
    detectionLabel: 'Analyse du site depuis la fiche',
    family: 'site_analysis',
    area: 'technical',
    purpose: 'signal',
    trigger: 'company_action',
    inputs: ['website', 'user_technologies'],
    method:
      'Marqueurs dans le code de la page d’accueil (Next.js, React, WordPress, Webflow), comparés aux technologies choisies dans Client idéal',
    cost: { ai: 'none', network: 'site_fetch' },
    reliability: 'medium',
    source: 'site',
    evidence: 'page_url',
    signals: ['tech_stack_match'],
    implementedIn: [
      'supabase/functions/_shared/public-page.ts',
      'src/lib/actions/companies.ts (analyzeCompanyWebsite)',
      'supabase/migrations/00017_tech_stack_signal.sql (sync_tech_stack_signal)',
    ],
  },
  {
    id: 'site_technical_protocol',
    label: 'Protocole du site (HTTP ou HTTPS)',
    detectionLabel: 'Analyse du site depuis la fiche',
    family: 'site_analysis',
    area: 'technical',
    purpose: 'signal',
    trigger: 'company_action',
    inputs: ['website'],
    method: 'Adresse finale de la page d’accueil après redirections : une page servie en HTTP est notée avec sa date',
    cost: { ai: 'none', network: 'site_fetch' },
    reliability: 'medium',
    source: 'site',
    evidence: 'page_url',
    signals: ['website_http_observed'],
    implementedIn: [
      'src/lib/actions/companies.ts (analyzeCompanyWebsite)',
      'supabase/migrations/00059_website_audit.sql (sync_website_protocol_signal)',
    ],
  },
  {
    id: 'site_homepage_observations',
    label: 'Constats sur la page d’accueil',
    detectionLabel: 'Analyse du site depuis la fiche, et veille des entreprises suivies',
    family: 'site_analysis',
    area: 'editorial',
    purpose: 'signal',
    trigger: 'during_search',
    inputs: ['website'],
    method:
      'Règles simples sur le HTML de la page d’accueil : balise viewport absente, description absente, aucune vidéo, photos de banques d’images, aucun lien vers un réseau social (contenu lu seulement si la page s’affiche sans JavaScript)',
    cost: { ai: 'none', network: 'site_fetch' },
    reliability: 'medium',
    source: 'site',
    evidence: 'page_url',
    signals: ['outdated_website', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links'],
    implementedIn: [
      'supabase/functions/_shared/site-observations.ts',
      'src/lib/actions/companies.ts (analyzeCompanyWebsite)',
      'supabase/functions/prospection-run/detect-company-events.ts (checkWebsites)',
      'supabase/migrations/00095_site_observation_signals.sql (sync_website_observation_signals)',
    ],
  },
  {
    id: 'company_web_research',
    label: 'Analyse approfondie d’une entreprise',
    detectionLabel: 'Analyse approfondie : recherche sur Internet par votre IA, depuis la fiche',
    family: 'web_research',
    purpose: 'signal',
    trigger: 'company_action',
    inputs: ['company_name', 'siren', 'postal_code', 'website'],
    method:
      'Votre IA cherche sur Internet les annonces publiques de l’entreprise liées à vos prestations ; un résultat ne devient un signal que si sa page a vraiment été consultée, si sa date est connue et récente, et si l’identité de l’entreprise est vérifiée',
    cost: { ai: 'web_search', network: 'ai_provider' },
    reliability: 'medium',
    source: 'ai_research',
    evidence: 'consulted_url',
    signals: ['new_establishment', 'product_launch', 'funding_round', 'rebranding', 'project_announced', 'expansion', 'digital_transformation', 'software_change', 'event_or_campaign', 'reorganisation'],
    implementedIn: [
      'supabase/functions/company-deep-dive/index.ts',
      'supabase/functions/_shared/deep-dive.ts',
      'supabase/migrations/00069_company_deep_analyses.sql',
    ],
  },
]

/**
 * Disponibilité attendue de chaque type de signal (doit correspondre à signal_types.availability, 00065).
 * Un signal « available » a forcément une capacité ; les autres n'en ont pas.
 */
export const SIGNAL_TYPE_AVAILABILITY: Readonly<Record<string, 'available' | 'unavailable' | 'retired'>> = {
  recently_created: 'available',
  manager_change: 'available',
  headquarters_move: 'available',
  branch_opened: 'available',
  business_takeover: 'available',
  headcount_growth: 'available',
  revenue_growth: 'available',
  public_contract_won: 'available',
  new_establishment: 'available',
  product_launch: 'available',
  funding_round: 'available',
  rebranding: 'available',
  project_announced: 'available',
  expansion: 'available',
  digital_transformation: 'available',
  software_change: 'available',
  event_or_campaign: 'available',
  reorganisation: 'available',
  tech_stack_match: 'available',
  website_http_observed: 'available',
  outdated_website: 'available',
  missing_meta_description: 'available',
  no_site_video: 'available',
  stock_photos: 'available',
  no_social_links: 'available',
  linkedin_post_request: 'unavailable',
  no_website: 'unavailable',
  slow_website: 'unavailable',
  inactive_blog: 'unavailable',
  job_posting_dev: 'retired',
  job_posting_design: 'retired',
  job_posting_digital: 'retired',
  job_posting_marketing: 'retired',
  job_posting_keyword: 'retired',
  consulting_hiring: 'retired',
  dev_hiring_reinforcement: 'retired',
  freelance_mission: 'retired',
}

export function capabilityById(id: string): SignalCapability | undefined {
  return SIGNAL_CAPABILITIES.find((capability) => capability.id === id)
}

/** Capacité qui crée ce type de signal (aucune pour un signal indisponible ou retiré) */
export function capabilityForSignal(signalType: string): SignalCapability | undefined {
  return SIGNAL_CAPABILITIES.find((capability) => capability.signals.includes(signalType))
}

/** Identifiants des capacités qui créent des signaux : la seule liste que Sophie pourra recommander */
export function signalCapabilityIds(): string[] {
  return SIGNAL_CAPABILITIES.filter((capability) => capability.purpose === 'signal').map((capability) => capability.id)
}

// ---------------------------------------------------------------------------------------------
// Événements d'opportunité (étape 3) : la liste FERMÉE dans laquelle Sophie choisit.
//
// Sophie raisonne : prestation → événement déclencheur → indice observable → capacité → signal.
// Chaque événement correspond à un signal. Il est repéré soit automatiquement (registre, BODACC,
// analyse du site), soit par l'analyse approfondie lancée depuis une fiche (company_web_research,
// recherche web à la demande) : eventDetection le dit.

export type OpportunityEvent = {
  key: string
  label: string
  /** Ce que Sophie doit comprendre de l'événement (envoyé à l'IA) */
  meaning: string
  /** Signal qui le détecte (null : aucun détecteur) */
  signal: string | null
}

export const OPPORTUNITY_EVENTS: readonly OpportunityEvent[] = [
  { key: 'company_creation', label: 'Création récente', meaning: 'société immatriculée il y a moins d’un an (annonce légale)', signal: 'recently_created' },
  { key: 'manager_change', label: 'Nouveau dirigeant', meaning: 'changement de dirigeant publié au BODACC : un nouveau dirigeant revoit souvent ses prestataires et ses outils', signal: 'manager_change' },
  { key: 'headquarters_move', label: 'Siège transféré', meaning: 'nouvelle adresse du siège publiée au BODACC : documents, site, signalétique et communication à mettre à jour', signal: 'headquarters_move' },
  { key: 'business_takeover', label: 'Reprise d’un commerce', meaning: 'fonds de commerce racheté (annonce légale) : un nouveau propriétaire remet souvent tout à son image (enseigne, communication, outils)', signal: 'business_takeover' },
  { key: 'headcount_growth', label: 'Effectif en hausse', meaning: 'tranche de salariés plus haute au registre : l’équipe grandit, le travail aussi', signal: 'headcount_growth' },
  { key: 'revenue_growth', label: 'Chiffre d’affaires en hausse', meaning: 'comptes publiés en hausse d’au moins 20 % : plus d’activité et plus de budget', signal: 'revenue_growth' },
  { key: 'public_contract_won', label: 'Marché public remporté', meaning: 'attribution d’un marché public publiée au BOAMP : du travail à livrer, parfois besoin de renfort ou de sous-traitance', signal: 'public_contract_won' },
  { key: 'branch_opened', label: 'Nouvel établissement', meaning: 'établissement secondaire ouvert il y a moins de six mois (registre officiel)', signal: 'branch_opened' },
  { key: 'website_technology', label: 'Technologie que vous maîtrisez', meaning: 'technologie du site repérée dans son code', signal: 'tech_stack_match' },
  { key: 'website_not_secure', label: 'Site non sécurisé (HTTP)', meaning: 'la page d’accueil répond sans HTTPS', signal: 'website_http_observed' },
  { key: 'website_not_mobile', label: 'Site non adapté au mobile', meaning: 'la page d’accueil n’est pas prévue pour le téléphone (site ancien, à refaire)', signal: 'outdated_website' },
  { key: 'website_no_description', label: 'Pas de description pour Google', meaning: 'la page d’accueil n’a pas de description pour les moteurs de recherche (textes et référencement négligés)', signal: 'missing_meta_description' },
  { key: 'website_no_video', label: 'Aucune vidéo sur le site', meaning: 'ni vidéo ni chaîne vidéo sur la page d’accueil', signal: 'no_site_video' },
  { key: 'website_stock_photos', label: 'Photos de banques d’images', meaning: 'la page d’accueil utilise des photos achetées (Shutterstock, iStock…), pas les siennes', signal: 'stock_photos' },
  { key: 'website_no_social', label: 'Aucun réseau social sur le site', meaning: 'la page d’accueil ne renvoie vers aucun réseau social', signal: 'no_social_links' },
  { key: 'new_establishment', label: 'Ouverture annoncée', meaning: 'nouveau lieu, boutique, restaurant, agence ou site annoncé publiquement', signal: 'new_establishment' },
  { key: 'product_launch', label: 'Lancement d’une offre', meaning: 'nouveau produit, nouvelle gamme, nouveau service ou nouvelle plateforme annoncés', signal: 'product_launch' },
  { key: 'funding_round', label: 'Levée de fonds', meaning: 'financement annoncé publiquement (rare pour une TPE)', signal: 'funding_round' },
  { key: 'rebranding', label: 'Nouvelle identité', meaning: 'changement de nom, de logo ou d’identité visuelle annoncé', signal: 'rebranding' },
  { key: 'project_announced', label: 'Nouveau projet', meaning: 'projet public précis : chantier, programme, partenariat, appel d’offres remporté', signal: 'project_announced' },
  { key: 'expansion', label: 'Développement annoncé', meaning: 'nouveaux marchés, export, recrutements annoncés publiquement', signal: 'expansion' },
  { key: 'digital_transformation', label: 'Projet numérique annoncé', meaning: 'modernisation d’outils, de processus ou d’applications annoncée', signal: 'digital_transformation' },
  { key: 'software_change', label: 'Changement de logiciel', meaning: 'déploiement ou remplacement d’un logiciel métier, d’un ERP ou d’un CRM annoncé', signal: 'software_change' },
  { key: 'event_or_campaign', label: 'Événement ou campagne', meaning: 'salon, événement ou campagne de communication annoncés', signal: 'event_or_campaign' },
  { key: 'reorganisation', label: 'Rachat ou réorganisation', meaning: 'fusion, rachat ou réorganisation annoncés', signal: 'reorganisation' },
]

/**
 * Signaux propres à certains métiers : un signal de cette liste n'est montré dans les réglages, et
 * proposé par Sophie, qu'aux métiers cités. Les autres signaux valent pour tous les métiers.
 */
export const TRADE_SIGNALS: Readonly<Record<string, readonly string[]>> = {
  tech_stack_match: ['web_developer'],
  website_http_observed: ['web_developer'],
  digital_transformation: ['web_developer'],
  software_change: ['web_developer'],
  outdated_website: ['web_developer', 'designer'],
  missing_meta_description: ['copywriter_seo', 'web_developer'],
  no_site_video: ['video_photo', 'marketing_communication'],
  stock_photos: ['video_photo', 'designer'],
  no_social_links: ['marketing_communication'],
}

/** Le signal est-il propre à certains métiers ? */
export function isTradeSignal(signalType: string): boolean {
  return signalType in TRADE_SIGNALS
}

/** Ce métier peut-il voir et se voir proposer ce signal ? */
export function signalAllowedFor(signalType: string, professionKey: string | null | undefined): boolean {
  const trades = TRADE_SIGNALS[signalType]
  return !trades || (!!professionKey && trades.includes(professionKey))
}

/** Événements que Sophie peut proposer à ce métier */
export function opportunityEventsFor(professionKey: string | null | undefined): OpportunityEvent[] {
  return OPPORTUNITY_EVENTS.filter((event) => !event.signal || signalAllowedFor(event.signal, professionKey))
}

/** Au plus autant d'événements recommandés : l'écran reste simple */
export const MAX_RECOMMENDED_EVENTS = 8
/** Même plafond que le curseur des réglages (src/lib/validations/icp.ts, MAX_SIGNAL_WEIGHT) */
export const MAX_RECOMMENDED_WEIGHT = 60

export type RecommendedEvent = {
  event: string
  /** Nom de la prestation concernée (une des prestations de l'utilisateur), '' si générale */
  service: string
  /** Pourquoi cet événement peut créer un besoin pour cette prestation (une hypothèse, pas un fait) */
  why: string
  /** Points proposés (ne servent que si l'événement est détectable aujourd'hui) */
  weight: number
}

export type SignalRecommendation = {
  version: 1
  generatedAt: string
  provider: string
  /** Empreinte des prestations au moment de la recommandation (pour proposer une mise à jour) */
  servicesFingerprint: string
  /** Ce que l'utilisateur a ajouté pour décrire ce qu'il vend */
  pitch: string
  summary: string
  events: RecommendedEvent[]
  /** Points recommandés pour CHAQUE signal détectable (0 = non recommandé) : lus par le score */
  weights: Record<string, number>
}

export function opportunityEvent(key: string): OpportunityEvent | undefined {
  return OPPORTUNITY_EVENTS.find((event) => event.key === key)
}

/** Capacité de l'analyse approfondie (recherche web sur une entreprise, à la demande) */
export const DEEP_RESEARCH_CAPABILITY = 'company_web_research'

/** Comment un signal est repéré : automatiquement, par l'analyse approfondie, ou pas du tout */
export function signalDetection(signalType: string): 'automatic' | 'deep' | null {
  const capability = capabilityForSignal(signalType)
  if (!capability) return null
  return capability.id === DEEP_RESEARCH_CAPABILITY ? 'deep' : 'automatic'
}

/** Événements que seule l'analyse approfondie peut repérer */
export function deepResearchEvents(): OpportunityEvent[] {
  return OPPORTUNITY_EVENTS.filter((event) => !!event.signal && signalDetection(event.signal) === 'deep')
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/** Nom comparable : minuscules, apostrophes et espaces uniformisés */
function comparableName(value: string): string {
  return value.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim()
}

/**
 * Prestation de l'utilisateur citée par l'IA. L'IA recopie parfois le nom avec une autre apostrophe,
 * ou suivi de sa description (« Conseil RH : organisation… ») : on accepte le nom exact, ou une
 * réponse qui COMMENCE par un nom connu (le plus long). Jamais une prestation absente de la liste.
 */
export function matchService(raw: string, serviceNames: string[]): string {
  const answer = comparableName(raw)
  if (!answer) return ''
  const candidates = serviceNames
    .map((name) => ({ name: name.trim(), key: comparableName(name) }))
    .filter((service) => service.key.length > 0)
    .sort((a, b) => b.key.length - a.key.length)
  const exact = candidates.find((service) => service.key === answer)
  if (exact) return exact.name
  const prefix = candidates.find((service) => answer.startsWith(service.key) && /^[\s:,.(—–-]/.test(answer.slice(service.key.length)))
  return prefix?.name ?? ''
}

/**
 * Filtre la réponse de l'IA (ou un brouillon renvoyé par le navigateur) : seuls les événements du
 * catalogue, les prestations de l'utilisateur et des points entiers dans les bornes passent.
 */
export function sanitizeRecommendedEvents(
  raw: unknown,
  serviceNames: string[],
  allowed: readonly OpportunityEvent[] = OPPORTUNITY_EVENTS
): RecommendedEvent[] {
  const allowedKeys = new Set(allowed.map((event) => event.key))
  const items = Array.isArray(raw) ? raw : []
  const seen = new Set<string>()
  const events: RecommendedEvent[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    const key = typeof value.event === 'string' ? value.event : ''
    if (!allowedKeys.has(key) || seen.has(key)) continue
    const why = cleanText(value.why, 240)
    if (!why) continue
    const service = matchService(cleanText(value.service, 300), serviceNames)
    const number = typeof value.weight === 'number' && Number.isFinite(value.weight) ? value.weight : 0
    const weight = Math.min(MAX_RECOMMENDED_WEIGHT, Math.max(0, Math.round(number / 5) * 5))
    seen.add(key)
    events.push({ event: key, service, why, weight })
    if (events.length >= MAX_RECOMMENDED_EVENTS) break
  }
  return events
}

/**
 * Points recommandés pour chaque signal détectable : ceux des événements recommandés, 0 pour les
 * autres (Sophie ne les a pas jugés utiles ; l'utilisateur peut toujours les activer à la main).
 */
export function recommendedWeights(events: RecommendedEvent[], detectableSignals: string[]): Record<string, number> {
  const weights: Record<string, number> = Object.fromEntries(detectableSignals.map((signal) => [signal, 0]))
  for (const recommended of events) {
    const signal = opportunityEvent(recommended.event)?.signal
    if (signal && signal in weights) weights[signal] = recommended.weight
  }
  return weights
}

/** Empreinte courte et stable des prestations (nom + description) et de la description libre */
export function servicesFingerprint(services: { name: string; description: string }[], pitch = ''): string {
  const text = JSON.stringify([
    services.map((service) => [service.name.trim().toLowerCase(), service.description.trim().toLowerCase()]),
    pitch.trim().toLowerCase(),
  ])
  let hash = 5381
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0
  return hash.toString(36)
}

/** Lecture prudente de icp_profiles.signal_recommendations (JSON libre en base) */
export function readSignalRecommendation(value: unknown): SignalRecommendation | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (raw.version !== 1 || typeof raw.generatedAt !== 'string') return null
  const weights = raw.weights && typeof raw.weights === 'object' ? (raw.weights as Record<string, unknown>) : {}
  const rawEvents = Array.isArray(raw.events) ? raw.events : []
  const serviceNames = rawEvents.map((event) =>
    event && typeof event === 'object' && typeof (event as Record<string, unknown>).service === 'string'
      ? ((event as Record<string, unknown>).service as string)
      : ''
  )
  return {
    version: 1,
    generatedAt: raw.generatedAt,
    provider: typeof raw.provider === 'string' ? raw.provider : '',
    servicesFingerprint: typeof raw.servicesFingerprint === 'string' ? raw.servicesFingerprint : '',
    pitch: cleanText(raw.pitch, 600),
    summary: cleanText(raw.summary, 400),
    events: sanitizeRecommendedEvents(rawEvents, serviceNames.filter(Boolean)),
    weights: Object.fromEntries(
      Object.entries(weights).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === 'number' && Number.isInteger(entry[1]) && entry[1] >= 0 && entry[1] <= MAX_RECOMMENDED_WEIGHT
      )
    ),
  }
}
