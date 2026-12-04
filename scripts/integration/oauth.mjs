// Étape O1 : un VRAI jeton OAuth, émis par le serveur OAuth de la base LOCALE (supabase/config.toml,
// [auth.oauth_server]), par le parcours d'un assistant comme Claude : enregistrement automatique du client (DCR),
// demande d'autorisation avec PKCE, accord donné par la personne connectée (API de consentement, que la page
// /oauth/consent de l'étape O2 appellera), puis échange du code contre les jetons.

import { createHash, randomBytes } from 'node:crypto'

const REDIRECT_URI = 'http://localhost:9/callback'

async function readJson(response, step) {
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`OAuth local, ${step} : ${response.status} ${JSON.stringify(body)}`)
  return body
}

/** Jeton OAuth du compte connecté par `sessionToken`, pour un client enregistré à la volée. Rend { accessToken, clientId } */
export async function oauthToken({ url, anonKey }, sessionToken) {
  const auth = `${url}/auth/v1`
  const client = await readJson(
    await fetch(`${auth}/oauth/clients/register`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Assistant de test', redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' }),
    }),
    'enregistrement du client'
  )

  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const authorize = new URL(`${auth}/oauth/authorize`)
  for (const [key, value] of Object.entries({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: randomBytes(8).toString('hex'),
  })) {
    authorize.searchParams.set(key, value)
  }
  const redirect = await fetch(authorize, { headers: { apikey: anonKey }, redirect: 'manual' })
  const location = redirect.headers.get('location') ?? ''
  const authorizationId = new URL(location, 'http://localhost').searchParams.get('authorization_id')
  if (!authorizationId) throw new Error(`OAuth local, autorisation : pas d'authorization_id (${redirect.status} ${location})`)

  // Lecture de la demande par la personne connectée (ce que fera la page de consentement) : la lie à son compte
  await readJson(
    await fetch(`${auth}/oauth/authorizations/${authorizationId}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${sessionToken}` },
    }),
    'lecture de la demande'
  )
  const consent = await readJson(
    await fetch(`${auth}/oauth/authorizations/${authorizationId}/consent`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    }),
    'consentement'
  )
  const code = new URL(consent.redirect_url).searchParams.get('code')
  if (!code) throw new Error(`OAuth local, consentement : pas de code (${consent.redirect_url})`)

  const tokens = await readJson(
    await fetch(`${auth}/oauth/token`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: client.client_id,
        code_verifier: verifier,
      }),
    }),
    'échange du code'
  )
  return { accessToken: tokens.access_token, clientId: client.client_id }
}
