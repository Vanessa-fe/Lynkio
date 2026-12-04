// Comptes de test de la base LOCALE : A et B, créés par l'inscription de la base locale (comme dans l'app ; la
// confirmation d'e-mail est coupée en local, supabase/config.toml), avec un mot de passe tiré au hasard et jamais
// affiché. Les jetons viennent de cette base locale. Aucune clé service_role.

import { randomBytes } from 'node:crypto'
import { signIn } from '../mcp-client.mjs'

async function signUp({ url, anonKey }, email, password) {
  const response = await fetch(`${url}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`Inscription locale refusée pour ${email} (${response.status})`)
  return body.access_token ?? null
}

/** Fin d'inscription, comme l'app (actions/user-profile.ts) : étapes, sources et premier profil de client idéal */
async function initializeDefaults({ url, anonKey }, token) {
  const response = await fetch(`${url}/rest/v1/rpc/initialize_prospection_defaults`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!response.ok) throw new Error(`Préparation du compte refusée (${response.status} : ${await response.text()})`)
}

/** Un compte neuf de la base locale (inscription, puis fin d'inscription comme l'app), avec son jeton */
export async function prepareAccount(local, label, email) {
  const password = `${randomBytes(18).toString('base64url')}!9a`
  const token = (await signUp(local, email, password)) ?? (await signIn(local, email, password)).token
  await initializeDefaults(local, token)
  console.log(`Compte ${label} prêt (${email})`)
  return { label, email, token }
}

/** Comptes A et B neufs (la base vient d'être remise à zéro), avec leur jeton */
export async function prepareAccounts(local) {
  const accounts = []
  for (const label of ['A', 'B']) accounts.push(await prepareAccount(local, label, `isolation-${label.toLowerCase()}@filonea.test`))
  return accounts
}

/** Lignes du journal des appels MCP qu'un compte voit (RLS : les siennes seulement) */
export async function ownCallLog({ url, anonKey }, token) {
  const response = await fetch(`${url}/rest/v1/mcp_tool_calls?select=tool,ok,error_code&order=id`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  })
  return response.ok ? response.json() : []
}

/** Nombre de lignes du journal des appels MCP qu'un compte voit (RLS : les siennes seulement) */
export async function countOwnCallLog({ url, anonKey }, token) {
  const response = await fetch(`${url}/rest/v1/mcp_tool_calls?select=id`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Prefer: 'count=exact', Range: '0-0' },
  })
  const range = response.headers.get('content-range') ?? ''
  return Number(range.split('/')[1] ?? Number.NaN)
}
