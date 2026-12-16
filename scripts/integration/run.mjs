#!/usr/bin/env node
// Tests d'intégration sur une base Supabase LOCALE, sans aucun lien avec la production : `npm run test:integration`.
//
//   1. Docker et la base locale (supabase start si besoin ; le premier démarrage télécharge les images) ;
//   2. remise à zéro de la base locale : toutes les migrations, puis supabase/seed.sql (qui coupe tout appel vers la
//      production) ;
//   3. Next (next dev) sur le port 3100, branché sur la base locale à travers un relais local qui retarde chaque
//      échange (INTEGRATION_LATENCY_MS, 60 ms par défaut), pour que les appels se chevauchent comme en ligne. Toutes les variables des fichiers .env* sont
//      vidées pour ce serveur, sauf l'adresse et la clé publique de la base locale : rien ne peut joindre la
//      production. Les jetons de la base locale seraient de toute façon refusés (401) par un serveur branché ailleurs ;
//   4. comptes A et B créés par l'inscription de la base locale (scripts/integration/prepare.mjs) ;
//   5. test d'isolation du serveur MCP : 40 appels entrelacés et simultanés, chaque compte ne voit que lui-même et sa
//      fiche ; puis chaque compte ne voit que ses propres lignes du journal des appels ;
//   5 bis. compte C en essai expiré (expiré par une requête sur la base LOCALE) : connexion et liste des outils
//      permises, outils refusés avec le message de l'app, journal « account_inactive » (E8) ;
//   5 ter. compte D et un VRAI jeton OAuth du serveur OAuth local (étape O1) : outils MCP permis, tout le reste
//      refusé (base, fonctions Edge locales, cookie de l'app, API Auth) ; puis supabase/tests/oauth_hardening.sql ;
//   5 quater. comptes E et F (étape O2) : page /oauth/consent, Assistants connectés, déconnexion immédiate (00112) ;
//      puis supabase/tests/mcp_call_gate.sql et mcp_session_active.sql ; puis supabase/tests/trial_codes.sql et brevo_campaign_list.sql ;
//   6. arrêt de Next. Code de sortie 0 si tout passe. La base locale reste démarrée (npx supabase stop pour l'arrêter).
//
// Prérequis : Docker Desktop démarré ; aucun autre « next dev » dans ce dossier ; ports 3100 et 54321-54324 libres.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkIsolation, rpcBody } from '../mcp-client.mjs'
import {
  dockerIsRunning,
  ensureStarted,
  localQuery,
  localQueryFile,
  localSupabase,
  resetLocalDatabase,
  restartEdgeRuntime,
  waitForApi,
} from './local-supabase.mjs'
import { startLatencyProxy } from './latency-proxy.mjs'
import { countOwnCallLog, ownCallLog, prepareAccount, prepareAccounts } from './prepare.mjs'
import { checkOAuth } from './oauth-checks.mjs'
import { checkConsent } from './consent-checks.mjs'
import { checkResourceMetadata } from './metadata-checks.mjs'

const ROOT = new URL('../../', import.meta.url).pathname
const PORT = 3100
const MCP_URL = `http://localhost:${PORT}/api/mcp`
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local']
// Retard ajouté à chaque échange entre Next et la base locale, comme face à la base en ligne (0 : aucun)
const LATENCY_MS = Number(process.env.INTEGRATION_LATENCY_MS ?? 60)
const PROXY_PORT = 54331

/** Variables des fichiers .env* : seulement leurs noms, pour les vider dans le serveur de test */
function envFileKeys() {
  const keys = new Set()
  for (const file of ENV_FILES) {
    const path = join(ROOT, file)
    if (!existsSync(path)) continue
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)
      if (match) keys.add(match[1])
    }
  }
  return keys
}

