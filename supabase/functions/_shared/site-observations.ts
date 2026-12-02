// Ce que la page d'accueil d'un site révèle, par métier (sans IA, règles simples et vérifiables).
//
//   outdated_website          pas de balise « viewport » : le site n'est pas adapté au mobile
//   missing_meta_description  pas de description pour Google (balise meta description absente ou vide)
//   no_site_video             aucune vidéo sur la page ni lien vers une chaîne vidéo
//   stock_photos              images venant de banques d'images (Shutterstock, iStock, Adobe Stock…)
//   no_social_links           aucun lien vers un réseau social
//
// Les trois dernières lisent le contenu de la page : un site qui affiche tout en JavaScript (page
// vide sans lui) n'est pas lisible, et on n'en conclut rien. Une observation n'est jamais une
// certitude sur l'entreprise : c'est un constat daté sur sa page d'accueil.
//
// Ce fichier n'importe rien : il est lu par l'application (Next.js) comme par les fonctions (Deno).

export const SITE_OBSERVATION_SIGNALS = [
  'outdated_website',
  'missing_meta_description',
  'no_site_video',
  'stock_photos',
  'no_social_links',
] as const

export type SiteObservationSignal = (typeof SITE_OBSERVATION_SIGNALS)[number]

export type SiteObservation = { type: SiteObservationSignal; detail: Record<string, unknown> }

export type SiteObservations = {
  url: string
  observedAt: string
  /** Le contenu de la page a pu être lu (sinon seuls les constats sur l'en-tête sont faits) */
  readable: boolean
  signals: SiteObservation[]
}

/** Mots visibles en dessous desquels la page est considérée comme affichée en JavaScript */
const MIN_READABLE_WORDS = 60

const VIDEO = [
  /<video\b/i,
  /\.(mp4|webm)\b/i,
  /(youtube(-nocookie)?\.com\/(embed|watch|channel|c\/|user\/|@|shorts)|youtu\.be\/|player\.vimeo\.com|vimeo\.com\/\d|dailymotion\.com|dai\.ly\/|wistia\.(com|net)|vidyard\.com)/i,
]

// Lien vers un profil (aussi écrit dans du JSON : « https:\/\/ ») ; pas les boutons de partage ni le pixel Facebook
const SOCIAL =
  /(?:\/\/|\\\/\\\/)(?:www\.|[a-z]{2}\.|m\.)?(facebook\.com|fb\.com|instagram\.com|linkedin\.com|tiktok\.com|twitter\.com|x\.com|youtube\.com|pinterest\.[a-z.]{2,6}|threads\.net)(?:\/|\\\/)(?!tr\b|sharer|share|plugins|dialog|intent)[@a-z0-9]/i

/** Noms de fichiers ou adresses typiques des banques d'images */
const STOCK: { name: string; pattern: RegExp }[] = [
  { name: 'Shutterstock', pattern: /shutterstock[_-]?\d{4,}|shutterstock\.com\/(image|shutterstock)/i },
  { name: 'iStock', pattern: /istock(photo)?[_-]\d{4,}|istockphoto\.com\/(id|photos)/i },
  { name: 'Adobe Stock', pattern: /adobestock[_-]\d{4,}|as\d\.ftcdn\.net|t\d\.ftcdn\.net/i },
  { name: 'Depositphotos', pattern: /depositphotos[_-]\d{4,}|st\d\.depositphotos\.com/i },
  { name: 'Getty Images', pattern: /gettyimages[_-]\d{4,}|media\.gettyimages\.com/i },
  { name: 'Freepik', pattern: /img\.freepik\.com|freepik[_-]\d{4,}/i },
  { name: 'Unsplash', pattern: /images\.unsplash\.com|unsplash[_-][a-z0-9]{6,}/i },
  { name: 'Pexels', pattern: /images\.pexels\.com|pexels-photo-\d+|pexels-[a-z-]+-\d{4,}/i },
  { name: 'Pixabay', pattern: /cdn\.pixabay\.com|pixabay\.com\/get\//i },
]

function metaTags(html: string): Record<string, string>[] {
  return [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => {
    const attributes: Record<string, string> = {}
    for (const [, name, double, single, bare] of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      if (name) attributes[name.toLowerCase()] = double ?? single ?? bare ?? ''
    }
    return attributes
  })
}

/** Texte visible de la page (sans scripts, styles ni balises) */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Constats sur une page d'accueil déjà lue (adresse finale et HTML) */
export function observeSite(url: string, html: string, now = new Date()): SiteObservations {
  const signals: SiteObservation[] = []
  const metas = metaTags(html)

  if (!metas.some((meta) => meta.name?.toLowerCase() === 'viewport')) {
    signals.push({ type: 'outdated_website', detail: { constat: 'pas de balise viewport (site non adapté au mobile)' } })
  }
  const description = metas.find((meta) => meta.name?.toLowerCase() === 'description')?.content?.trim() ?? ''
  if (description.length < 10) {
    signals.push({ type: 'missing_meta_description', detail: { constat: description ? 'description trop courte' : 'aucune description' } })
  }

  const words = visibleText(html).split(' ').filter((word) => /[a-zà-ÿ]{2,}/i.test(word)).length
  const readable = words >= MIN_READABLE_WORDS
  if (readable) {
    if (!VIDEO.some((pattern) => pattern.test(html))) {
      signals.push({ type: 'no_site_video', detail: { constat: 'aucune vidéo ni chaîne vidéo sur la page d’accueil' } })
    }
    const stock = STOCK.filter((bank) => bank.pattern.test(html)).map((bank) => bank.name)
    if (stock.length > 0) {
      signals.push({ type: 'stock_photos', detail: { banques: stock } })
    }
    if (!SOCIAL.test(html)) {
      signals.push({ type: 'no_social_links', detail: { constat: 'aucun lien vers un réseau social sur la page d’accueil' } })
    }
  }

  return { url, observedAt: now.toISOString(), readable, signals }
}
