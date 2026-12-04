// Appels d'outils du serveur MCP (src/lib/mcp/calls.ts) : lecture de l'appel et du résultat, décision (compte,
// limites), ligne du journal, écriture au mieux. Lancer : node --experimental-strip-types --test src/lib/__checks__/mcp-calls.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  callGateStateOf,
  ERROR_META_KEY,
  gateDecision,
  outcomeOf,
  recordToolCall,
  refusedCallResponse,
  rpcMessageOf,
  toolCallOf,
  toolCallRow,
  type CallLogClient,
  type ToolCallRow,
} from '../mcp/calls.ts'

test('appel d’outil : tools/call seulement ; connexion et liste ne comptent pas (E5)', () => {
  assert.deepEqual(toolCallOf({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'search_prospects', arguments: { query: 'x' } } }), {
    id: 7,
    tool: 'search_prospects',
  })
  assert.deepEqual(toolCallOf({ jsonrpc: '2.0', id: 'a', method: 'tools/call', params: {} }), { id: 'a', tool: '' })
  for (const body of [
    { method: 'initialize', id: 1 },
    { method: 'tools/list', id: 2 },
    { method: 'notifications/initialized' },
    [{ method: 'tools/call', id: 1, params: { name: 'whoami' } }],
    null,
    undefined,
    'tools/call',
  ]) {
    assert.equal(toolCallOf(body), null, JSON.stringify(body))
  }
})

test('message de la réponse, en JSON ou en flux', () => {
  const message = { jsonrpc: '2.0', id: 1, result: { content: [] } }
  assert.deepEqual(rpcMessageOf(JSON.stringify(message), 'application/json'), message)
  assert.deepEqual(rpcMessageOf(`event: message\ndata: ${JSON.stringify(message)}\n\n`, 'text/event-stream'), message)
  assert.equal(rpcMessageOf('pas du json', 'application/json'), null)
  assert.equal(rpcMessageOf('', 'application/json'), null)
})

const result = (overrides: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'x' }], ...overrides } })

test('résultat : réussite, code posé par l’outil, entrée refusée, outil inconnu, protocole (E1 à E4)', () => {
  assert.deepEqual(outcomeOf(result({ structuredContent: {} })), { ok: true, errorCode: null })
  assert.deepEqual(outcomeOf(result({ isError: true, _meta: { [ERROR_META_KEY]: 'not_found' } })), { ok: false, errorCode: 'not_found' })
  assert.deepEqual(
    outcomeOf(result({ isError: true, content: [{ type: 'text', text: 'Input validation error: Invalid arguments for tool x' }] })),
    { ok: false, errorCode: 'invalid_input' }
  )
  assert.deepEqual(outcomeOf({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Tool delete_everything not found' } }), {
    ok: false,
    errorCode: 'unknown_tool',
  })
  assert.deepEqual(outcomeOf({ jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'Invalid Request' } }), {
    ok: false,
    errorCode: 'protocol_error',
  })
  // Code illisible, erreur sans code, réponse illisible : erreur inattendue
  assert.deepEqual(outcomeOf(result({ isError: true, _meta: { [ERROR_META_KEY]: 'Drop Table' } })), { ok: false, errorCode: 'unexpected' })
  assert.deepEqual(outcomeOf(result({ isError: true })), { ok: false, errorCode: 'unexpected' })
  assert.deepEqual(outcomeOf(null), { ok: false, errorCode: 'unexpected' })
})

const limits = { perMinute: 60, perDay: 1000 }
const open = { accessAllowed: true, accessMessage: 'Essai terminé', minuteOk: true, dayOk: true, limits }

test('décision : compte inactif d’abord, puis minute, puis jour (E6, E7, E8)', () => {
  assert.deepEqual(gateDecision(open), { allowed: true })
  assert.deepEqual(gateDecision({ ...open, accessAllowed: false, minuteOk: false }), {
    allowed: false,
    code: 'account_inactive',
    message: 'Essai terminé',
  })
  const minute = gateDecision({ ...open, minuteOk: false, dayOk: false })
  assert.equal(minute.allowed, false)
  assert.ok(!minute.allowed && minute.code === 'rate_limited' && minute.message.includes('60 par minute'))
  const day = gateDecision({ ...open, dayOk: false })
  assert.ok(!day.allowed && day.code === 'rate_limited' && day.message.includes('1 000 appels') && day.message.includes('demain'))
})

test('appel refusé : même forme qu’une erreur d’outil, avec son code', () => {
  const response = refusedCallResponse(9, { allowed: false, code: 'rate_limited', message: 'Trop d’appels' })
  assert.deepEqual(response, {
    jsonrpc: '2.0',
    id: 9,
    result: { content: [{ type: 'text', text: 'Trop d’appels' }], isError: true, _meta: { [ERROR_META_KEY]: 'rate_limited' } },
  })
  assert.deepEqual(outcomeOf(response), { ok: false, errorCode: 'rate_limited' })
})

