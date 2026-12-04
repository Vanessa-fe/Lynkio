// Appels d'outils du serveur MCP (étape 10) : lire l'appel dans la requête, son résultat dans la réponse, décider
// s'il peut avoir lieu (compte actif, limites de l'offre), et la ligne du journal mcp_tool_calls. Fonctions pures
// (sauf recordToolCall, qui écrit avec le client qu'on lui donne), sans import à l'exécution : testées par
// `npm run check` (src/lib/__checks__/mcp-calls.check.ts).

/** Code d'erreur d'un outil, porté dans le champ technique `_meta` de sa réponse (invisible pour la conversation) */
export const ERROR_META_KEY = 'filonea/error'

const TOOL_NAME = /^[a-z_]{1,64}$/
const ERROR_CODE = /^[a-z_]{1,40}$/

export type JsonRpcId = string | number | null

/** Appel d'outil (tools/call) dans le corps d'une requête JSON-RPC ; null pour tout le reste (initialize, liste…) */
export function toolCallOf(body: unknown): { id: JsonRpcId; tool: string } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const message = body as { method?: unknown; id?: unknown; params?: unknown }
  if (message.method !== 'tools/call') return null
  const params = (message.params ?? {}) as { name?: unknown }
  const id = typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null
  return { id, tool: typeof params.name === 'string' ? params.name : '' }
}

/** Message JSON-RPC d'une réponse, qu'elle arrive en JSON ou en flux (un message par « data: ») */
export function rpcMessageOf(text: string, contentType: string | null): unknown {
  try {
    if ((contentType ?? '').includes('text/event-stream')) {
      const data = text.split('\n').filter((line) => line.startsWith('data:'))
      const last = data[data.length - 1]
      return last ? JSON.parse(last.slice(5).trim()) : null
    }
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

export type CallOutcome = { ok: true; errorCode: null } | { ok: false; errorCode: string }

const fail = (errorCode: string): CallOutcome => ({ ok: false, errorCode })

/**
 * Réussite ou code d'erreur d'un appel, d'après la réponse : le code posé par l'outil (_meta), une entrée refusée
 * par le SDK, un outil inconnu, une erreur du protocole. Une réponse illisible compte comme une erreur inattendue.
 */
export function outcomeOf(message: unknown): CallOutcome {
  if (!message || typeof message !== 'object') return fail('unexpected')
  const { result, error } = message as { result?: unknown; error?: { message?: unknown } }
  if (error) {
    return typeof error.message === 'string' && /^Tool .+ (not found|disabled)$/.test(error.message)
      ? fail('unknown_tool')
      : fail('protocol_error')
  }
  if (!result || typeof result !== 'object') return fail('unexpected')
  const { isError, content, _meta } = result as { isError?: unknown; content?: unknown; _meta?: Record<string, unknown> }
  if (isError !== true) return { ok: true, errorCode: null }
  const code = _meta?.[ERROR_META_KEY]
  if (typeof code === 'string' && ERROR_CODE.test(code)) return fail(code)
  const text = Array.isArray(content) ? (content[0] as { text?: unknown } | undefined)?.text : undefined
  return typeof text === 'string' && text.startsWith('Input validation error') ? fail('invalid_input') : fail('unexpected')
}

export type GateInput = {
  // Règle d'accès de l'app (getAccess) : compte offert, abonnement, essai en cours
  accessAllowed: boolean
  accessMessage: string
  // Compteurs de la base (hit_my_mcp_call) : encore sous la limite de la minute, du jour
  minuteOk: boolean
  dayOk: boolean
  limits: { perMinute: number; perDay: number }
}

/** Abonnement tel que hit_my_mcp_call le rend (mêmes champs que BillingState de lib/billing.ts) */
export type GateBilling = { exempt: boolean; plan: string | null; status: string | null; trial_ends_at: string }

/**
 * Réponse de hit_my_mcp_call (00110) : l'abonnement (null sans ligne) et les appels comptés dans chaque fenêtre ;
 * depuis 00112, si la session du jeton existe encore (champ absent, base pas encore à jour : ouverte)
 */
export type CallGateState = { billing: GateBilling | null; minuteHits: number; dayHits: number; sessionActive: boolean }

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

/** Lit la réponse de hit_my_mcp_call ; null si elle est illisible (l'appelant laisse alors passer, voir gate.ts) */
export function callGateStateOf(raw: unknown): CallGateState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { billing, minute_hits, day_hits, session_active } = raw as {
    billing?: unknown
    minute_hits?: unknown
    day_hits?: unknown
    session_active?: unknown
  }
  if (!isCount(minute_hits) || !isCount(day_hits)) return null
  if (session_active !== undefined && typeof session_active !== 'boolean') return null
  const sessionActive = session_active !== false
  if (billing === null || billing === undefined) return { billing: null, minuteHits: minute_hits, dayHits: day_hits, sessionActive }
  if (typeof billing !== 'object' || Array.isArray(billing)) return null
  const b = billing as Record<string, unknown>
  if (typeof b.exempt !== 'boolean' || !isTextOrNull(b.plan) || !isTextOrNull(b.status) || typeof b.trial_ends_at !== 'string') return null
  return {
    billing: { exempt: b.exempt, plan: b.plan, status: b.status, trial_ends_at: b.trial_ends_at },
    minuteHits: minute_hits,
    dayHits: day_hits,
    sessionActive,
  }
}

export type GateDecision =
  | { allowed: true }
  | { allowed: false; code: 'account_inactive' | 'rate_limited' | 'session_closed'; message: string }

const formatCount = (count: number) => new Intl.NumberFormat('fr-FR').format(count).replace(/ /g, ' ')

/** L'appel peut-il avoir lieu ? Compte inactif d'abord (le dire est plus utile que « trop d'appels »), puis limites */
export function gateDecision(input: GateInput): GateDecision {
  if (!input.accessAllowed) return { allowed: false, code: 'account_inactive', message: input.accessMessage }
  if (!input.minuteOk) {
    return {
      allowed: false,
      code: 'rate_limited',
      message: `Trop d’appels en peu de temps (${formatCount(input.limits.perMinute)} par minute) : réessaie dans une minute.`,
    }
  }
  if (!input.dayOk) {
    return {
      allowed: false,
      code: 'rate_limited',
      message: `Limite du jour atteinte (${formatCount(input.limits.perDay)} appels) : réessaie demain.`,
    }
  }
  return { allowed: true }
}

/** Réponse JSON-RPC d'un appel refusé avant d'atteindre l'outil (même forme qu'une erreur d'outil) */
export function refusedCallResponse(id: JsonRpcId, decision: Extract<GateDecision, { allowed: false }>) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result: {
      content: [{ type: 'text' as const, text: decision.message }],
      isError: true,
      _meta: { [ERROR_META_KEY]: decision.code },
    },
  }
}

