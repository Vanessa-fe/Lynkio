// Étape O1 : un VRAI jeton OAuth, émis par le serveur OAuth de la base LOCALE (supabase/config.toml,
// [auth.oauth_server]), par le parcours d'un assistant comme Claude : enregistrement automatique du client (DCR),
// demande d'autorisation avec PKCE, accord donné par la personne connectée (API de consentement, que la page
// /oauth/consent de l'étape O2 appellera), puis échange du code contre les jetons.

import { createHash, randomBytes } from 'node:crypto'

export const REDIRECT_URI = 'http://localhost:9/callback'

async function readJson(response, step) {
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`OAuth local, ${step} : ${response.status} ${JSON.stringify(body)}`)
  return body
}

/** Enregistrement automatique d'un client (DCR), comme le fait Claude : rend { client_id, … } */
export async function registerClient({ url, anonKey }, name = 'Assistant de test') {
  return readJson(
    await fetch(`${url}/auth/v1/oauth/clients/register`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' }),
    }),
    'enregistrement du client'
  )
}

/**
 * Demande d'autorisation avec PKCE. Rend { authorizationId, verifier } quand Supabase renvoie vers la page de
 * consentement, ou { location } (adresse complète) sinon.
 */
export async function startAuthorization({ url, anonKey }, clientId) {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const authorize = new URL(`${url}/auth/v1/oauth/authorize`)
  for (const [key, value] of Object.entries({
    response_type: 'code',
    client_id: clientId,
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
  return { authorizationId, verifier, location }
}

/** Lecture de la demande par la personne connectée (ce que fait la page de consentement) : la lie à son compte */
export async function readAuthorization({ url, anonKey }, sessionToken, authorizationId) {
  return readJson(
    await fetch(`${url}/auth/v1/oauth/authorizations/${authorizationId}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${sessionToken}` },
    }),
    'lecture de la demande'
  )
}

/** Accord ou refus par l'API de consentement (ce que font les boutons de la page) : rend redirect_url */
export async function decide({ url, anonKey }, sessionToken, authorizationId, action = 'approve') {
  const consent = await readJson(
    await fetch(`${url}/auth/v1/oauth/authorizations/${authorizationId}/consent`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }),
    'consentement'
  )
  return consent.redirect_url
}

/** Échange du code contre les jetons : { access_token, refresh_token, … } */
export async function exchangeCode({ url, anonKey }, clientId, redirectUrl, verifier) {
  const code = new URL(redirectUrl).searchParams.get('code')
  if (!code) throw new Error(`OAuth local, consentement : pas de code (${redirectUrl})`)
  return readJson(
    await fetch(`${url}/auth/v1/oauth/token`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, client_id: clientId, code_verifier: verifier }),
    }),
    'échange du code'
  )
}

/** Retrait de l'accord d'un client (ce que fait « Déconnecter » dans « Assistants connectés ») : le statut HTTP */
export async function revoke({ url, anonKey }, sessionToken, clientId) {
  const response = await fetch(`${url}/auth/v1/user/oauth/grants?client_id=${clientId}`, {
    method: 'DELETE',
    headers: { apikey: anonKey, Authorization: `Bearer ${sessionToken}` },
  })
  return response.status
}

/** Nouveau jeton à partir du jeton de rafraîchissement : { status, body } (sans lever d'erreur) */
export async function refresh({ url, anonKey }, clientId, refreshToken) {
  const response = await fetch(`${url}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId }),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

/** Jeton OAuth du compte connecté par `sessionToken`, pour un client enregistré à la volée : { accessToken, refreshToken, clientId } */
export async function oauthToken(local, sessionToken, name) {
  const client = await registerClient(local, name)
  const { authorizationId, verifier } = await startAuthorization(local, client.client_id)
  await readAuthorization(local, sessionToken, authorizationId)
  const redirectUrl = await decide(local, sessionToken, authorizationId, 'approve')
  const tokens = await exchangeCode(local, client.client_id, redirectUrl, verifier)
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, clientId: client.client_id }
}