test('ligne du journal : jamais les arguments ; outil inconnu non recopié ; durée bornée (E1, E4)', () => {
  const row = toolCallRow({ tool: 'search_prospects', outcome: { ok: true, errorCode: null }, durationMs: 41.6, clientId: 'filonea-session' })
  assert.deepEqual(row, { tool: 'search_prospects', ok: true, error_code: null, duration_ms: 42, client_id: 'filonea-session' })
  assert.deepEqual(Object.keys(row).sort(), ['client_id', 'duration_ms', 'error_code', 'ok', 'tool'])
  assert.equal(toolCallRow({ tool: 'delete_everything', outcome: { ok: false, errorCode: 'unknown_tool' }, durationMs: 3, clientId: null }).tool, 'unknown')
  assert.equal(toolCallRow({ tool: 'Rm -Rf; --', outcome: { ok: false, errorCode: 'invalid_input' }, durationMs: 3, clientId: null }).tool, 'unknown')
  assert.equal(toolCallRow({ tool: '', outcome: { ok: false, errorCode: 'invalid_input' }, durationMs: 3, clientId: null }).tool, 'unknown')
  assert.equal(toolCallRow({ tool: 'whoami', outcome: { ok: true, errorCode: null }, durationMs: -5, clientId: null }).duration_ms, 0)
  assert.equal(toolCallRow({ tool: 'whoami', outcome: { ok: true, errorCode: null }, durationMs: 9e9, clientId: null }).duration_ms, 600_000)
  assert.equal(toolCallRow({ tool: 'whoami', outcome: { ok: true, errorCode: null }, durationMs: 1, clientId: 'x'.repeat(300) }).client_id?.length, 200)
})

test('journal « au mieux » : une écriture refusée ou en panne ne lève jamais d’erreur (E17)', async () => {
  const row: ToolCallRow = { tool: 'whoami', ok: true, error_code: null, duration_ms: 1, client_id: null }
  const written: ToolCallRow[] = []
  const working: CallLogClient = { from: () => ({ insert: async (value) => (written.push(value), { error: null }) }) }
  const refusing: CallLogClient = { from: () => ({ insert: async () => ({ error: { code: '42501', message: 'refusé' } }) }) }
  const crashing: CallLogClient = {
    from: () => ({
      insert: () => {
        throw new Error('réseau coupé')
      },
    }),
  }
  const errors = console.error
  console.error = () => {}
  try {
    await recordToolCall(working, row)
    assert.deepEqual(written, [row])
    await assert.doesNotReject(recordToolCall(refusing, row))
    await assert.doesNotReject(recordToolCall(crashing, row))
  } finally {
    console.error = errors
  }
})

test('réponse de hit_my_mcp_call : session du jeton ouverte ou fermée (00112)', () => {
  const counts = { billing: null, minute_hits: 1, day_hits: 1 }
  assert.equal(callGateStateOf({ ...counts, session_active: true })?.sessionActive, true)
  assert.equal(callGateStateOf({ ...counts, session_active: false })?.sessionActive, false)
  // Base pas encore à jour (00110 seule) : champ absent, session considérée ouverte
  assert.equal(callGateStateOf(counts)?.sessionActive, true)
  // Valeur inattendue : réponse illisible (l'appelant laisse passer, comme avant)
  assert.equal(callGateStateOf({ ...counts, session_active: 'false' }), null)
  assert.equal(callGateStateOf({ ...counts, session_active: null }), null)
})

test('réponse de hit_my_mcp_call : abonnement et compteurs, ou null si illisible (00110)', () => {
  const billing = { exempt: false, plan: 'essentiel', status: 'active', trial_ends_at: '2026-12-01T00:00:00+00:00' }
  assert.deepEqual(callGateStateOf({ billing, minute_hits: 3, day_hits: 120 }), { billing, minuteHits: 3, dayHits: 120, sessionActive: true })
  // Sans ligne d'abonnement : billing null (getAccess laisse alors entrer)
  assert.deepEqual(callGateStateOf({ billing: null, minute_hits: 1, day_hits: 1 }), { billing: null, minuteHits: 1, dayHits: 1, sessionActive: true })
  assert.deepEqual(callGateStateOf({ billing: { ...billing, plan: null, status: null }, minute_hits: 61, day_hits: 1001 }), {
    billing: { ...billing, plan: null, status: null },
    minuteHits: 61,
    dayHits: 1001,
    sessionActive: true,
  })
  // Seuls les champs attendus sont gardés
  assert.deepEqual(callGateStateOf({ billing: { ...billing, stripe_customer_id: 'cus_x' }, minute_hits: 1, day_hits: 1 })?.billing, billing)
  for (const raw of [
    null,
    undefined,
    'x',
    [],
    { billing },
    { billing, minute_hits: '3', day_hits: 1 },
    { billing, minute_hits: -1, day_hits: 1 },
    { billing, minute_hits: 1.5, day_hits: 1 },
    { billing: 'pro', minute_hits: 1, day_hits: 1 },
    { billing: { ...billing, exempt: 'false' }, minute_hits: 1, day_hits: 1 },
    { billing: { ...billing, trial_ends_at: null }, minute_hits: 1, day_hits: 1 },
    { billing: { ...billing, plan: 3 }, minute_hits: 1, day_hits: 1 },
  ]) {
    assert.equal(callGateStateOf(raw), null, JSON.stringify(raw))
  }
})
