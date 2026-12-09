// Codes d'essai : forme et normalisation (la règle d'usage unique est testée en SQL, supabase/tests/trial_codes.sql).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/trial-codes.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isTrialCodeFormat, normalizeTrialCode } from '../trial-codes.ts'

test('Normalisation : majuscules, espaces retirés (comme normalize_trial_code en base)', () => {
  assert.equal(normalizeTrialCode(' filo-7kq2-m9xd '), 'FILO-7KQ2-M9XD')
  assert.equal(normalizeTrialCode('FILO - 7KQ2 - M9XD'), 'FILO-7KQ2-M9XD')
})

test('Format : FILO-XXXX-XXXX sans caractères ambigus', () => {
  assert.ok(isTrialCodeFormat('FILO-7KQ2-M9XD'))
  assert.ok(isTrialCodeFormat('filo-7kq2-m9xd'))
  assert.ok(!isTrialCodeFormat('FILO-7KQ2-M9X'))
  assert.ok(!isTrialCodeFormat('FILO-0KQ2-M9XD'), '0 exclu')
  assert.ok(!isTrialCodeFormat('FILO-IKQ2-M9XD'), 'I exclu')
  assert.ok(!isTrialCodeFormat('FILO-LKQ2-M9XD'), 'L exclu')
  assert.ok(!isTrialCodeFormat('FILO-OKQ2-M9XD'), 'O exclu')
  assert.ok(!isTrialCodeFormat(''))
})

test('Même alphabet que generate_trial_codes (migration 00115)', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/00115_trial_campaigns_cap.sql', import.meta.url), 'utf8')
  const alphabet = sql.match(/c_alphabet CONSTANT TEXT := '([A-Z0-9]+)'/)?.[1]
  assert.ok(alphabet, 'alphabet introuvable dans la migration')
  assert.equal(alphabet.length, 31)
  for (const char of alphabet) assert.ok(isTrialCodeFormat(`FILO-${char.repeat(4)}-${char.repeat(4)}`), `${char} refusé`)
})
