#!/usr/bin/env node
// Jeton de test pour le serveur MCP de Filonea (étape 7 du plan, docs/mcp-plan.md).
//
// Se connecte à un compte (le Compte Test) avec son e-mail et son mot de passe, demandés dans le terminal : le mot
// de passe ne s'affiche pas et n'est jamais stocké. N'utilise que la clé publique du projet (jamais service_role).
//
//   node scripts/jeton-test.mjs                        → affiche le jeton (valable ≈ 1 h), pour un outil de test
//   node scripts/jeton-test.mjs --appel <adresse MCP>  → appelle le serveur MCP (initialize, tools/list, whoami)
//                                                        et affiche les réponses, sans afficher le jeton
//   option --email <adresse>                           → évite la question de l'e-mail
//
// Lit NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (variables d'environnement, sinon .env.local du
// dossier courant). Les questions s'écrivent sur la sortie d'erreur : `JETON=$(node scripts/jeton-test.mjs)` marche.

import { existsSync, readFileSync } from 'node:fs'
import readline from 'node:readline'

const PUBLIC_KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY']

function publicConfig() {
  const values = Object.fromEntries(PUBLIC_KEYS.map((key) => [key, process.env[key]]))
  if (PUBLIC_KEYS.some((key) => !values[key]) && existsSync('.env.local')) {
    // Seules ces deux valeurs publiques sont lues ; le reste du fichier est ignoré
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const match = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line)
      if (match && PUBLIC_KEYS.includes(match[1]) && !values[match[1]]) values[match[1]] = match[2].replace(/^["']|["']$/g, '')
    }
  }
  const missing = PUBLIC_KEYS.filter((key) => !values[key])
  if (missing.length > 0) throw new Error(`Variables manquantes : ${missing.join(', ')}`)
  return { url: values.NEXT_PUBLIC_SUPABASE_URL, anonKey: values.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

function option(name) {
  const index = process.argv.indexOf(name)
  return index > -1 ? process.argv[index + 1] : undefined
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: true })
    if (hidden) {
      // Rien de ce qui est tapé ne s'affiche
      rl._writeToOutput = () => {}
      process.stderr.write(question)
    }
    rl.question(hidden ? '' : question, (answer) => {
      rl.close()
      if (hidden) process.stderr.write('\n')
      resolve(answer.trim())
    })
  })
}

async function signIn({ url, anonKey }, email, password) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.access_token) throw new Error('Connexion refusée (e-mail ou mot de passe)')
  return { token: body.access_token, expiresIn: body.expires_in }
}

/** Réponse JSON-RPC, qu'elle arrive en JSON ou en flux (SSE) */
async function rpcBody(response) {
  const text = await response.text()
  if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const data = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim())
    return data.length > 0 ? JSON.parse(data[data.length - 1]) : null
  }
  return text ? JSON.parse(text) : null
}

async function callMcp(endpoint, token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-06-18',
  }
  const requests = [
    { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'jeton-test', version: '1.0.0' } } },
    { method: 'tools/list', params: {} },
    { method: 'tools/call', params: { name: 'whoami', arguments: {} } },
  ]
  for (const [index, request] of requests.entries()) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: index + 1, ...request }),
    })
    const body = await rpcBody(response)
    console.log(`\n${request.method} → ${response.status}`)
    console.log(JSON.stringify(body?.result ?? body, null, 2))
  }
}

async function main() {
  const config = publicConfig()
  const email = option('--email') || (await ask('E-mail du compte : '))
  const password = await ask('Mot de passe (ne s’affiche pas) : ', { hidden: true })
  const { token, expiresIn } = await signIn(config, email, password)

  const endpoint = option('--appel')
  if (endpoint) {
    await callMcp(endpoint, token)
    return
  }
  process.stderr.write(`Jeton valable ${Math.round((expiresIn ?? 3600) / 60)} min :\n`)
  console.log(token)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`)
  process.exit(1)
})
