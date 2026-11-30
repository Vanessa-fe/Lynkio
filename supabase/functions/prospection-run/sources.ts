// Sources de données officielles et gratuites, sans clé d'API.
//
// - BODACC (bulletin officiel) : chaque immatriculation y est publiée, avec le
//   SIREN, le département et l'activité déclarée. C'est lui qui répond à
//   « quelles entreprises viennent d'être créées ? ».
// - API Recherche d'entreprises : complète avec le code NAF, la tranche
//   d'effectif et les dirigeants. Elle ne sait pas filtrer par date de création,
//   d'où l'usage combiné des deux.

const BODACC_URL =
  'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records'
const RECHERCHE_ENTREPRISES_URL = 'https://recherche-entreprises.api.gouv.fr/search'

// L'API Recherche d'entreprises accepte au plus 7 requêtes par seconde
const RECHERCHE_ENTREPRISES_DELAY_MS = 200
const REQUEST_TIMEOUT_MS = 15_000

export const BODACC_PAGE_SIZE = 100

type BodaccAddress = {
  codePostal?: string
  ville?: string
}

export type BodaccLegalEntity = {
  typePersonne?: string
  denomination?: string
  formeJuridique?: string
  capital?: { montantCapital?: string; devise?: string }
  adresseSiegeSocial?: BodaccAddress
}

