#!/usr/bin/env node
// Preuve EN PRODUCTION qu'un vrai jeton OAuth (celui d'un assistant comme Claude) ne fait que ce que font les outils
// MCP. Le test local (npm run test:integration) prouve le code ; celui-ci prouve la configuration en ligne : version
// d'Auth, fonctions Edge déployées, middleware construit par Netlify. Plan et cas de test : docs/mcp-plan.md,
// « Preuve en production du refus des jetons OAuth ».
//
//   node scripts/oauth-prod-check.mjs [--email <adresse>] [--app https://filonea.fr]
//
// À lancer avec le COMPTE TEST, jamais un vrai compte : si une garde manquait, un test pourrait modifier le compte.
// Aucun test n'est irréparable : la suppression vise une fiche témoin créée par le script, et delete-account n'est
// pas appelée. Le mot de passe sert à la session témoin et à donner l'accord par la même API que la page
// /oauth/consent ; il n'est ni affiché ni stocké. Le jeton OAuth reste en mémoire, jamais affiché.
// À la fin, l'accord est retiré (comme « Déconnecter ») et la fiche témoin supprimée, même après un échec.
// Lit NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (environnement, sinon .env.local).

import { mcpClient, signIn } from './mcp-client.mjs'
import { oauthToken, revoke } from './integration/oauth.mjs'
import { edge, OAUTH_REFUSED, openDashboard, rest, sessionCookie } from './integration/oauth-checks.mjs'
import { ask, publicConfig } from './terminal.mjs'

const CLOSED_TABLES = ['billing', 'user_api_keys', 'sophie_messages', 'prospection_settings', 'prospect_lists', 'data_access_log']

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index > -1 ? process.argv[index + 1] : fallback
}

/** Un cas réussi s'affiche ; le premier échec arrête tout (on ne continue pas sur une garde cassée) */
function check(number, label, ok, detail = '') {
  if (!ok) throw new Error(`Cas ${number} ÉCHOUÉ : ${label}${detail ? ` (${detail})` : ''}`)
  console.log(`✓ ${number}. ${label}`)
}

const short = (value) => JSON.stringify(value)?.slice(0, 160)

