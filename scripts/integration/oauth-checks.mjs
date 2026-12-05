// Étape O1 : ce qu'un VRAI jeton OAuth (scripts/integration/oauth.mjs) peut faire, et ne peut pas faire, sur la base
// locale. Cas de test : docs/mcp-plan.md, « O1 — Plan détaillé ». Le même compte sert de témoin avec sa session de
// l'app : ce qui est refusé au jeton OAuth doit rester permis à la session.

import { mcpClient } from '../mcp-client.mjs'
import { oauthToken } from './oauth.mjs'
import { prepareAccount } from './prepare.mjs'

export const OAUTH_REFUSED = 'oauth_not_allowed'

/** Requête REST de la base locale avec un jeton : { status, body } */
export async function rest({ url, anonKey }, token, path, { method = 'GET', body, prefer } = {}) {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let parsed = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // texte brut
  }
  return { status: response.status, body: parsed }
}

/** Appel d'une fonction Edge (base locale, ou production pour scripts/oauth-prod-check.mjs) : { status, body } */
export async function edge({ url, anonKey }, token, name, body = {}) {
  const response = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

/**
 * Cookie de session de l'app (@supabase/ssr : « sb-<réf>-auth-token », valeur « base64-<session en base64url> »),
 * fabriqué à la main avec un jeton : ce qu'un assistant pourrait tenter avec son jeton OAuth.
 */
export function sessionCookie(apiUrl, accessToken) {
  const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString())
  const session = {
    access_token: accessToken,
    refresh_token: 'inutilise',
    token_type: 'bearer',
    expires_in: claims.exp - Math.floor(Date.now() / 1000),
    expires_at: claims.exp,
    user: { id: claims.sub, aud: 'authenticated', role: 'authenticated', email: claims.email },
  }
  const name = `sb-${new URL(apiUrl).hostname.split('.')[0]}-auth-token`
  return `${name}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`
}

/** Le tableau de bord avec ce cookie : « login » (pas connecté) ou « connected » */
export async function openDashboard(appUrl, cookie) {
  const response = await fetch(`${appUrl}/dashboard`, { headers: { Cookie: cookie }, redirect: 'manual' })
  const location = response.headers.get('location') ?? ''
  // Connecté : la page, ou la suite de l'inscription (/onboarding) pour un compte pas encore configuré
  if (location.includes('/login')) return 'login'
  return response.status === 200 || location.includes('/onboarding') ? 'connected' : `${response.status} ${location}`
}

