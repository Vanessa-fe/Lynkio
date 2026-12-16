import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brevoListIds, SIGNUP_LIST_ID } from '../brevo-lists.ts'

test('sans campagne : seulement Inscrits Filonea', () => {
  assert.deepEqual(brevoListIds([]), [SIGNUP_LIST_ID])
  assert.deepEqual(brevoListIds(undefined), [SIGNUP_LIST_ID])
})

test('avec la liste de la campagne : les deux', () => {
  assert.deepEqual(brevoListIds([6]), [SIGNUP_LIST_ID, 6])
})

test('sans doublon, valeurs invalides ignorées', () => {
  assert.deepEqual(brevoListIds([SIGNUP_LIST_ID, 6, 6, '7', -1, 1.5, null]), [SIGNUP_LIST_ID, 6])
})
