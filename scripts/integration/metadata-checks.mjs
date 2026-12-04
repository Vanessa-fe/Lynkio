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

  // Cas 8 : fiche du serveur OAuth, à la première adresse que la spec MCP fait essayer, avec un issuer identique.
  // Lue directement sur Supabase local : l'app passe par un relais qui ajoute du retard (autre port), dont Supabase
  // ignore l'existence ; en production, pas de relais, les deux adresses sont les mêmes.
  const localIssuer = `${local.url}/auth/v1`
  const as = await fetch(`${local.url}/.well-known/oauth-authorization-server/auth/v1`)
  const asDoc = await as.json().catch(() => null)
  expect(as.status === 200, `fiche du serveur OAuth : 200 (reçu ${as.status})`)
  expect(asDoc?.issuer === localIssuer, `issuer de la fiche = ${localIssuer} (reçu ${asDoc?.issuer})`)
  expect(typeof asDoc?.registration_endpoint === 'string', 'enregistrement dynamique annoncé (DCR)')
  console.log(`Fiche du serveur OAuth local : portées ${JSON.stringify(asDoc?.scopes_supported)}, resource accepté : ${JSON.stringify(asDoc?.resource_parameter_supported ?? 'non dit')}`)

  console.log(
    problems.length === 0
      ? '\nMétadonnées OAuth : OK. 401 avec resource_metadata, document (sans connexion, CORS, Host trafiqué), OPTIONS, POST refusé, fiche du serveur OAuth.'
      : `\nMétadonnées OAuth : ÉCHEC\n- ${problems.join('\n- ')}`
  )
  return problems.length === 0
}