export type BodaccCreation = {
  id: string
  dateparution: string
  numerodepartement: string
  registre: string[] | null
  commercant: string | null
  ville: string | null
  cp: string | null
  url_complete: string | null
  listepersonnes: string | null
  listeetablissements: string | null
  acte: string | null
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null
  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

// Les champs JSON du BODACC contiennent un objet, ou une liste s'il y en a plusieurs
function asList<T>(value: T | T[] | undefined): T[] {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

export function bodaccLegalEntity(record: BodaccCreation): BodaccLegalEntity | null {
  const parsed = parseJson<{ personne?: BodaccLegalEntity | BodaccLegalEntity[] }>(record.listepersonnes)
  return asList(parsed?.personne).find((person) => person.typePersonne === 'pm') ?? null
}

export function bodaccActivity(record: BodaccCreation): string | null {
  const parsed = parseJson<{ etablissement?: { activite?: string } | { activite?: string }[] }>(
    record.listeetablissements
  )
  const activities = asList(parsed?.etablissement)
    .map((establishment) => establishment.activite?.trim())
    .filter((activity): activity is string => !!activity)
  return activities.length > 0 ? activities.join(' / ') : null
}

export function bodaccActivityStart(record: BodaccCreation): string | null {
  const parsed = parseJson<{ dateCommencementActivite?: string }>(record.acte)
  const date = parsed?.dateCommencementActivite
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

export function bodaccSiren(record: BodaccCreation): string | null {
  const siren = record.registre?.[0]?.replace(/\s/g, '')
  return siren && /^\d{9}$/.test(siren) ? siren : null
}

/**
 * Créations de sociétés (personnes morales) publiées depuis `since` dans les
 * départements donnés, de la plus récente à la plus ancienne.
 */
export async function fetchBodaccCreations(
  departments: string[],
  since: string,
  offset: number
): Promise<{ total: number; records: BodaccCreation[] }> {
  const departmentList = departments.map((code) => `"${code}"`).join(',')
  const where = [
    'familleavis="creation"',
    `numerodepartement in (${departmentList})`,
    `dateparution >= date'${since}'`,
    // Les entrepreneurs individuels (personnes physiques) sont écartés
    'listepersonnes like "%\\"typePersonne\\": \\"pm\\"%"',
  ].join(' and ')

  const params = new URLSearchParams({
    where,
    order_by: 'dateparution desc, id desc',
    limit: String(BODACC_PAGE_SIZE),
    offset: String(offset),
    select:
      'id,dateparution,numerodepartement,registre,commercant,ville,cp,url_complete,listepersonnes,listeetablissements,acte',
  })

  const response = await fetch(`${BODACC_URL}?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`BODACC indisponible (HTTP ${response.status})`)
  }

  const body = (await response.json()) as { total_count: number; results: BodaccCreation[] }
  return { total: body.total_count, records: body.results ?? [] }
}

/**
 * Ventes et cessions publiées depuis `since` dans les départements donnés (reprises de commerces),
 * de la plus récente à la plus ancienne. Le tri entre achat, apport et fusion est fait par l'appelant.
 */
export async function fetchBodaccSales(
  departments: string[],
  since: string,
  offset: number
): Promise<{ total: number; records: BodaccCreation[] }> {
  const departmentList = departments.map((code) => `"${code}"`).join(',')
  const params = new URLSearchParams({
    where: ['familleavis="vente"', `numerodepartement in (${departmentList})`, `dateparution >= date'${since}'`].join(' and '),
    order_by: 'dateparution desc, id desc',
    limit: String(BODACC_PAGE_SIZE),
    offset: String(offset),
    select: 'id,dateparution,numerodepartement,registre,commercant,ville,cp,url_complete,listepersonnes,listeetablissements,acte',
  })
  const response = await fetch(`${BODACC_URL}?${params}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`BODACC indisponible (HTTP ${response.status})`)
  const body = (await response.json()) as { total_count: number; results: BodaccCreation[] }
  return { total: body.total_count, records: body.results ?? [] }
}

export type CompanyDirector = {
  nom?: string
  prenoms?: string
  qualite?: string
  type_dirigeant?: string
}

export type RegistryCompany = {
  siren: string
  nom_complet: string
  nom_raison_sociale: string | null
  sigle: string | null
  date_creation: string | null
  activite_principale: string | null
  section_activite_principale: string | null
  tranche_effectif_salarie: string | null
  // Catégorie juridique INSEE : 1000 = entrepreneur individuel, 5499 = SARL…
  nature_juridique?: string | null
  etat_administratif: string | null
  // INSEE : PME (dont TPE), ETI, GE
  categorie_entreprise?: string | null
  // O : diffusible ; P : diffusion partielle (personne ayant demandé à ne pas apparaître)
  statut_diffusion?: string | null
  // L'entreprise s'oppose à l'utilisation de ses données à des fins de prospection commerciale
  opposition_diffusion_commerciale?: boolean | null
  dirigeants: CompanyDirector[]
  // Comptes publiés, par année : { "2024": { ca, resultat_net } } (0 ou null si confidentiels)
  finances?: Record<string, { ca?: number | null; resultat_net?: number | null }> | null
  siege?: {
    siret?: string | null
    code_postal?: string | null
    libelle_commune?: string | null
    nom_commercial?: string | null
    liste_enseignes?: string[] | null
  }
}

type RegistrySearchBody = { results?: RegistryCompany[]; total_results?: number; total_pages?: number }

async function searchRegistryRaw(params: Record<string, string>): Promise<RegistrySearchBody> {
  const url = `${RECHERCHE_ENTREPRISES_URL}?${new URLSearchParams(params)}`

  for (let attempt = 0; attempt < 2; attempt++) {
    await sleep(RECHERCHE_ENTREPRISES_DELAY_MS * (attempt + 1))

    let response: Response
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    } catch (error) {
      // Coupure réseau passagère : un seul nouvel essai
      if (attempt === 0) continue
      throw error
    }

    if (response.status === 429) {
      // Limite de débit : on patiente une seconde avant l'unique nouvel essai
      await sleep(1000)
      continue
    }

    if (!response.ok) {
      throw new Error(`API Recherche d'entreprises indisponible (HTTP ${response.status})`)
    }

    return (await response.json()) as RegistrySearchBody
  }

  return {}
}

/**
 * Annonces « Modifications diverses » et immatriculations (transfert de siège) d'une entreprise,
 * publiées depuis `since`, de la plus récente à la plus ancienne.
 */
export type BodaccChange = {
  id: string
  dateparution: string
  familleavis: string
  url_complete: string | null
  modificationsgenerales: string | null
  acte: string | null
  listepersonnes: string | null
  listeetablissements: string | null
}

export async function fetchBodaccChanges(siren: string, since: string): Promise<BodaccChange[]> {
  const params = new URLSearchParams({
    where: [`registre="${siren}"`, 'familleavis in ("modification","immatriculation","vente")', `dateparution >= date'${since}'`].join(' and '),
    order_by: 'dateparution desc, id desc',
    limit: '20',
    select: 'id,dateparution,familleavis,url_complete,modificationsgenerales,acte,listepersonnes,listeetablissements',
  })
  const response = await fetch(`${BODACC_URL}?${params}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`BODACC indisponible (HTTP ${response.status})`)
  const body = (await response.json()) as { results?: BodaccChange[] }
  return body.results ?? []
}

export type RegistryEstablishment = {
  siret: string
  date_creation: string | null
  est_siege: boolean | null
  etat_administratif: string | null
  libelle_commune: string | null
  liste_enseignes?: string[] | null
  nom_commercial?: string | null
}

/**
 * Établissements d'une entreprise d'après le registre. L'API ne les liste pas pour une recherche par
 * SIREN : on cherche par nom, puis on garde le résultat qui a le bon SIREN (rien sinon).
 */
export async function fetchRegistryEstablishments(
  siren: string,
  name: string
): Promise<{ company: RegistryCompany; establishments: RegistryEstablishment[] } | null> {
  const body = await searchRegistryRaw({ q: name, per_page: '10', limite_matching_etablissements: '100' })
  const company = (body.results ?? []).find((result) => result.siren === siren) as
    | (RegistryCompany & { matching_etablissements?: RegistryEstablishment[] })
    | undefined
  if (!company) return null
  return { company, establishments: company.matching_etablissements ?? [] }
}

const BOAMP_URL = 'https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records'

export type BoampAward = {
  idweb: string
  dateparution: string
  objet: string | null
  nomacheteur: string | null
  titulaire: string[] | null
  url_avis: string | null
}

/** Avis d'attribution (résultats de marché) du BOAMP qui citent ce SIRET, depuis `since` */
export async function fetchBoampAwards(siret: string, since: string): Promise<BoampAward[]> {
  const params = new URLSearchParams({
    where: [`search(donnees, "${siret}")`, 'nature="ATTRIBUTION"', `dateparution >= date'${since}'`].join(' and '),
    order_by: 'dateparution desc',
    limit: '10',
    select: 'idweb,dateparution,objet,nomacheteur,titulaire,url_avis',
  })
  const response = await fetch(`${BOAMP_URL}?${params}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`BOAMP indisponible (HTTP ${response.status})`)
  const body = (await response.json()) as { results?: BoampAward[] }
  return body.results ?? []
}

async function searchRegistry(params: Record<string, string>): Promise<RegistryCompany[]> {
  return (await searchRegistryRaw(params)).results ?? []
}

// L'API ne renvoie jamais plus de 10 000 résultats (page × par page), 25 au plus par page
export const PROFILE_PAGE_SIZE = 25
export const PROFILE_MAX_PAGE = 10_000 / PROFILE_PAGE_SIZE

export type ProfileQuery = {
  nafCodes: string[]
  departments: string[]
  // Tranches d'effectif INSEE acceptées (01, 02… 31)
  headcountCodes: string[]
  // Catégorie INSEE (PME, ETI, GE) ; vide = toutes
  categories: string[]
}

/**
 * Entreprises actives correspondant à un profil (activité, département, effectif), une page à la fois.
 * Le département porte sur les établissements : l'appelant vérifie ensuite où est le siège.
 */
export async function searchRegistryByProfile(
  query: ProfileQuery,
  page: number
): Promise<{ results: RegistryCompany[]; totalPages: number; total: number }> {
  const params: Record<string, string> = {
    activite_principale: query.nafCodes.join(','),
    departement: query.departments.join(','),
    etat_administratif: 'A',
    per_page: String(PROFILE_PAGE_SIZE),
    page: String(page),
  }
  if (query.headcountCodes.length > 0) params.tranche_effectif_salarie = query.headcountCodes.join(',')
  if (query.categories.length > 0) params.categorie_entreprise = query.categories.join(',')

  const body = await searchRegistryRaw(params)
  return {
    results: body.results ?? [],
    totalPages: Math.min(body.total_pages ?? 0, PROFILE_MAX_PAGE),
    total: body.total_results ?? 0,
  }
}

/**
 * Fiche d'une entreprise par son SIREN, ou null si elle n'est pas (encore) référencée
 */
export async function fetchRegistryCompany(siren: string): Promise<RegistryCompany | null> {
  const results = await searchRegistry({ q: siren, per_page: '1' })
  return results.find((company) => company.siren === siren) ?? null
}

/**
 * Entreprises actives dont un établissement est dans le département, pour un nom donné.
 * Le rapprochement final (même nom ?) est fait par l'appelant.
 */
export async function searchRegistryByName(name: string, department: string | null): Promise<RegistryCompany[]> {
  const params: Record<string, string> = { q: name, per_page: '5', etat_administratif: 'A' }
  if (department) params.departement = department
  return await searchRegistry(params)
}