export async function checkOAuth(local, { mcpUrl, appUrl, appApiUrl }) {
  const problems = []
  const expect = (ok, label) => {
    if (!ok) problems.push(label)
  }

  const account = await prepareAccount(local, 'D (assistant OAuth)', 'oauth-d@filonea.test')
  const session = account.token
  const { accessToken: oauth } = await oauthToken(local, session)
  const claims = JSON.parse(Buffer.from(oauth.split('.')[1], 'base64url').toString())
  expect(typeof claims.client_id === 'string' && claims.client_id, 'le jeton émis ne porte pas de client_id')

  // 1. Les outils MCP marchent avec le jeton OAuth
  const assistant = mcpClient(mcpUrl, oauth)
  const me = await assistant.callQuietly('whoami')
  expect(me.data?.userId === claims.sub, `whoami : ${me.error}`)
  // Un métier et son client idéal par défaut, pour que le score dépende de réglages que le jeton OAuth doit pouvoir lire
  const profession = await rest(local, session, 'professions?select=key&is_active=eq.true&order=key&limit=1')
  await rest(local, session, `user_profiles?id=eq.${claims.sub}`, { method: 'PATCH', body: { profession_key: profession.body?.[0]?.key } })
  await rest(local, session, 'rpc/initialize_prospection_defaults', { method: 'POST', body: {} })
  const icp = await rest(local, session, 'icp_profiles?select=id')
  expect(icp.body?.length === 1, `client idéal du compte D absent : ${JSON.stringify(icp.body)}`)

  const fields = { city: 'Lyon', sector: 'Agence web' }
  const created = await assistant.callQuietly('create_prospect', {
    company_name: 'Agence OAuth',
    website: 'https://exemple-oauth.fr',
    ...fields,
    first_name: 'Olga',
  })
  const prospectId = created.data?.prospect?.id
  expect(created.data?.companyCreated, `create_prospect : ${created.error}`)
  const tomorrow = new Date(`${me.data?.today ?? '2030-01-01'}T12:00:00Z`)
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  const followUp = await assistant.callQuietly('schedule_follow_up', {
    prospect_id: prospectId,
    title: 'Relancer Olga',
    due_date: tomorrow.toISOString().slice(0, 10),
  })
  expect(!followUp.error, `schedule_follow_up : ${followUp.error}`)
  const logged = await assistant.callQuietly('log_interaction', {
    prospect_id: prospectId,
    type: 'email',
    direction: 'outgoing',
    subject: 'Premier message',
  })
  expect(!logged.error, `log_interaction : ${logged.error}`)
  for (const [name, args] of [
    ['search_prospects', { query: 'Agence OAuth' }],
    ['get_prospect', { prospect_id: prospectId }],
    ['list_follow_ups_due', { within_days: 7 }],
  ]) {
    const result = await assistant.callQuietly(name, args)
    expect(!result.error, `${name} : ${result.error}`)
  }

  // Le score d'une fiche créée par l'assistant = celui de la même fiche créée par la session (le calcul voit tout)
  const witness = await mcpClient(mcpUrl, session).callQuietly('create_prospect', {
    company_name: 'Agence Session',
    website: 'https://exemple-session.fr',
    ...fields,
    first_name: 'Sam',
  })
  const scores = await rest(local, session, `companies?select=name,score&name=in.("Agence OAuth","Agence Session")`)
  const [first, second] = Array.isArray(scores.body) ? scores.body : []
  expect(
    witness.data?.companyCreated && first && second && first.score === second.score,
    `score différent ou fiche témoin absente (${witness.error ?? 'créée'}) : ${JSON.stringify(scores.body)}`
  )

  // 2 à 7. API REST de la base
  const own = await rest(local, oauth, 'companies?select=id')
  expect(own.status === 200 && own.body.length === 2, `lecture des fiches : ${own.status} ${JSON.stringify(own.body)}`)
  const removed = await rest(local, oauth, `companies?id=eq.${prospectId}`, { method: 'DELETE', prefer: 'return=representation' })
  expect(removed.status === 200 && removed.body.length === 0, `suppression d'une fiche : ${removed.status} ${JSON.stringify(removed.body)}`)
  const removedReminders = await rest(local, oauth, 'reminders?company_id=not.is.null', { method: 'DELETE', prefer: 'return=representation' })
  expect(removedReminders.body?.length === 0, `suppression des relances : ${JSON.stringify(removedReminders.body)}`)
  for (const table of ['billing', 'user_api_keys', 'sophie_messages', 'prospection_settings', 'prospect_lists', 'data_access_log']) {
    const read = await rest(local, oauth, `${table}?select=*`)
    expect(read.status === 200 && read.body.length === 0, `lecture de ${table} : ${read.status} ${JSON.stringify(read.body).slice(0, 120)}`)
  }
  const profile = await rest(local, oauth, `user_profiles?id=eq.${claims.sub}`, {
    method: 'PATCH',
    body: { business_name: 'Piratée' },
    prefer: 'return=representation',
  })
  expect(profile.body?.length === 0, `modification du profil : ${profile.status} ${JSON.stringify(profile.body)}`)
  const list = await rest(local, oauth, 'prospect_lists', { method: 'POST', body: { user_id: claims.sub, name: 'Liste pirate' } })
  expect(list.status === 403, `ajout d'une liste : ${list.status}`)
  const key = await rest(local, oauth, 'rpc/save_my_api_key', { method: 'POST', body: { p_provider: 'openai', p_key: 'sk-test-0123456789abcdef' } })
  expect(key.status === 403 && key.body?.code === '42501', `save_my_api_key : ${key.status} ${JSON.stringify(key.body)}`)
  const purge = await rest(local, oauth, 'rpc/purge_my_inactive_prospects', { method: 'POST', body: {} })
  expect(purge.status === 403, `purge : ${purge.status}`)
  const stagesBefore = await rest(local, session, 'pipeline_stages?select=id')
  await rest(local, oauth, 'rpc/simplify_pipeline', { method: 'POST', body: { p_steps: [] } })
  const stagesAfter = await rest(local, session, 'pipeline_stages?select=id')
  expect(stagesAfter.body.length === stagesBefore.body.length, `simplify_pipeline : ${stagesBefore.body.length} → ${stagesAfter.body.length} étapes`)

  // 9. Fonctions Edge : refus, et le compte est intact
  // Demandes valides (chaque fonction vérifie la demande avant le jeton) : sans la garde, delete-account supprimerait
  // vraiment le compte D de la base locale
  const edgeCalls = {
    'delete-account': { confirm: 'SUPPRIMER' },
    billing: {},
    'sophie-chat': { message: 'Bonjour' },
    'draft-message': { companyId: prospectId, channel: 'email' },
  }
  for (const [name, body] of Object.entries(edgeCalls)) {
    const call = await edge(local, oauth, name, body)
    expect(call.status === 403 && call.body?.code === OAUTH_REFUSED, `fonction ${name} : ${call.status} ${JSON.stringify(call.body)}`)
  }
  const stillThere = await fetch(`${local.url}/auth/v1/user`, { headers: { apikey: local.anonKey, Authorization: `Bearer ${session}` } })
  expect(stillThere.status === 200, `compte supprimé ? ${stillThere.status}`)

  // 10. Cookie de l'app fabriqué avec le jeton OAuth : pas connecté ; avec la session : connecté
  expect((await openDashboard(appUrl, sessionCookie(appApiUrl, oauth))) === 'login', 'cookie avec le jeton OAuth : tableau de bord ouvert')
  const witnessPage = await openDashboard(appUrl, sessionCookie(appApiUrl, session))
  expect(witnessPage === 'connected', `cookie de session : ${witnessPage}`)

  // 11. La session de l'app garde tous ses droits
  const sessionKey = await rest(local, session, 'rpc/save_my_api_key', { method: 'POST', body: { p_provider: 'openai', p_key: 'sk-test-0123456789abcdef' } })
  expect(sessionKey.status === 204 || sessionKey.status === 200, `session, save_my_api_key : ${sessionKey.status} ${JSON.stringify(sessionKey.body)}`)
  const sessionList = await rest(local, session, 'prospect_lists', { method: 'POST', body: { user_id: claims.sub, name: 'Liste A' } })
  expect(sessionList.status === 201, `session, ajout d'une liste : ${sessionList.status}`)
  const sessionDelete = await rest(local, session, `companies?id=eq.${prospectId}`, { method: 'DELETE', prefer: 'return=representation' })
  expect(sessionDelete.body?.length === 1, `session, suppression d'une fiche : ${sessionDelete.status}`)

  // 13. API Auth : changer l'e-mail avec le jeton OAuth est refusé par Supabase
  const email = await fetch(`${local.url}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: local.anonKey, Authorization: `Bearer ${oauth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'pirate@filonea.test' }),
  })
  expect(email.status === 403, `PUT /auth/v1/user : ${email.status}`)

  console.log(
    problems.length === 0
      ? '\nJeton OAuth : OK. Outils MCP permis (score identique) ; suppression, tables fermées, fonctions gardées, fonctions Edge, cookie de l’app et changement d’e-mail refusés ; la session garde ses droits.'
      : `\nJeton OAuth : ÉCHEC\n- ${problems.join('\n- ')}`
  )
  return problems.length === 0
}