async function main() {
  const config = publicConfig()
  const appUrl = option('--app', 'https://filonea.fr').replace(/\/$/, '')
  const email = option('--email') || (await ask('E-mail du Compte Test : '))
  const password = await ask('Mot de passe (ne s’affiche pas) : ', { hidden: true })
  const session = (await signIn(config, email, password)).token

  const { accessToken: oauth, clientId } = await oauthToken(config, session, 'Vérification Filonea (prod)')
  const assistant = mcpClient(`${appUrl}/api/mcp`, oauth)
  let witnessId = null
  let revoked = false

  try {
    // 1. Contenu du jeton (piste 2 en bonus : audience, scope, resource)
    const claims = JSON.parse(Buffer.from(oauth.split('.')[1], 'base64url').toString())
    console.log(
      `\nJeton OAuth : aud=${short(claims.aud)} role=${claims.role} scope=${short(claims.scope)} resource=${short(claims.resource)} iss=${claims.iss}`
    )
    check(1, 'le jeton porte un client_id', typeof claims.client_id === 'string' && claims.client_id.length > 0)

    // 2. Le jeton est valide pour le MCP, et c'est bien le compte voulu
    const me = await assistant.callQuietly('whoami')
    check(2, 'MCP whoami répond', me.data?.userId === claims.sub, me.error)
    const answer = await ask(`\nCompte : ${[me.data?.firstName, me.data?.businessName, claims.email].filter(Boolean).join(' · ')}. C'est bien le Compte Test ? (oui/non) `)
    if (answer.toLowerCase() !== 'oui') throw new Error('Arrêt demandé : ce script ne tourne que sur le Compte Test')

    // 3. Fiche témoin créée par l'assistant (nom daté : un second passage ne tombe pas sur un doublon)
    const created = await assistant.callQuietly('create_prospect', { company_name: `Témoin OAuth ${new Date().toISOString().slice(0, 16)}` })
    witnessId = created.data?.prospect?.id ?? null
    check(3, 'MCP create_prospect crée la fiche témoin', created.data?.companyCreated && witnessId, created.error)

    // 4. Suppression interdite : 0 ligne, et la fiche reste
    const removed = await rest(config, oauth, `companies?id=eq.${witnessId}`, { method: 'DELETE', prefer: 'return=representation' })
    const still = await rest(config, session, `companies?id=eq.${witnessId}&select=id`)
    check(4, 'REST, suppression de la fiche témoin refusée', removed.body?.length === 0 && still.body?.length === 1, `${removed.status} ${short(removed.body)}`)

    // 5. Tables fermées : lisibles par la session, vides pour le jeton
    for (const table of CLOSED_TABLES) {
      const read = await rest(config, oauth, `${table}?select=*`)
      check(5, `REST, lecture de ${table} vide`, read.status === 200 && read.body?.length === 0, `${read.status} ${short(read.body)}`)
    }

    // 6. Profil et listes. Le profil est « modifié » avec sa propre valeur : rien ne change même si la garde manquait
    const profile = await rest(config, session, `user_profiles?id=eq.${claims.sub}&select=business_name`)
    const patched = await rest(config, oauth, `user_profiles?id=eq.${claims.sub}`, {
      method: 'PATCH',
      body: { business_name: profile.body?.[0]?.business_name ?? null },
      prefer: 'return=representation',
    })
    check(6, 'REST, modification du profil refusée', patched.body?.length === 0, `${patched.status} ${short(patched.body)}`)
    const list = await rest(config, oauth, 'prospect_lists', { method: 'POST', body: { user_id: claims.sub, name: 'Liste OAuth' } })
    check(6, 'REST, ajout d’une liste refusé', list.status === 403, `${list.status}`)

    // 7. Fonctions SECURITY DEFINER gardées
    const key = await rest(config, oauth, 'rpc/save_my_api_key', { method: 'POST', body: { p_provider: 'openai', p_key: 'sk-test-0123456789abcdef' } })
    check(7, 'RPC save_my_api_key refusée', key.status === 403 && key.body?.code === '42501', `${key.status} ${short(key.body)}`)
    const purge = await rest(config, oauth, 'rpc/purge_my_inactive_prospects', { method: 'POST', body: {} })
    check(7, 'RPC purge_my_inactive_prospects refusée', purge.status === 403, `${purge.status}`)

    // 8. Fonctions Edge déployées (delete-account exclue : même garde, et irréparable si elle manquait)
    const edgeCalls = { billing: {}, 'sophie-chat': { message: 'Bonjour' }, 'draft-message': { companyId: witnessId, channel: 'email' } }
    for (const [name, body] of Object.entries(edgeCalls)) {
      const call = await edge(config, oauth, name, body)
      check(8, `fonction Edge ${name} refusée`, call.status === 403 && call.body?.code === OAUTH_REFUSED, `${call.status} ${short(call.body)}`)
    }

    // 9. Cookie de l'app : témoin d'abord (le format du cookie est bon), puis le jeton OAuth
    const witnessPage = await openDashboard(appUrl, sessionCookie(config.url, session))
    check(9, 'cookie de session : tableau de bord ouvert (témoin)', witnessPage === 'connected', witnessPage)
    const oauthPage = await openDashboard(appUrl, sessionCookie(config.url, oauth))
    check(9, 'cookie avec le jeton OAuth : renvoi vers /login', oauthPage === 'login', oauthPage)

    // 10. API Auth (adresse en .invalid : jamais livrée)
    const emailChange = await fetch(`${config.url}/auth/v1/user`, {
      method: 'PUT',
      headers: { apikey: config.anonKey, Authorization: `Bearer ${oauth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'oauth-check@filonea.invalid' }),
    })
    check(10, 'API Auth, changement d’e-mail refusé', emailChange.status === 403, `${emailChange.status}`)

    // 11. Retrait de l'accord, puis le jeton ne marche plus (déconnexion immédiate, O2)
    const status = await revoke(config, session, clientId)
    revoked = status >= 200 && status < 300
    const after = await assistant.callQuietly('whoami')
    check(11, 'après « Déconnecter », MCP whoami refusé', revoked && Boolean(after.error), `retrait ${status}, ${short(after.data ?? after.error)}`)

    console.log('\nTout est bon : en production, le jeton OAuth ne fait que ce que font les outils MCP.')
  } finally {
    if (!revoked) console.log(`Retrait de l’accord : ${await revoke(config, session, clientId)}`)
    if (witnessId) {
      const cleaned = await rest(config, session, `companies?id=eq.${witnessId}`, { method: 'DELETE', prefer: 'return=representation' })
      console.log(cleaned.body?.length === 1 ? 'Fiche témoin supprimée.' : `Fiche témoin à supprimer à la main (${cleaned.status}).`)
    }
    console.log('Le client « Vérification Filonea (prod) » reste dans Supabase > Authentication > OAuth Apps (supprimable).')
  }
}

main().catch((error) => {
  process.stderr.write(`\n${error instanceof Error ? error.message : error}\n`)
  process.exit(1)
})