/** Next branché sur la base locale ; toute autre variable des fichiers .env* est vidée (Next ne remplace pas une variable déjà définie) */
function startNext(local, apiUrl) {
  const env = { ...process.env }
  for (const key of envFileKeys()) env[key] = ''
  Object.assign(env, {
    NEXT_PUBLIC_SUPABASE_URL: apiUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: local.anonKey,
    NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
    NEXT_TELEMETRY_DISABLED: '1',
  })
  const child = spawn('npx', ['next', 'dev', '-p', String(PORT)], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  return { child, output: () => output }
}

function stopNext(next) {
  if (!next || next.child.exitCode !== null) return
  try {
    process.kill(-next.child.pid, 'SIGTERM')
  } catch {
    next.child.kill('SIGTERM')
  }
}

/** Le serveur répond-il ? (sans jeton : 401 attendu) */
async function waitForServer(next, timeoutMs = 180_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (next.child.exitCode !== null) throw new Error(`next dev s'est arrêté :\n${next.output().slice(-2000)}`)
    try {
      const response = await fetch(MCP_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (response.status === 401) return
    } catch {
      // pas encore prêt
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`next dev ne répond pas après ${timeoutMs / 1000} s :\n${next.output().slice(-2000)}`)
}

/**
 * Le journal est écrit APRÈS la réponse (after de Next, 00110) : on relit jusqu'à ce que la condition soit remplie,
 * 5 s au plus, puis on rend la dernière lecture (l'échec est alors signalé par l'appelant).
 */
async function settledLog(read, done, timeoutMs = 5_000) {
  const started = Date.now()
  let value = await read()
  while (!done(value) && Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    value = await read()
  }
  return value
}

async function main() {
  if (!dockerIsRunning()) throw new Error('Docker ne répond pas : démarre Docker Desktop, puis relance npm run test:integration')
  ensureStarted()
  resetLocalDatabase()
  restartEdgeRuntime()
  const local = localSupabase()
  if (!local) throw new Error('Base locale introuvable après le démarrage (supabase status)')
  console.log(`\nBase locale : ${local.url}`)
  await waitForApi(local)

  let next = null
  let proxy = null
  try {
    let apiUrl = local.url
    if (LATENCY_MS > 0) {
      proxy = await startLatencyProxy({ listenPort: PROXY_PORT, targetPort: Number(new URL(local.url).port), delayMs: LATENCY_MS })
      apiUrl = `http://127.0.0.1:${PROXY_PORT}`
      console.log(`Relais local : ${LATENCY_MS} ms de retard par échange entre Next et la base, comme en ligne`)
    }
    console.log(`Démarrage de Next sur le port ${PORT}, branché sur la base locale…`)
    next = startNext(local, apiUrl)
    await waitForServer(next)

    const accounts = await prepareAccounts(local)
    const isolation = await checkIsolation(MCP_URL, accounts)

    // Journal des appels : chaque compte ne voit que ses lignes (1 whoami + 1 fiche + 20 appels entrelacés = 22)
    const expected = 2 + isolation.total / accounts.length
    const logProblems = []
    for (const account of accounts) {
      const seen = await settledLog(() => countOwnCallLog(local, account.token), (count) => count >= expected)
      console.log(`Journal vu par ${account.label} : ${seen} ligne(s) (attendu : ${expected})`)
      if (seen !== expected) logProblems.push(account.label)
    }

    const inactive = await checkInactiveAccount(local)
    const oauth = await checkOAuth(local, { mcpUrl: MCP_URL, appUrl: `http://localhost:${PORT}`, appApiUrl: apiUrl })
    const oauthSql = runSqlTest('supabase/tests/oauth_hardening.sql', 'Jetons OAuth : tous les tests passent')
    const consent = await checkConsent(local, { mcpUrl: MCP_URL, appUrl: `http://localhost:${PORT}`, appApiUrl: apiUrl })
    const gateSql = runSqlTest('supabase/tests/mcp_call_gate.sql', 'Contrôle MCP : tous les tests passent')
    const sessionSql = runSqlTest('supabase/tests/mcp_session_active.sql', 'Session MCP : tous les tests passent')
    const trialCodesSql = runSqlTest('supabase/tests/trial_codes.sql', "Codes d'essai : tous les tests passent")
    const brevoListSql = runSqlTest('supabase/tests/brevo_campaign_list.sql', 'Liste Brevo de campagne : tous les tests passent')
    const metadata = await checkResourceMetadata(local, { mcpUrl: MCP_URL, appUrl: `http://localhost:${PORT}`, appApiUrl: apiUrl })

    const ok = isolation.ok && logProblems.length === 0 && inactive && oauth && oauthSql && consent && gateSql && sessionSql && trialCodesSql && brevoListSql && metadata
    console.log(ok ? '\nTests d’intégration : OK' : '\nTests d’intégration : ÉCHEC')
    process.exitCode = ok ? 0 : 1
  } catch (error) {
    if (next) printServerErrors(next)
    throw error
  } finally {
    stopNext(next)
    proxy?.close()
  }
}

// Même texte que NO_ACCESS_MESSAGE (src/lib/billing.ts), que le serveur MCP renvoie à un compte sans accès
const NO_ACCESS = 'Votre essai gratuit est terminé : choisissez une offre dans Paramètres > Abonnement.'

/** Statut HTTP et message JSON-RPC d'une requête MCP brute */
async function rawMcp(token, method, params) {
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return { status: response.status, body: await rpcBody(response) }
}

/**
 * E8 : compte en essai expiré (préparé en local : seule la base locale est modifiée). La connexion et la liste des
 * outils restent permises ; chaque outil est refusé avec le message de l'app, journalisé « account_inactive ».
 */
async function checkInactiveAccount(local) {
  const account = await prepareAccount(local, 'C (essai expiré)', 'inactif-c@filonea.test')
  localQuery(
    `UPDATE public.billing SET trial_ends_at = now() - interval '1 day' WHERE user_id = (SELECT id FROM auth.users WHERE email = '${account.email}') AND NOT exempt AND status IS NULL`
  )
  const initialize = await rawMcp(account.token, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test-integration', version: '1.0.0' },
  })
  const list = await rawMcp(account.token, 'tools/list', {})
  const calls = await Promise.all(['whoami', 'search_prospects'].map((name) => rawMcp(account.token, 'tools/call', { name, arguments: {} })))
  const log = await settledLog(() => ownCallLog(local, account.token), (rows) => rows.length >= 2)

  const problems = []
  if (initialize.status !== 200 || !initialize.body?.result) problems.push(`connexion : ${initialize.status}`)
  if (list.status !== 200 || !(list.body?.result?.tools?.length > 0)) problems.push(`liste des outils : ${list.status}`)
  for (const call of calls) {
    const result = call.body?.result
    if (!result?.isError || result.content?.[0]?.text !== NO_ACCESS) problems.push(`outil non refusé : ${JSON.stringify(result)}`)
  }
  if (log.length !== 2 || log.some((row) => row.ok || row.error_code !== 'account_inactive')) {
    problems.push(`journal : ${JSON.stringify(log)}`)
  }
  console.log(
    problems.length === 0
      ? `\nCompte en essai expiré : OK. Connexion et liste permises ; outils refusés (« ${NO_ACCESS} ») ; journal « account_inactive ».`
      : `\nCompte en essai expiré : ÉCHEC\n- ${problems.join('\n- ')}`
  )
  return problems.length === 0
}

/** Test SQL lancé sur la base LOCALE (transaction annulée) : réussi si sa dernière ligne attendue apparaît */
function runSqlTest(file, success) {
  let output = ''
  try {
    output = localQueryFile(join(ROOT, file))
  } catch (error) {
    output = error instanceof Error ? error.message : String(error)
  }
  const ok = output.includes(success)
  console.log(ok ? `\nTest SQL ${file} : OK` : `\nTest SQL ${file} : ÉCHEC\n${output.slice(-1500)}`)
  return ok
}

/** Erreurs écrites par le serveur Next pendant le test (pour comprendre un échec) */
function printServerErrors(next) {
  const errors = next.output().split('\n').filter((line) => /error|erreur|exception/i.test(line))
  if (errors.length > 0) console.error(`\nErreurs du serveur Next :\n${errors.slice(-20).join('\n')}`)
}

main().catch((error) => {
  console.error(`\n${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
