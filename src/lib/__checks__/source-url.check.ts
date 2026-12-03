// Lien de l'annonce d'une fiche (src/lib/source-url.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/source-url.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_SOURCE_URL_LENGTH, normalizeSourceUrl } from '../source-url.ts'

test('lien complet : gardé tel quel ; vide : pas de lien (T1, T4)', () => {
  assert.deepEqual(normalizeSourceUrl('https://exemple.fr/offres/42?ref=a#haut'), { value: 'https://exemple.fr/offres/42?ref=a#haut' })
  assert.deepEqual(normalizeSourceUrl('  http://exemple.fr/offre  '), { value: 'http://exemple.fr/offre' })
  assert.deepEqual(normalizeSourceUrl(''), { value: null })
  assert.deepEqual(normalizeSourceUrl('   '), { value: null })
  assert.deepEqual(normalizeSourceUrl(null), { value: null })
})

test('lien sans protocole : https:// devant, comme pour le site (T2)', () => {
  assert.deepEqual(normalizeSourceUrl('exemple.fr/offre'), { value: 'https://exemple.fr/offre' })
  assert.deepEqual(normalizeSourceUrl('www.malt.fr/p/42'), { value: 'https://www.malt.fr/p/42' })
  // Un port n'est pas un protocole
  assert.deepEqual(normalizeSourceUrl('exemple.fr:8080/offre'), { value: 'https://exemple.fr:8080/offre' })
})

test('lien dangereux, illisible ou trop long : refusé (T3)', () => {
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'mailto:a@b.fr', 'ftp://exemple.fr/x', 'data:text/html,x', 'pas un lien', 'https://exemple.fr/une offre', 'https://']) {
    assert.ok('error' in normalizeSourceUrl(bad), bad)
  }
  const long = 'https://exemple.fr/' + 'a'.repeat(MAX_SOURCE_URL_LENGTH)
  assert.match((normalizeSourceUrl(long) as { error: string }).error, /trop long/)
  // Juste à la limite : accepté
  const limit = 'https://exemple.fr/' + 'a'.repeat(MAX_SOURCE_URL_LENGTH - 'https://exemple.fr/'.length)
  assert.equal((normalizeSourceUrl(limit) as { value: string }).value.length, MAX_SOURCE_URL_LENGTH)
})
