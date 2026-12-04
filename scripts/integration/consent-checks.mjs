// Étape O2 : page de consentement /oauth/consent, « Assistants connectés » et déconnexion immédiate (00112), sur la
// base locale avec son vrai serveur OAuth. Cas de test : docs/mcp-plan.md, « O2 — Plan détaillé ». Les boutons de
// la page (server actions) sont cliqués dans le navigateur ; ici, la décision passe par la même API de Supabase.

import { mcpClient } from '../mcp-client.mjs'
import { localQuery } from './local-supabase.mjs'
import {
  decide,
  exchangeCode,
  oauthToken,
  readAuthorization,
  refresh,
  REDIRECT_URI,
  registerClient,
  startAuthorization,
} from './oauth.mjs'
import { rest, sessionCookie } from './oauth-checks.mjs'
import { prepareAccount } from './prepare.mjs'

const INVALID = 'Demande plus valable'

/** Page de l'app avec un cookie : { status, location, html } */
async function page(appUrl, path, cookie) {
  const response = await fetch(`${appUrl}${path}`, { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' })
  return { status: response.status, location: response.headers.get('location') ?? '', html: await response.text() }
}

/** Assistants autorisés vus par l'API (ce que lit « Assistants connectés ») */
async function grants({ url, anonKey }, token) {
  const response = await fetch(`${url}/auth/v1/user/oauth/grants`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } })
  return { status: response.status, body: await response.json().catch(() => null) }
}

async function revoke({ url, anonKey }, token, clientId) {
  const response = await fetch(`${url}/auth/v1/user/oauth/grants?client_id=${clientId}`, {
    method: 'DELETE',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  })
  return response.status
}

/** Compte prêt pour le tableau de bord (métier choisi, fin d'inscription faite) */
async function completeProfile(local, token) {
  const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub
  const profession = await rest(local, token, 'professions?select=key&is_active=eq.true&order=key&limit=1')
  await rest(local, token, `user_profiles?id=eq.${sub}`, {
    method: 'PATCH',
    body: { profession_key: profession.body?.[0]?.key, onboarding_completed: true },
  })
}

