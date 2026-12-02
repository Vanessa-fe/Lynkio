// Appels planifiés : vérification du secret partagé (supabase/functions/_shared/cron-auth.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/cron-auth.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CRON_SECRET_HEADER, isScheduledCall } from '../../../supabase/functions/_shared/cron-auth.ts'

// Base simulée : le bon secret est « bon-secret » ; compte les requêtes reçues
function fakeAdmin(answer: { data?: unknown; error?: unknown } | ((secret: string) => boolean)) {
  const calls: { fn: string; args: { p_secret: string } }[] = []
  const admin = {
    rpc: async (fn: string, args: { p_secret: string }) => {
      calls.push({ fn, args })
      if (typeof answer === 'function') return { data: answer(args.p_secret), error: null }
      return { data: answer.data ?? null, error: answer.error ?? null }
    },
  }
  return { admin: admin as never, calls }
}

const request = (secret?: string) =>
  new Request('https://exemple.invalid/functions/v1/sophie-email', {
    method: 'POST',
    headers: secret === undefined ? {} : { [CRON_SECRET_HEADER]: secret },
  })

const goodSecret = (secret: string) => secret === 'bon-secret'

test('sans en-tête (ou en-tête vide) : refusé, sans interroger la base (S4)', async () => {
  const { admin, calls } = fakeAdmin(goodSecret)
  assert.equal(await isScheduledCall(admin, request()), false)
  assert.equal(await isScheduledCall(admin, request('   ')), false)
  assert.equal(calls.length, 0)
})

test('bon secret : accepté, vérifié par la base', async () => {
  const { admin, calls } = fakeAdmin(goodSecret)
  assert.equal(await isScheduledCall(admin, request('bon-secret')), true)
  assert.deepEqual(calls, [{ fn: 'is_valid_cron_secret', args: { p_secret: 'bon-secret' } }])
})

test('secret faux : refusé', async () => {
  const { admin } = fakeAdmin(goodSecret)
  assert.equal(await isScheduledCall(admin, request('mauvais-secret')), false)
})

test('base injoignable ou réponse inattendue : refusé (mieux vaut ne rien faire)', async () => {
  assert.equal(await isScheduledCall(fakeAdmin({ error: { message: 'timeout' } }).admin, request('bon-secret')), false)
  assert.equal(await isScheduledCall(fakeAdmin({ data: 'true' }).admin, request('bon-secret')), false)
})
