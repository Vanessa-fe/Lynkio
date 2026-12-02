// Erreurs de la base : un échange refusé pour opposition RGPD (code FLOPT, migration 00098) affiche le bon
// message, et ne fait pas échouer tout un lot d'import.
// Lancer : node --experimental-strip-types --test src/lib/__checks__/db-errors.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exchangeErrorMessage, insertSkippingOptedOut, isOptedOut, OPTED_OUT, OPTED_OUT_MESSAGE } from '../db-errors.ts'

const optedOut = { code: OPTED_OUT }
const other = { code: '23505' }

test('le refus pour opposition est reconnu, et seulement lui', () => {
  assert.equal(isOptedOut(optedOut), true)
  assert.equal(isOptedOut(other), false)
  assert.equal(isOptedOut(null), false)
  assert.equal(isOptedOut(undefined), false)
})

test('le message affiché : celui de l’opposition, sinon le message habituel', () => {
  assert.equal(exchangeErrorMessage(optedOut, 'Impossible'), OPTED_OUT_MESSAGE)
  assert.equal(exchangeErrorMessage(other, 'Impossible'), 'Impossible')
  assert.equal(exchangeErrorMessage(null, 'Impossible'), 'Impossible')
})

// Fausse base : refuse les lignes « opposées » (et tout lot qui en contient), ou échoue sur « panne »
function fakeTable(fail: (row: string) => { code: string } | null) {
  const saved: string[] = []
  const calls: number[] = []
  const insert = async (batch: string[]) => {
    calls.push(batch.length)
    const error = batch.map(fail).find(Boolean) ?? null
    if (!error) saved.push(...batch)
    return { error }
  }
  return { saved, calls, insert }
}

test('sans refus : tout est enregistré par lots', async () => {
  const table = fakeTable(() => null)
  const result = await insertSkippingOptedOut(['a', 'b', 'c', 'd', 'e'], 2, table.insert)
  assert.deepEqual(result, { inserted: 5, optedOut: 0, error: null })
  assert.deepEqual(table.calls, [2, 2, 1])
})

test('un échange refusé : le lot est repris ligne par ligne, les autres sont enregistrés', async () => {
  const table = fakeTable((row) => (row === 'opposé' ? optedOut : null))
  const result = await insertSkippingOptedOut(['a', 'opposé', 'b', 'c'], 3, table.insert)
  assert.deepEqual(result, { inserted: 3, optedOut: 1, error: null })
  assert.deepEqual(table.saved, ['a', 'b', 'c'])
})

test('une autre erreur arrête l’envoi, comme avant', async () => {
  const table = fakeTable((row) => (row === 'panne' ? other : null))
  const result = await insertSkippingOptedOut(['a', 'b', 'panne', 'c'], 2, table.insert)
  assert.equal(result.inserted, 2)
  assert.equal(result.optedOut, 0)
  assert.deepEqual(result.error, other)
  assert.deepEqual(table.saved, ['a', 'b'])
})

test('une autre erreur pendant la reprise ligne par ligne arrête aussi l’envoi', async () => {
  const table = fakeTable((row) => (row === 'opposé' ? optedOut : row === 'panne' ? other : null))
  const result = await insertSkippingOptedOut(['a', 'opposé', 'panne', 'b'], 4, table.insert)
  assert.deepEqual(result, { inserted: 1, optedOut: 1, error: other })
  assert.deepEqual(table.saved, ['a'])
})
