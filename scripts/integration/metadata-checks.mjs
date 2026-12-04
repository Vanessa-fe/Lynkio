// Étape O3 : métadonnées OAuth du serveur MCP (RFC 9728), comme un assistant les découvre : 401 de /api/mcp, puis
// le document donné par son en-tête, puis la fiche du serveur OAuth (Supabase local). Cas de test :
// docs/mcp-plan.md, « O3 — Plan détaillé ».

import { request } from 'node:http'

const METADATA_PATH = '/.well-known/oauth-protected-resource/api/mcp'

/** GET avec un en-tête Host trafiqué (fetch ne laisse pas le changer) : { status, body } */
function getWithHost(url, host) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', headers: { Host: host } }, (response) => {
      let text = ''
      response.on('data', (chunk) => (text += chunk))
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text || 'null') }))
    })
    req.on('error', reject)
    req.end()
  })
}

export async function checkResourceMetadata(local, { mcpUrl, appUrl, appApiUrl }) {
  const problems = []
  const expect = (ok, label) => {
    if (!ok) problems.push(label)
  }
  const metadataUrl = `${appUrl}${METADATA_PATH}`
  const issuer = `${appApiUrl}/auth/v1`

  // Cas 5 : sans jeton, le 401 donne l'adresse du document, sans raison
  const unauthorized = await fetch(mcpUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  const challenge = unauthorized.headers.get('www-authenticate') ?? ''
  expect(unauthorized.status === 401, `401 sans jeton (reçu ${unauthorized.status})`)
  expect(challenge.includes(`resource_metadata="${metadataUrl}"`), `en-tête du 401 avec resource_metadata (reçu : ${challenge})`)
  expect(!/error_description/.test(challenge), 'en-tête du 401 sans raison')

  // Cas 6 : jeton invalide, même en-tête
  const invalid = await fetch(mcpUrl, { method: 'POST', headers: { Authorization: 'Bearer abc.def.ghi', 'Content-Type': 'application/json' }, body: '{}' })
  expect(invalid.status === 401 && invalid.headers.get('www-authenticate') === challenge, 'jeton invalide : même 401, même en-tête')

  // Cas 7 et 10 : le document, lu à l'adresse de l'en-tête, sans être connecté (pas de renvoi vers /login)
  const metadata = await fetch(metadataUrl, { redirect: 'manual' })
  const doc = await metadata.json().catch(() => null)
  expect(metadata.status === 200, `document : 200 sans être connecté (reçu ${metadata.status})`)
  expect(doc?.resource === mcpUrl, `resource = adresse du serveur MCP (reçu ${doc?.resource})`)
  expect(doc?.authorization_servers?.length === 1 && doc.authorization_servers[0] === issuer, `authorization_servers = ${issuer}`)
  expect(JSON.stringify(doc?.bearer_methods_supported) === '["header"]', 'bearer_methods_supported = header')
  expect(metadata.headers.get('access-control-allow-origin') === '*', 'document lisible depuis un navigateur (CORS)')

  // Cas 2 et 3 : préflight accepté, écriture refusée
  const preflight = await fetch(metadataUrl, { method: 'OPTIONS' })
  expect(preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === '*', `OPTIONS : 204 avec CORS (reçu ${preflight.status})`)
  const post = await fetch(metadataUrl, { method: 'POST' })
  expect(post.status === 405, `POST sur le document : 405 (reçu ${post.status})`)

  // Cas 4 : un Host trafiqué ne change pas ce que l'on publie
  const spoofed = await getWithHost(metadataUrl, 'evil.example')
  expect(spoofed.status === 200 && spoofed.body?.resource === mcpUrl, `Host trafiqué : resource inchangé (reçu ${spoofed.body?.resource})`)

  // Cas 8 : fiche du serveur OAuth, avec un issuer identique à celui que l'on publie (règle de la spec MCP).
  // Adresses essayées dans l'ordre de la spec (émetteur avec chemin), puis celle d'Auth elle-même : la passerelle
  // locale (Kong) n'envoie à Auth que /auth/v1/…, alors que la plateforme Supabase sert aussi les adresses
  // « path insertion » à la racine (doc « MCP Authentication »). Lue directement sur Supabase local : l'app passe
  // par un relais qui ajoute du retard (autre port) ; en production, pas de relais, les deux adresses sont les mêmes.
  const localIssuer = `${local.url}/auth/v1`
  const candidates = [
    { url: `${local.url}/.well-known/oauth-authorization-server/auth/v1`, spec: true },
    { url: `${local.url}/.well-known/openid-configuration/auth/v1`, spec: true },
    { url: `${localIssuer}/.well-known/openid-configuration`, spec: true },
    { url: `${localIssuer}/.well-known/oauth-authorization-server`, spec: false },
  ]
  let found = null
  for (const candidate of candidates) {
    const response = await fetch(candidate.url)
    const body = response.ok ? await response.json().catch(() => null) : null
    console.log(`Fiche du serveur OAuth : ${candidate.url} → ${response.status}`)
    if (!found && body?.issuer) found = { ...candidate, body }
  }
  expect(found !== null, 'fiche du serveur OAuth trouvée')
  expect(found?.body?.issuer === localIssuer, `issuer de la fiche = ${localIssuer} (reçu ${found?.body?.issuer})`)
  expect(typeof found?.body?.registration_endpoint === 'string', 'enregistrement dynamique annoncé (DCR)')
  if (found && !found.spec) {
    console.log('Attention : en local, la fiche n’est servie qu’à une adresse que la spec MCP ne fait pas essayer (limite de la passerelle locale). À vérifier en ligne : /.well-known/oauth-authorization-server/auth/v1 sur supabase.co.')
  }
  console.log(`Fiche du serveur OAuth local : portées ${JSON.stringify(found?.body?.scopes_supported)}, iss dans la réponse : ${JSON.stringify(found?.body?.authorization_response_iss_parameter_supported ?? 'non dit')}`)

  console.log(
    problems.length === 0
      ? '\nMétadonnées OAuth : OK. 401 avec resource_metadata, document (sans connexion, CORS, Host trafiqué), OPTIONS, POST refusé, fiche du serveur OAuth.'
      : `\nMétadonnées OAuth : ÉCHEC\n- ${problems.join('\n- ')}`
  )
  return problems.length === 0
}
