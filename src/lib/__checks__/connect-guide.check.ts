// Guide « Connecter Claude à Filonea » (étape O6) : limites citées, adresse du serveur, étapes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLAN_LABELS, PLAN_LIMITS } from '../billing.ts'
import { CONNECT_EXAMPLES, CONNECT_GUIDE_PATH, CONNECT_STEPS, mcpLimitsSentence } from '../mcp/connect-guide.ts'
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
    `L’assistant peut faire jusqu’à 60 actions par minute et 1${NNBSP}000 par jour.`,
  )
})

test('limites différentes : une par offre', () => {
  const sentence = mcpLimitsSentence(
    { essentiel: { mcpCallsPerMinute: 30, mcpCallsPerDay: 500 }, pro: { mcpCallsPerMinute: 60, mcpCallsPerDay: 1000 } },
    PLAN_LABELS,
  )
  assert.equal(
    sentence,
    `L’assistant peut faire jusqu’à 30 actions par minute et 500 par jour avec l’offre Essentiel, et 60 actions par minute et 1${NNBSP}000 par jour avec l’offre Pro.`,
  )
})

test('adresse affichée = « resource » publiée en O3 (cas 1)', () => {
  assert.equal(mcpResourceUrl('https://filonea.fr'), 'https://filonea.fr/api/mcp')
})

test('guide générique : aucun nom d’assistant, autorisation dans Filonea', () => {
  assert.equal(CONNECT_GUIDE_PATH, '/connecter-assistant-ia')
  const text = [...CONNECT_STEPS.map((step) => `${step.title} ${step.detail}`), ...CONNECT_EXAMPLES].join(' ')
  // Règle de Vanessa (5/12) : ne jamais viser un seul assistant
  assert.doesNotMatch(text, /claude|chatgpt|anthropic|openai|gemini|mistral|copilot/i)
  for (const label of ['Ajouter un serveur MCP personnalisé', 'URL du serveur', 'Autoriser']) {
    assert.ok(text.includes(`« ${label} »`), `libellé manquant : ${label}`)
  }
})
