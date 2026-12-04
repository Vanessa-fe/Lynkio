// Base Supabase LOCALE (Docker, `supabase start`) pour les tests d'intégration : démarrage, remise à zéro, adresse et
// clé publique. Tout ce fichier refuse de travailler avec autre chose qu'une base locale : jamais de --linked, et
// l'adresse lue doit être 127.0.0.1 ou localhost.

import { execFileSync, spawnSync } from 'node:child_process'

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

/** Base locale vide, toutes les migrations, puis supabase/seed.sql (qui coupe tout appel vers la production) */
export function resetLocalDatabase() {
  console.log('Remise à zéro de la base locale (migrations + seed)…')
  const reset = supabase(['db', 'reset', '--local'])
  if (reset.status !== 0) throw new Error('supabase db reset --local a échoué')
}