export async function checkConsent(local, { mcpUrl, appUrl, appApiUrl }) {
  const problems = []
  const expect = (ok, label) => {
    if (!ok) problems.push(label)
  }

  const account = await prepareAccount(local, 'E (consentement)', 'consent-e@filonea.test')
  const other = await prepareAccount(local, 'F (autre compte)', 'consent-f@filonea.test')
  await completeProfile(local, account.token)
  const cookie = sessionCookie(appApiUrl, account.token)

  const client = await registerClient(local, 'Assistant O2')
  const first = await startAuthorization(local, client.client_id)
  const consentPath = `/oauth/consent?authorization_id=${first.authorizationId}`

  // 1. Pas connectée : /login avec la demande gardée, et la phrase « autoriser un assistant »
  const anonymous = await page(appUrl, consentPath)
  const loginTarget = new URL(anonymous.location || '/', appUrl)
  expect(
    loginTarget.pathname === '/login' && loginTarget.searchParams.get('redirect') === consentPath,
    `pas connectée : ${anonymous.status} ${anonymous.location}`
  )
  const login = await page(appUrl, `/login?redirect=${encodeURIComponent(consentPath)}`)
  expect(login.html.includes('autoriser un assistant'), 'page de connexion sans la phrase « autoriser un assistant »')

  // 2. Connectée : la demande, avec l'hôte de retour, le compte et ce que l'assistant pourra faire
  const shown = await page(appUrl, consentPath, cookie)
  const host = new URL(REDIRECT_URI).host
  for (const text of ['Assistant O2', host, account.email, 'Programmer une relance', 'Supprimer quoi que ce soit', 'value="approve"']) {
    expect(shown.status === 200 && shown.html.includes(text), `page de consentement sans « ${text} » (${shown.status})`)
  }

  // 6. Demande absente, illisible, inconnue : « plus valable », jamais une erreur 500
  for (const path of ['/oauth/consent', '/oauth/consent?authorization_id=abc', `/oauth/consent?authorization_id=${crypto.randomUUID()}`]) {
    const invalid = await page(appUrl, path, cookie)
    expect(invalid.status === 200 && invalid.html.includes(INVALID), `${path} : ${invalid.status}`)
  }

  // 17. Cookie fabriqué avec un jeton OAuth : pas connectée
  const otherAssistant = await oauthToken(local, other.token, 'Assistant de F')
  const forged = await page(appUrl, consentPath, sessionCookie(appApiUrl, otherAssistant.accessToken))
  expect(new URL(forged.location || '/', appUrl).pathname === '/login', `cookie OAuth : ${forged.status} ${forged.location}`)

  // 3. Accord (même API que le bouton « Autoriser »), code échangé, jeton accepté par /api/mcp
  await readAuthorization(local, account.token, first.authorizationId)
  const approved = await decide(local, account.token, first.authorizationId, 'approve')
  const tokens = await exchangeCode(local, client.client_id, approved, first.verifier)
  const assistant = mcpClient(mcpUrl, tokens.access_token)
  const me = await assistant.callQuietly('whoami')
  const accountId = JSON.parse(Buffer.from(account.token.split('.')[1], 'base64url').toString()).sub
  expect(me.data?.userId === accountId, `whoami avec le jeton de l'assistant : ${me.error}`)
  // Demande déjà utilisée : « plus valable »
  const used = await page(appUrl, consentPath, cookie)
  expect(used.html.includes(INVALID), `demande déjà utilisée : ${used.status}`)

  // 5. Même assistant, deuxième demande : pas de page, retour direct avec un code
  const second = await startAuthorization(local, client.client_id)
  const again = await page(appUrl, `/oauth/consent?authorization_id=${second.authorizationId}`, cookie)
  const back = again.location ? new URL(again.location) : null
  expect(
    again.status >= 300 && again.status < 400 && back?.host === host && back.searchParams.has('code'),
    `deuxième demande : ${again.status} ${again.location}`
  )

  // 4. Refus : retour avec access_denied, l'assistant refusé n'est pas dans la liste
  const refusedClient = await registerClient(local, 'Assistant refusé')
  const refused = await startAuthorization(local, refusedClient.client_id)
  await readAuthorization(local, account.token, refused.authorizationId)
  const denied = new URL(await decide(local, account.token, refused.authorizationId, 'deny'))
  expect(denied.searchParams.get('error') === 'access_denied', `refus : ${denied}`)

  // 10. « Assistants connectés » : l'assistant autorisé, pas le refusé
  const listed = await grants(local, account.token)
  const names = (listed.body ?? []).map((grant) => grant.client?.name)
  expect(names.length === 1 && names[0] === 'Assistant O2', `liste des assistants : ${listed.status} ${JSON.stringify(names)}`)
  const settings = await page(appUrl, '/settings/assistants', cookie)
  expect(settings.status === 200 && settings.html.includes('Assistant O2'), `page Assistants connectés : ${settings.status} ${settings.location}`)
  expect(!settings.html.includes('Assistant refusé') && !settings.html.includes('Assistant de F'), 'page Assistants connectés : assistant en trop')

  // 13. Le compte F ne voit pas l'assistant de E et ne peut pas le déconnecter
  const otherList = await grants(local, other.token)
  expect((otherList.body ?? []).every((grant) => grant.client?.name !== 'Assistant O2'), 'F voit l’assistant de E')
  await revoke(local, other.token, client.client_id)
  const stillThere = await assistant.callQuietly('whoami')
  expect(!stillThere.error, `assistant de E coupé par F : ${stillThere.error}`)

  // 11 et 12. Déconnexion : retiré de la liste, jeton de rafraîchissement refusé, /api/mcp refuse TOUT DE SUITE (00112)
  const revoked = await revoke(local, account.token, client.client_id)
  expect(revoked === 204 || revoked === 200, `déconnexion : ${revoked}`)
  expect(((await grants(local, account.token)).body ?? []).length === 0, 'assistant toujours listé après la déconnexion')
  const refreshed = await refresh(local, client.client_id, tokens.refresh_token)
  expect(refreshed.status >= 400, `jeton de rafraîchissement après déconnexion : ${refreshed.status}`)
  const afterRevoke = await fetch(mcpUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } }),
  })
  expect(afterRevoke.status === 401, `appel MCP après déconnexion : ${afterRevoke.status} (attendu 401)`)

  // 14. Jeton de session (comme scripts/jeton-test.mjs) : marche, puis 401 dès la déconnexion de cette session
  const sessionClient = mcpClient(mcpUrl, other.token)
  const beforeLogout = await sessionClient.callQuietly('whoami')
  expect(!beforeLogout.error, `jeton de session : ${beforeLogout.error}`)
  await fetch(`${local.url}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: local.anonKey, Authorization: `Bearer ${other.token}` } })
  const afterLogout = await fetch(mcpUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${other.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } }),
  })
  expect(afterLogout.status === 401, `jeton de session après déconnexion : ${afterLogout.status} (attendu 401)`)
  // L'assistant de F garde l'accès : seule la session de l'app a été fermée (portée « local »)
  const fAssistant = await mcpClient(mcpUrl, otherAssistant.accessToken).callQuietly('whoami')
  expect(!fAssistant.error, `assistant de F coupé par la déconnexion locale : ${fAssistant.error}`)

  // 7. Essai terminé : la page l'explique, sans bouton « Autoriser »
  localQuery(
    `UPDATE public.billing SET trial_ends_at = now() - interval '1 day' WHERE user_id = (SELECT id FROM auth.users WHERE email = '${account.email}') AND NOT exempt AND status IS NULL`
  )
  const lateClient = await registerClient(local, 'Assistant tardif')
  const late = await startAuthorization(local, lateClient.client_id)
  const expired = await page(appUrl, `/oauth/consent?authorization_id=${late.authorizationId}`, cookie)
  expect(
    expired.status === 200 && expired.html.includes('essai gratuit est terminé') && !expired.html.includes('value="approve"'),
    `essai terminé : ${expired.status}`
  )

  console.log(
    problems.length === 0
      ? '\nConsentement : OK. Page (connexion gardée, demande lue, demande invalide, cookie OAuth, essai terminé), accord, refus, accord déjà donné, liste, isolation, déconnexion immédiate (00112).'
      : `\nConsentement : ÉCHEC\n- ${problems.join('\n- ')}`
  )
  return problems.length === 0
}
