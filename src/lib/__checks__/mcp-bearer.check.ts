// Serveur MCP : lecture du jeton et contrôle de son contenu (src/lib/mcp/bearer.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/mcp-bearer.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acceptClaims, bearerToken, INVALID_TOKEN, wwwAuthenticate } from '../mcp/bearer.ts'

const now = 1_800_000_000
const user = { sub: '00000000-0000-4000-8000-000000000001', role: 'authenticated', aud: 'authenticated', exp: now + 3600 }

test('en-tête Authorization : le jeton d’un « Bearer », rien d’autre', () => {
  assert.equal(bearerToken('Bearer abc.def.ghi'), 'abc.def.ghi')
  assert.equal(bearerToken('bearer   abc.def.ghi  '), 'abc.def.ghi')
  for (const header of [null, undefined, '', 'Bearer', 'Bearer ', 'Basic dXNlcjpwYXNz', 'Token abc', 'Bearer abc def', 'abc.def.ghi']) {
    assert.equal(bearerToken(header), null, String(header))
  }
})

test('jeton d’une utilisatrice connectée, non expiré : accepté (M4)', () => {
  assert.deepEqual(acceptClaims(user, now), { userId: user.sub, expiresAt: user.exp, clientId: null })
  assert.equal(acceptClaims({ ...user, aud: ['authenticated', 'autre'] }, now)?.userId, user.sub)
  // Jeton d'une application OAuth (étape O1) : son identifiant est gardé
  assert.equal(acceptClaims({ ...user, client_id: 'appli-123' }, now)?.clientId, 'appli-123')
})

test('clé publique (anon) ou service_role : jamais acceptées (M3)', () => {
  assert.equal(acceptClaims({ ...user, role: 'anon', sub: undefined }, now), null)
  assert.equal(acceptClaims({ ...user, role: 'anon' }, now), null)
  assert.equal(acceptClaims({ ...user, role: 'service_role' }, now), null)
  assert.equal(acceptClaims({ role: 'service_role', exp: now + 3600 }, now), null)
})

test('jeton expiré, sans identifiant, mauvaise audience ou vide : refusé (M2)', () => {
  assert.equal(acceptClaims({ ...user, exp: now }, now), null)
  assert.equal(acceptClaims({ ...user, exp: now - 1 }, now), null)
  assert.equal(acceptClaims({ ...user, exp: undefined }, now), null)
  assert.equal(acceptClaims({ ...user, sub: 'pas-un-uuid' }, now), null)
  assert.equal(acceptClaims({ ...user, aud: 'autre' }, now), null)
  assert.equal(acceptClaims(null, now), null)
})

test('refus : le motif seul, sans description de la raison', () => {
  assert.equal(INVALID_TOKEN, 'invalid_token')
  const header = wwwAuthenticate('https://filonea.fr/.well-known/oauth-protected-resource/api/mcp')
  assert.match(header, /^Bearer realm="filonea", error="invalid_token", resource_metadata="/)
  assert.doesNotMatch(header, /error_description/)
})
