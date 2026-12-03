// Contrat des services : un résultat de service se traduit sans perte pour les écrans (server actions),
// et une erreur qui concerne un champ s'affiche sous ce champ.
// Lancer : node --experimental-strip-types --test src/lib/__checks__/service-result.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fail, manualOrigin, ok } from '../services/types.ts'
import { actionError, toActionResult } from '../actions/result.ts'

test('ok : réussite, avec ou sans données', () => {
  assert.deepEqual(ok(), { ok: true, data: undefined })
  assert.deepEqual(ok({ id: 'a' }), { ok: true, data: { id: 'a' } })
  assert.deepEqual(ok(null), { ok: true, data: null })
})

test('fail : code et message', () => {
  assert.deepEqual(fail('not_found', 'Entreprise introuvable'), {
    ok: false,
    error: { code: 'not_found', message: 'Entreprise introuvable' },
  })
})

test('une réussite garde ses données pour l’écran', () => {
  assert.deepEqual(toActionResult(ok({ id: 'a' })), { success: true, data: { id: 'a' } })
})

test('une erreur donne son message, sans champ quand elle ne concerne pas un champ', () => {
  const result = toActionResult(fail('duplicate', 'Cette entreprise existe déjà : Acme'))
  assert.deepEqual(result, { success: false, error: 'Cette entreprise existe déjà : Acme' })
  assert.equal('field' in result, false)
})

test('un téléphone illisible s’affiche sous le champ téléphone', () => {
  assert.deepEqual(actionError({ code: 'invalid_phone', message: 'Numéro invalide' }), {
    success: false,
    error: 'Numéro invalide',
    field: 'phone',
  })
})

test('validate : données validées, ou message lisible du premier problème', async () => {
  const { z } = await import('zod')
  const { validate } = await import('../services/types.ts')
  const schema = z.object({ title: z.string().min(1, 'Le titre est requis'), dueAt: z.coerce.date() })
  const valid = validate(schema, { title: 'Relancer', dueAt: '2026-12-04T08:00:00.000Z' })
  assert.equal(valid.ok, true)
  assert.ok(valid.ok && valid.data.dueAt instanceof Date)
  assert.deepEqual(validate(schema, { title: '', dueAt: '2026-12-04' }), {
    ok: false,
    error: { code: 'invalid', message: 'Le titre est requis' },
  })
})

test('provenance selon la porte d’entrée : « manual » dans l’app, « mcp » pour un assistant IA', () => {
  assert.equal(manualOrigin('app'), 'manual')
  assert.equal(manualOrigin('mcp'), 'mcp')
})
