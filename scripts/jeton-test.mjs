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
//   … --appel <adresse MCP> --isolation                → deux comptes (A puis B), appels entrelacés et simultanés :
//                                                        chacun ne doit voir que ses fiches (étape 10)
//   option --email <adresse>                           → évite la question de l'e-mail
//
// Lit NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (variables d'environnement, sinon .env.local du
// dossier courant). Les questions s'écrivent sur la sortie d'erreur : `JETON=$(node scripts/jeton-test.mjs)` marche.

import { existsSync, readFileSync } from 'node:fs'
import readline from 'node:readline'
import { checkIsolation, mcpClient, signIn } from './mcp-client.mjs'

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

  if (process.argv.includes('--isolation')) {
    if (!endpoint) throw new Error('--isolation demande --appel <adresse MCP>')
    const accounts = []
    for (const label of ['A', 'B']) {
      const accountEmail = await ask(`E-mail du compte ${label} : `)
      const accountPassword = await ask(`Mot de passe du compte ${label} (ne s’affiche pas) : `, { hidden: true })
      accounts.push({ label, token: (await signIn(config, accountEmail, accountPassword)).token })
    }
    const { ok } = await checkIsolation(endpoint, accounts)
    console.log('Fiches « Essai isolation A » et « Essai isolation B » à supprimer après le test.')
    if (!ok) process.exitCode = 1
    return
  }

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
