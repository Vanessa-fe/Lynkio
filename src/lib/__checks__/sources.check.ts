// Source d'une fiche retrouvée par son nom (src/lib/services/sources.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/sources.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LINKEDIN_SOURCE, matchSourceName } from '../services/sources.ts'

const sources = [
  { id: 'li', name: 'LinkedIn' },
  { id: 'malt', name: 'Malt' },
  { id: 'bao', name: 'Bouche-à-oreille' },
  { id: 'res', name: 'Réseau  pro' },
  { id: 'pct', name: '100 % recommandation' },
]

test('même nom, à la casse, aux accents et aux espaces près : retrouvée (T5)', () => {
  assert.equal(matchSourceName(sources, 'linkedin')?.id, 'li')
  assert.equal(matchSourceName(sources, LINKEDIN_SOURCE)?.id, 'li')
  assert.equal(matchSourceName(sources, '  MALT ')?.id, 'malt')
  assert.equal(matchSourceName(sources, 'bouche-a-oreille')?.id, 'bao')
  assert.equal(matchSourceName(sources, 'reseau pro')?.id, 'res')
})

test('nom inconnu, approchant ou vide : aucune source (jamais créée) (T6)', () => {
  assert.equal(matchSourceName(sources, 'Welcome to the Jungle'), null)
  assert.equal(matchSourceName(sources, 'Link'), null)
  assert.equal(matchSourceName(sources, 'bouche a oreille'), null)
  assert.equal(matchSourceName(sources, ''), null)
  assert.equal(matchSourceName(sources, null), null)
  assert.equal(matchSourceName([], 'LinkedIn'), null)
})

test('% et _ pris à la lettre, jamais comme des jokers (T6)', () => {
  assert.equal(matchSourceName(sources, '%'), null)
  assert.equal(matchSourceName(sources, 'M_lt'), null)
  assert.equal(matchSourceName(sources, '100 % recommandation')?.id, 'pct')
})
