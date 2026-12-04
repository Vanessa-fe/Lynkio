// Base Supabase LOCALE (Docker, `supabase start`) pour les tests d'intégration : démarrage, remise à zéro, adresse et
// clé publique. Tout ce fichier refuse de travailler avec autre chose qu'une base locale : jamais de --linked, et
// l'adresse lue doit être 127.0.0.1 ou localhost.

import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const ROOT = new URL('../../', import.meta.url).pathname
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function supabase(args, { capture = false } = {}) {
  return spawnSync('npx', ['supabase', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
}

/** Docker répond-il ? (supabase start en a besoin) */
export function dockerIsRunning() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** Adresse de l'API et clé publique de la base locale ; erreur si l'adresse n'est pas locale */
export function localSupabase() {
  const status = supabase(['status', '-o', 'env'], { capture: true })
  if (status.status !== 0) return null
  const values = Object.fromEntries(
    status.stdout
      .split('\n')
      .map((line) => /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim()))
      .filter(Boolean)
      .map((match) => [match[1], match[2]])
  )
  const url = values.API_URL
  const anonKey = values.ANON_KEY
  if (!url || !anonKey) return null
  const host = new URL(url).hostname
  if (!LOCAL_HOSTS.has(host) && !LOCAL_HOSTS.has(`[${host}]`)) {
    throw new Error(`Refus : la base n'est pas locale (${host})`)
  }
  return { url, anonKey }
}

/** Démarre la base locale si elle ne tourne pas (le premier démarrage télécharge les images Docker) */
export function ensureStarted() {
  if (localSupabase()) return
  console.log('Démarrage de la base Supabase locale (supabase start)…')
  const started = supabase(['start'])
  if (started.status !== 0) throw new Error('supabase start a échoué')
}

/**
 * Après une remise à zéro, la base locale redémarre ses services : l'API répond 503 (« schema cache ») tant qu'elle n'a
 * pas relu la structure des tables. On attend qu'elle réponde normalement.
 */
export async function waitForApi({ url, anonKey }, timeoutMs = 90_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${url}/rest/v1/pipeline_stages?select=id&limit=1`, { headers: { apikey: anonKey } })
      if (response.ok) return
    } catch {
      // services pas encore relancés
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`L'API de la base locale ne répond pas après ${timeoutMs / 1000} s`)
}

/** Requête SQL sur la base locale seulement (--local) : préparation de données de test impossibles par l'API */
export function localQuery(sql) {
  const result = supabase(['db', 'query', '--local', sql], { capture: true })
  if (result.status !== 0) throw new Error(`Requête locale refusée : ${result.stderr || result.stdout}`)
  return result.stdout
}

/**
 * Fichier SQL de plusieurs instructions lancé sur la base locale par psql dans son conteneur (supabase db query
 * n'accepte qu'une instruction). Sortie texte ; arrêt à la première erreur.
 */
export function localQueryFile(path) {
  const container = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split('\n')[0]
    ?.trim()
  if (!container) throw new Error('Conteneur de la base locale introuvable')
  const result = spawnSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'], {
    input: readFileSync(path),
    encoding: 'utf8',
  })
  if (result.status !== 0) throw new Error(`Fichier SQL en échec : ${result.stderr || result.stdout}`)
  return result.stdout
}

/**
 * Fonctions Edge locales relancées : le serveur local garde en mémoire une version déjà chargée d'une fonction ; on
 * teste ainsi le code du dossier tel qu'il est (vu le 4/12 : une garde retirée restait active jusqu'au redémarrage).
 */
export function restartEdgeRuntime() {
  const container = execFileSync('docker', ['ps', '--filter', 'name=supabase_edge_runtime_', '--format', '{{.Names}}'], {
    encoding: 'utf8',
  })
    .split('\n')[0]
    ?.trim()
  if (!container) throw new Error('Serveur local des fonctions Edge introuvable')
  execFileSync('docker', ['restart', container], { stdio: 'ignore' })
}

/** Base locale vide, toutes les migrations, puis supabase/seed.sql (qui coupe tout appel vers la production) */
export function resetLocalDatabase() {
  console.log('Remise à zéro de la base locale (migrations + seed)…')
  const reset = supabase(['db', 'reset', '--local'])
  if (reset.status !== 0) throw new Error('supabase db reset --local a échoué')
}
