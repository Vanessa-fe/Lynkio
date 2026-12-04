// Étape O1 : les fonctions Edge et l'app refusent un jeton OAuth (claim client_id), qui ne sert qu'au serveur MCP.
// Lancer : node --experimental-strip-types --test src/lib/__checks__/oauth-guard.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOAuthToken } from '../../../supabase/functions/_shared/oauth-guard.ts'
import { isOAuthClaims } from '../supabase/oauth-claims.ts'

/** Jeton au format JWT (signature factice : la vérification est faite avant, par Supabase) */
function jwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'ES256', typ: 'JWT' })}.${part(claims)}.signature`
}

const SESSION = { sub: '00000000-0000-4000-8000-000000000001', role: 'authenticated' }
const OAUTH = { ...SESSION, client_id: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' }

test('jeton OAuth reconnu, avec ou sans « Bearer »', () => {
  assert.equal(isOAuthToken(jwt(OAUTH)), true)
  assert.equal(isOAuthToken(`Bearer ${jwt(OAUTH)}`), true)
})

test("session de l'app : pas un jeton OAuth", () => {
  assert.equal(isOAuthToken(jwt(SESSION)), false)
  assert.equal(isOAuthToken(jwt({ ...SESSION, client_id: '' })), false)
  assert.equal(isOAuthToken(jwt({ ...SESSION, client_id: null })), false)
})

test('contenu avec caractères base64url (- et _) et accents', () => {
  assert.equal(isOAuthToken(jwt({ ...OAUTH, email: 'élodie+test@exemple.fr', note: '>>>???~~~' })), true)
})

test('jeton absent ou illisible : false (getUser l’a déjà refusé)', () => {
  for (const token of [undefined, null, '', 'abc', 'a.b.c', 'Bearer ', 'a.%%%.c']) {
    assert.equal(isOAuthToken(token), false, String(token))
  }
})

test("claims lus par l'app (getClaims)", () => {
  assert.equal(isOAuthClaims(OAUTH), true)
  assert.equal(isOAuthClaims(SESSION), false)
  assert.equal(isOAuthClaims({ ...SESSION, client_id: '' }), false)
  assert.equal(isOAuthClaims({ ...SESSION, client_id: 42 }), false)
  assert.equal(isOAuthClaims(null), false)
  assert.equal(isOAuthClaims(undefined), false)
})
