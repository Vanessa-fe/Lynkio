// Guide « Connecter Claude à Filonea » (étape O6) : limites citées, adresse du serveur, étapes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLAN_LABELS, PLAN_LIMITS } from '../billing.ts'
import { CONNECT_GUIDE_PATH, CONNECT_STEPS, mcpLimitsSentence } from '../mcp/connect-guide.ts'
import { mcpResourceUrl } from '../mcp/resource-metadata.ts'

const NNBSP = ' ' // séparateur des milliers en français

test('limites citées = PLAN_LIMITS (cas 3)', () => {
  const { mcpCallsPerMinute, mcpCallsPerDay } = PLAN_LIMITS.pro
  const sentence = mcpLimitsSentence(PLAN_LIMITS, PLAN_LABELS)
  assert.ok(sentence.includes(`${mcpCallsPerMinute} actions par minute`), sentence)
  assert.ok(sentence.includes(new Intl.NumberFormat('fr-FR').format(mcpCallsPerDay)), sentence)
})

test('mêmes limites partout : une seule phrase, sans nom d’offre', () => {
  const same = { mcpCallsPerMinute: 60, mcpCallsPerDay: 1000 }
  assert.equal(
    mcpLimitsSentence({ essentiel: same, pro: same }, PLAN_LABELS),
    `Claude peut faire jusqu’à 60 actions par minute et 1${NNBSP}000 par jour.`,
  )
})

test('limites différentes : une par offre', () => {
  const sentence = mcpLimitsSentence(
    { essentiel: { mcpCallsPerMinute: 30, mcpCallsPerDay: 500 }, pro: { mcpCallsPerMinute: 60, mcpCallsPerDay: 1000 } },
    PLAN_LABELS,
  )
  assert.equal(
    sentence,
    `Claude peut faire jusqu’à 30 actions par minute et 500 par jour avec l’offre Essentiel, et 60 actions par minute et 1${NNBSP}000 par jour avec l’offre Pro.`,
  )
})

test('adresse affichée = « resource » publiée en O3 (cas 1)', () => {
  assert.equal(mcpResourceUrl('https://filonea.fr'), 'https://filonea.fr/api/mcp')
})

test('étapes : libellés de Claude en français, l’autorisation passe par Filonea', () => {
  assert.equal(CONNECT_GUIDE_PATH, '/connecter-claude')
  const text = CONNECT_STEPS.map((step) => `${step.title} ${step.detail}`).join(' ')
  for (const label of ['Connecteurs', 'Ajouter un connecteur personnalisé', 'URL du serveur', 'Continuer', 'Autoriser']) {
    assert.ok(text.includes(`« ${label} »`), `libellé manquant : ${label}`)
  }
})