export type ToolCallRow = {
  tool: string
  ok: boolean
  error_code: string | null
  duration_ms: number
  client_id: string | null
}

/**
 * Ligne du journal : l'outil, la réussite, le code d'erreur, la durée, l'application. Rien d'autre, et surtout
 * pas les arguments. Un outil inconnu (ou un nom illisible) est noté « unknown » : le nom demandé n'est pas recopié.
 */
export function toolCallRow(input: { tool: string; outcome: CallOutcome; durationMs: number; clientId: string | null }): ToolCallRow {
  const known = input.outcome.errorCode !== 'unknown_tool' && TOOL_NAME.test(input.tool)
  return {
    tool: known ? input.tool : 'unknown',
    ok: input.outcome.ok,
    error_code: input.outcome.errorCode,
    duration_ms: Math.min(600_000, Math.max(0, Math.round(input.durationMs))),
    client_id: input.clientId ? input.clientId.slice(0, 200) : null,
  }
}

/** Ce que recordToolCall utilise du client Supabase (lié au jeton de l'utilisatrice) */
export type CallLogClient = {
  from(table: 'mcp_tool_calls'): { insert(row: ToolCallRow): PromiseLike<{ error: unknown }> }
}

/**
 * Écrit la ligne « au mieux » (décision du 4/12) : un échec est journalisé sur le serveur et n'empêche jamais la
 * réponse de l'outil d'arriver à l'assistant. Ne lève jamais d'erreur.
 */
export async function recordToolCall(client: CallLogClient, row: ToolCallRow): Promise<void> {
  try {
    const { error } = await client.from('mcp_tool_calls').insert(row)
    if (error) console.error('MCP call log error:', error)
  } catch (error) {
    console.error('MCP call log error:', error instanceof Error ? error.message : 'unknown error')
  }
}
