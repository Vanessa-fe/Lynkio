// Règle unique des doublons, côté TypeScript : les candidats partent avec les noms de colonnes de la base, et
// les correspondances reviennent dans l'ordre des candidats (la règle elle-même est testée en SQL :
// supabase/tests/company_match.sql).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/company-match.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isCertainMatch, toMatches, toRefs, toSqlCandidates } from '../../../supabase/functions/_shared/company-match.ts'

test('les candidats sont traduits pour la fonction SQL, champs absents à null', () => {
  assert.deepEqual(
    toSqlCandidates([
      { name: 'Acme', website: 'acme.fr', registrationId: '123456789', country: 'FR', excludeId: 'x' },
      { name: 'Dupont' },
    ]),
    [
      { name: 'Acme', website: 'acme.fr', registration_id: '123456789', country: 'FR', exclude_id: 'x' },
      { name: 'Dupont', website: null, registration_id: null, country: null, exclude_id: null },
    ]
  )
})

test('une correspondance par candidat, à sa place ; null pour un candidat inconnu', () => {
  const matches = toMatches(
    [
      { candidate_index: 2, company_id: 'c', company_name: 'Gamma', matched_by: 'name' },
      { candidate_index: 0, company_id: 'a', company_name: 'Alpha', matched_by: 'registration' },
    ],
    3
  )
  assert.deepEqual(matches, [
    { companyId: 'a', name: 'Alpha', matchedBy: 'registration' },
    null,
    { companyId: 'c', name: 'Gamma', matchedBy: 'name' },
  ])
})

test('une ligne hors des candidats ou de méthode inconnue est ignorée', () => {
  const matches = toMatches(
    [
      { candidate_index: 5, company_id: 'z', company_name: 'Hors liste', matched_by: 'domain' },
      { candidate_index: 0, company_id: 'y', company_name: 'Inconnue', matched_by: 'phone' },
    ],
    1
  )
  assert.deepEqual(matches, [null])
})

test('identifiant officiel et site sont certains ; le nom est seulement probable', () => {
  assert.equal(isCertainMatch({ companyId: 'a', name: 'A', matchedBy: 'registration' }), true)
  assert.equal(isCertainMatch({ companyId: 'a', name: 'A', matchedBy: 'domain' }), true)
  assert.equal(isCertainMatch({ companyId: 'a', name: 'A', matchedBy: 'name' }), false)
  assert.equal(isCertainMatch(null), false)
})

test('références d’un lot : fiches et lignes plus haut, par préférence', () => {
  const refs = toRefs(
    [
      { candidate_index: 2, preference: 2, matched_by: 'name', company_id: null, company_name: null, earlier_index: 1 },
      { candidate_index: 2, preference: 1, matched_by: 'name', company_id: 'a', company_name: 'Acme', earlier_index: null },
      { candidate_index: 1, preference: 1, matched_by: 'registration', company_id: null, company_name: null, earlier_index: 0 },
    ],
    3
  )
  assert.deepEqual(refs, [
    [],
    [{ matchedBy: 'registration', earlierIndex: 0 }],
    [
      { matchedBy: 'name', companyId: 'a', companyName: 'Acme' },
      { matchedBy: 'name', earlierIndex: 1 },
    ],
  ])
})

test('une référence impossible est ignorée (ligne plus bas, hors lot, méthode inconnue)', () => {
  const refs = toRefs(
    [
      { candidate_index: 0, preference: 1, matched_by: 'name', company_id: null, company_name: null, earlier_index: 1 },
      { candidate_index: 1, preference: 1, matched_by: 'name', company_id: null, company_name: null, earlier_index: 1 },
      { candidate_index: 5, preference: 1, matched_by: 'domain', company_id: 'z', company_name: 'Z', earlier_index: null },
      { candidate_index: 1, preference: 2, matched_by: 'phone', company_id: 'y', company_name: 'Y', earlier_index: null },
    ],
    2
  )
  assert.deepEqual(refs, [[], []])
})
