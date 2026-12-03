// Ajout et modification d'une fiche : les colonnes écrites (src/lib/services/company-rows.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/company-rows.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  companyColumns,
  directorContacts,
  newCompanyRow,
  type OfficialData,
  type ValidCompany,
} from '../services/company-rows.ts'

const now = new Date('2026-12-02T10:00:00.000Z')

// Fiche validée par le formulaire (champs vides : null)
function company(overrides: Partial<ValidCompany>): ValidCompany {
  return {
    name: 'Atelier Martin',
    website: null,
    registrationId: null,
    sector: null,
    sizeCategory: null,
    city: null,
    postalCode: null,
    stageId: null,
    sourceId: null,
    notes: null,
    estimatedAmount: null,
    nextAction: null,
    sourceUrl: null,
    ...overrides,
  } as ValidCompany
}

const official: OfficialData = {
  nafCode: '62.01Z',
  headcountCode: '11',
  foundedOn: '2015-03-01',
  finances: { revenue: 1_200_000, netIncome: 45_678.6, year: 2024 },
  directors: [{ firstName: 'Claire', lastName: 'Martin', role: 'Présidente' }],
}

test('ajout à la main : en démarche tout de suite, dans l’étape décidée par le service', () => {
  const row = newCompanyRow(company({}), { origin: 'manual', stageId: 'etape', official: null, now })
  assert.equal(row.origin, 'manual')
  assert.equal(row.name, 'Atelier Martin')
  assert.equal(row.stage_id, 'etape')
  assert.equal(row.engaged_at, now.toISOString())
  assert.equal(row.stack_detected_at, null)
  assert.equal('naf_code' in row, false)
})

test('« Commencer à prospecter » décoché : une découverte (pas en démarche)', () => {
  assert.equal(newCompanyRow(company({ startProspecting: false }), { origin: 'manual', stageId: null, official: null, now }).engaged_at, null)
})

test('technologies : la liste et sa date d’analyse ; liste vide, pas de date', () => {
  const withStack = newCompanyRow(company({ detectedStack: ['WordPress'] }), { origin: 'manual', stageId: null, official: null, now })
  assert.deepEqual(withStack.detected_stack, ['WordPress'])
  assert.equal(withStack.stack_detected_at, now.toISOString())
  assert.equal(newCompanyRow(company({ detectedStack: [] }), { origin: 'manual', stageId: null, official: null, now }).stack_detected_at, null)
})

test('pré-remplie depuis le registre : NAF, effectif, création et chiffres (résultat arrondi)', () => {
  const row = newCompanyRow(company({ registrationId: '123456789' }), { origin: 'manual', stageId: null, official, now })
  assert.equal(row.registration_id, '123456789')
  assert.equal(row.naf_code, '62.01Z')
  assert.equal(row.headcount_code, '11')
  assert.equal(row.founded_on, '2015-03-01')
  assert.equal(row.revenue, 1_200_000)
  assert.equal(row.net_income, 45_679)
  assert.equal(row.finances_year, 2024)
  const noFinances = newCompanyRow(company({}), { origin: 'manual', stageId: null, official: { ...official, finances: null }, now })
  assert.equal(noFinances.revenue, null)
  assert.equal(noFinances.net_income, null)
})

test('modification : seulement les champs fournis ; les options de l’ajout ne deviennent pas des colonnes', () => {
  assert.deepEqual(companyColumns({ nextAction: 'Relancer', estimatedAmount: 5000 }, now), {
    next_action: 'Relancer',
    estimated_amount: 5000,
  })
  // Retirer l'étape (null) est une modification
  assert.deepEqual(companyColumns({ stageId: null }, now), { stage_id: null })
  assert.deepEqual(companyColumns({ registryLookup: true, addDirectors: true, startProspecting: false }, now), {})
  assert.deepEqual(companyColumns({ detectedStack: [] }, now), { detected_stack: [], stack_detected_at: now.toISOString() })
})

test('dirigeants du registre : décideurs, source « recherche-entreprises »', () => {
  assert.deepEqual(directorContacts(official), [
    { first_name: 'Claire', last_name: 'Martin', role: 'Présidente', is_decision_maker: true, data_source: 'recherche-entreprises' },
  ])
})

test('ajoutée par un assistant IA : provenance « mcp » ; lien de l’annonce écrit (T7, T1)', () => {
  const row = newCompanyRow(company({ sourceUrl: 'https://exemple.fr/offre' }), { origin: 'mcp', stageId: null, official: null, now })
  assert.equal(row.origin, 'mcp')
  assert.equal(row.source_url, 'https://exemple.fr/offre')
  // Modification : lien effacé (T4) ; lien non fourni : colonne non touchée
  assert.deepEqual(companyColumns({ sourceUrl: null }, now), { source_url: null })
  assert.equal('source_url' in companyColumns({ city: 'Lille' }, now), false)
})
