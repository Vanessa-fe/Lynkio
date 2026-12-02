/**
 * Explication d'un signal d'opportunité sur une fiche (étape 6), sans IA :
 *   - constat : le fait, tel que la source le montre (jamais un besoin) ;
 *   - piste : pourquoi ce fait PEUT créer un besoin pour vos prestations (toujours une hypothèse) ;
 *   - prestation : celle à proposer, quand elle est connue.
 * La piste vient, dans l'ordre : de l'analyse approfondie (pour ce signal), de la recommandation de
 * Sophie (pour ce type de signal), sinon d'une phrase prudente propre au type.
 */

export type ExplainableSignal = {
  signal_type: string
  source: string
  evidence: unknown
  event_at: string | null
  detected_at: string
  type?: { label: string } | null
}

export type SignalAdvice = { why: string; service: string }

export type SignalExplanation = {
  fact: string
  lead: string | null
  service: string | null
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** « 27 septembre 2026 » (date seule, sans fuseau) */
export function frenchDate(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return value
  const [, year, month, day] = match
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? month} ${year}`
}

/** « il y a 3 mois », « il y a 2 semaines », « ce mois-ci » */
export function elapsed(from: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 86_400_000))
  if (days < 14) return days <= 1 ? 'il y a quelques jours' : `il y a ${days} jours`
  if (days < 60) return `il y a ${Math.round(days / 7)} semaines`
  const months = Math.round(days / 30)
  return months < 24 ? `il y a ${months} mois` : `il y a ${Math.round(days / 365)} ans`
}

const TECHNOLOGY_NAMES: Record<string, string> = {
  nextjs: 'Next.js',
  react: 'React',
  wordpress: 'WordPress',
  webflow: 'Webflow',
}

// Pistes prudentes par défaut, quand ni Sophie ni l'analyse approfondie n'en donnent
const DEFAULT_LEADS: Record<string, string> = {
  recently_created: 'Une entreprise qui démarre a souvent beaucoup à mettre en place : c’est un moment où elle peut chercher des prestataires.',
  manager_change: 'Un nouveau dirigeant revoit souvent ses prestataires et ses priorités : c’est le bon moment pour se présenter.',
  headquarters_move: 'Une nouvelle adresse oblige à mettre à jour documents, site et communication : il peut chercher de l’aide.',
  headcount_growth: 'Une équipe qui grandit a plus de travail que de bras : un renfort extérieur peut tomber à pic.',
  revenue_growth: 'Une activité en hausse donne souvent du budget pour se faire aider et se structurer.',
  public_contract_won: 'Un marché gagné, c’est du travail à livrer vite : c’est le moment de proposer votre renfort.',
  business_takeover: 'Un nouveau propriétaire remet souvent tout à son image : enseigne, communication, outils. C’est le moment de se présenter.',
  branch_opened: 'Un nouvel établissement demande souvent de l’aide pour s’installer et se faire connaître.',
  tech_stack_match: 'Vous maîtrisez cette technologie : vous pourriez faire évoluer son site sans repartir de zéro.',
  website_http_observed: 'Un site non sécurisé peut être une occasion de proposer une mise à jour, à aborder avec tact.',
  outdated_website: 'Un site pensé avant les téléphones est souvent à refaire : proposez de le moderniser, sans critiquer l’existant.',
  missing_meta_description: 'Sans description, Google choisit seul ce qu’il affiche : des textes soignés l’aideraient à être mieux présenté.',
  no_site_video: 'Une courte vidéo montrerait l’entreprise en action : c’est une piste à proposer simplement.',
  stock_photos: 'Des photos à elle, de son équipe ou de ses produits, la rendraient plus reconnaissable que des images achetées.',
  no_social_links: 'Sans réseau social mis en avant, sa communication a de la marge : proposez une présence simple à tenir.',
}

// Constats sur la page d'accueil (_shared/site-observations.ts)
const SITE_FACTS: Record<string, string> = {
  outdated_website: 'Sa page d’accueil n’est pas adaptée au téléphone',
  missing_meta_description: 'Sa page d’accueil n’a pas de description pour Google',
  no_site_video: 'Aucune vidéo sur sa page d’accueil',
  no_social_links: 'Sa page d’accueil ne renvoie vers aucun réseau social',
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function explainSignal(
  signal: ExplainableSignal,
  advice: SignalAdvice | null,
  now: Date = new Date()
): SignalExplanation {
  const evidence = (signal.evidence && typeof signal.evidence === 'object' ? signal.evidence : {}) as Record<string, unknown>
  const label = signal.type?.label ?? signal.signal_type
  const eventDate = signal.event_at ?? null

  let fact: string
  if (signal.source === 'ai_research' && text(evidence.title)) {
    const date = text(evidence.date_publication) || eventDate
    fact = `${text(evidence.title)}${date ? `, annoncé le ${frenchDate(date)}` : ''}.`
  } else if (signal.signal_type === 'recently_created') {
    const date = eventDate ?? text(evidence.date_parution) ?? null
    fact = date
      ? `Cette entreprise a été créée ${elapsed(date, now)} (annonce légale du ${frenchDate(date)}).`
      : 'Cette entreprise a été créée il y a moins d’un an (annonce légale).'
  } else if (signal.signal_type === 'manager_change') {
    const role = text(evidence.role)
    const what = role ? `Nouveau ${role} nommé` : 'Changement de dirigeant'
    fact = `${what}, publié au BODACC${eventDate ? ` le ${frenchDate(eventDate)}` : ''}.`
  } else if (signal.signal_type === 'headquarters_move') {
    const city = text(evidence.ville)
    fact = `Siège transféré${city ? ` à ${city}` : ''}${eventDate ? `, annonce légale du ${frenchDate(eventDate)}` : ''}.`
  } else if (signal.signal_type === 'headcount_growth') {
    const before = text(evidence.avant)
    const after = text(evidence.apres)
    fact = before && after
      ? `Effectif passé de ${before} à ${after}, d’après le registre${text(evidence.annee) ? ` (données ${text(evidence.annee)})` : ''}.`
      : 'Effectif en hausse d’après le registre.'
  } else if (signal.signal_type === 'revenue_growth') {
    const percent = typeof evidence.percent === 'number' ? evidence.percent : null
    fact = percent != null && evidence.fromYear && evidence.toYear
      ? `Chiffre d’affaires en hausse de ${percent} % entre ${String(evidence.fromYear)} et ${String(evidence.toYear)} (comptes publiés).`
      : 'Chiffre d’affaires en hausse (comptes publiés).'
  } else if (signal.signal_type === 'public_contract_won') {
    const subject = text(evidence.objet)
    const buyer = text(evidence.acheteur)
    fact = `Marché public remporté${subject ? ` : « ${subject.length > 100 ? `${subject.slice(0, 100).trim()}…` : subject} »` : ''}${buyer ? ` pour ${buyer}` : ''}${eventDate ? `, publié au BOAMP le ${frenchDate(eventDate)}` : ''}.`
  } else if (signal.signal_type === 'business_takeover') {
    const city = text(evidence.ville)
    const activity = text(evidence.activite).replace(/^un fonds de commerce d[e']\s*/i, '').replace(/[.;,]\s*$/, '')
    const what = activity ? `Fonds repris (${activity.length > 90 ? `${activity.slice(0, 90).trim()}…` : activity})` : 'Fonds de commerce repris'
    fact = `${what}${city ? ` à ${city}` : ''}${eventDate ? `, annonce légale du ${frenchDate(eventDate)}` : ''}.`
  } else if (signal.signal_type === 'branch_opened') {
    const city = text(evidence.ville)
    fact = `Nouvel établissement${city ? ` à ${city}` : ''}${eventDate ? `, ouvert le ${frenchDate(eventDate)}` : ''} (registre officiel).`
  } else if (signal.signal_type === 'tech_stack_match') {
    const technologies = Array.isArray(evidence.technologies)
      ? evidence.technologies.map((item) => TECHNOLOGY_NAMES[String(item)] ?? String(item))
      : []
    fact = technologies.length > 0
      ? `Son site est fait avec ${technologies.join(', ')}, d’après son analyse du ${frenchDate(signal.detected_at)}.`
      : `Son site utilise une technologie que vous avez choisie, d’après son analyse du ${frenchDate(signal.detected_at)}.`
  } else if (signal.signal_type === 'website_http_observed') {
    fact = `Sa page d’accueil répondait encore en HTTP, sans connexion sécurisée, le ${frenchDate(signal.detected_at)}.`
  } else if (signal.signal_type === 'stock_photos') {
    const banks = Array.isArray(evidence.banques) ? evidence.banques.map(String) : []
    fact = `Sa page d’accueil utilise des photos de banques d’images${banks.length > 0 ? ` (${banks.join(', ')})` : ''}, constaté le ${frenchDate(signal.detected_at)}.`
  } else if (SITE_FACTS[signal.signal_type]) {
    fact = `${SITE_FACTS[signal.signal_type]}, constaté le ${frenchDate(signal.detected_at)}.`
  } else {
    fact = `${label}${eventDate ? `, le ${frenchDate(eventDate)}` : ''}.`
  }

  const lead = text(evidence.relevance) || advice?.why || DEFAULT_LEADS[signal.signal_type] || null
  const service = text(evidence.service) || advice?.service || null
  return { fact, lead, service: service || null }
}
