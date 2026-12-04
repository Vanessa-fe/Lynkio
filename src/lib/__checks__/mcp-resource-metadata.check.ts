// Serveur MCP, étape O3 : métadonnées RFC 9728 (src/lib/mcp/resource-metadata.ts) et en-tête du 401.
// Lancer : node --experimental-strip-types --test src/lib/__checks__/mcp-resource-metadata.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  authorizationServerOf,
  mcpResourceUrl,
  protectedResourceMetadata,
  resourceMetadataUrl,
} from '../mcp/resource-metadata.ts'
import { wwwAuthenticate } from '../mcp/bearer.ts'
import { toOrigin } from '../site.ts'

const SITE = 'https://filonea.fr'
const SUPABASE = 'https://kifzcqxasqpcstujihqt.supabase.co'

test('document publié : ressource exacte, serveur OAuth de Supabase, jeton dans l’en-tête (cas 1)', () => {
  assert.deepEqual(protectedResourceMetadata(SITE, `${SUPABASE}/auth/v1`), {
    resource: 'https://filonea.fr/api/mcp',
    authorization_servers: ['https://kifzcqxasqpcstujihqt.supabase.co/auth/v1'],
    bearer_methods_supported: ['header'],
    resource_name: 'Filonea',
  })
})

test('adresse du document : chemin de la ressource derrière le préfixe RFC 9728', () => {
  assert.equal(mcpResourceUrl(SITE), 'https://filonea.fr/api/mcp')
  assert.equal(resourceMetadataUrl(SITE), 'https://filonea.fr/.well-known/oauth-protected-resource/api/mcp')
  assert.equal(resourceMetadataUrl('http://localhost:3100'), 'http://localhost:3100/.well-known/oauth-protected-resource/api/mcp')
})

test('émetteur Supabase : origine + /auth/v1, null si absent ou invalide', () => {
  assert.equal(authorizationServerOf(SUPABASE), `${SUPABASE}/auth/v1`)
  assert.equal(authorizationServerOf(`${SUPABASE}/`), `${SUPABASE}/auth/v1`)
  assert.equal(authorizationServerOf(' http://127.0.0.1:54321 '), 'http://127.0.0.1:54321/auth/v1')
  for (const value of [undefined, null, '', '   ', 'pas une adresse', 'ftp://exemple.fr']) {
    assert.equal(authorizationServerOf(value), null, String(value))
  }
})

test('adresse du site absente ou mal saisie : repli sur filonea.fr (cas 9)', () => {
  // SITE_URL = toOrigin(NEXT_PUBLIC_APP_URL) ?? 'https://filonea.fr' (src/lib/site.ts)
  for (const value of [undefined, '', '   ', 'http://']) assert.equal(toOrigin(value), null, String(value))
  assert.equal(toOrigin('filonea.fr'), SITE)
  assert.equal(toOrigin('https://filonea.fr/'), SITE)
})

test('en-tête du 401 : motif seul, sans raison, avec l’adresse des métadonnées (cas 5 et 6)', () => {
  const header = wwwAuthenticate(resourceMetadataUrl(SITE))
  assert.equal(
    header,
    'Bearer realm="filonea", error="invalid_token", resource_metadata="https://filonea.fr/.well-known/oauth-protected-resource/api/mcp"'
  )
  assert.doesNotMatch(header, /error_description/)
})
