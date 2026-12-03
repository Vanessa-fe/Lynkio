#!/usr/bin/env node
// Jeton de test pour le serveur MCP de Filonea (étape 7 du plan, docs/mcp-plan.md).
//
// Se connecte à un compte (le Compte Test) avec son e-mail et son mot de passe, demandés dans le terminal : le mot
// de passe ne s'affiche pas et n'est jamais stocké. N'utilise que la clé publique du projet (jamais service_role).
//
//   node scripts/jeton-test.mjs                        → affiche le jeton (valable ≈ 1 h), pour un outil de test
//   node scripts/jeton-test.mjs --appel <adresse MCP>  → appelle le serveur MCP (initialize, tools/list, whoami)
//                                                        et affiche les réponses, sans afficher le jeton
//   … --appel <adresse MCP> --lectures                 → les lectures (étape 8) : 3 fiches cherchées, la première
//                                                        lue en entier, les relances des 7 prochains jours
//   … --appel <adresse MCP> --outil <nom> ['<json>']   → appelle cet outil avec ces arguments (répétable)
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

/** Outils demandés par --outil <nom> ['<arguments JSON>'], dans l'ordre */
function requestedTools() {
  const calls = []
  for (const [index, arg] of process.argv.entries()) {
    if (arg !== '--outil') continue
    const name = process.argv[index + 1]
    if (!name || name.startsWith('--')) throw new Error('--outil attend un nom d’outil')
    const raw = process.argv[index + 2]
    let args = {}
    if (raw && !raw.startsWith('--')) {
      try {
        args = JSON.parse(raw)
      } catch {
        throw new Error(`Arguments illisibles pour ${name} : il faut du JSON, entre apostrophes ('{"query":"…"}')`)
      }
    }
    calls.push({ name, arguments: args })
  }
  return calls
}

/** Client MCP minimal : une requête JSON-RPC par appel, réponse affichée (jamais le jeton) */
function mcpClient(endpoint, token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-06-18',
  }
  let id = 0
  async function request(method, params) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    })
    return { status: response.status, body: await rpcBody(response) }
  }
  return {
    async initialize() {
      const { status, body } = await request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'jeton-test', version: '1.0.0' },
      })
      console.log(`\ninitialize → ${status}`)
      console.log(JSON.stringify(body?.result?.serverInfo ?? body, null, 2))
    },
    async listTools() {
      const { status, body } = await request('tools/list', {})
      console.log(`\ntools/list → ${status}`)
      const tools = body?.result?.tools
      console.log(JSON.stringify(tools ? tools.map(({ name, annotations }) => ({ name, annotations })) : body, null, 2))
    },
    /** Appelle un outil, affiche ses données (ou son erreur) et les rend */
    async callTool(name, args = {}) {
      const { status, body } = await request('tools/call', { name, arguments: args })
      const result = body?.result
      console.log(`\n${name} ${JSON.stringify(args)} → ${status}${result?.isError ? ' (erreur de l’outil)' : ''}`)
      const shown = result?.isError ? result.content?.[0]?.text : (result?.structuredContent ?? result ?? body)
      console.log(typeof shown === 'string' ? shown : JSON.stringify(shown, null, 2))
      return result?.isError ? null : result?.structuredContent
    },
  }
}

async function callMcp(endpoint, token, tools) {
  const client = mcpClient(endpoint, token)
  await client.initialize()

  if (process.argv.includes('--lectures')) {
    await client.listTools()
    const found = await client.callTool('search_prospects', { limit: 3 })
    const first = found?.prospects?.[0]
    if (first) await client.callTool('get_prospect', { prospect_id: first.id })
    await client.callTool('list_follow_ups_due', { within_days: 7 })
    return
  }

  if (tools.length > 0) {
    for (const tool of tools) await client.callTool(tool.name, tool.arguments)
    return
  }

  await client.listTools()
  await client.callTool('whoami')
}

async function main() {
  const config = publicConfig()
  // Options lues avant le mot de passe : une erreur de saisie ne le fait pas taper pour rien
  const endpoint = option('--appel')
  const tools = requestedTools()
  const email = option('--email') || (await ask('E-mail du compte : '))
  const password = await ask('Mot de passe (ne s’affiche pas) : ', { hidden: true })
  const { token, expiresIn } = await signIn(config, email, password)

  if (endpoint) {
    await callMcp(endpoint, token, tools)
    return
  }
  process.stderr.write(`Jeton valable ${Math.round((expiresIn ?? 3600) / 60)} min :\n`)
  console.log(token)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`)
  process.exit(1)
})
