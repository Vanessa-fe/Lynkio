// Client MCP minimal et test d'isolation des comptes, partagés par scripts/jeton-test.mjs (à la main) et
// scripts/integration/run.mjs (base Supabase locale, npm run test:integration). Les jetons ne sont jamais affichés.

/** Connexion par e-mail et mot de passe à une base Supabase (adresse et clé publique données) : le jeton */
export async function signIn({ url, anonKey }, email, password) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.access_token) throw new Error('Connexion refusée (e-mail ou mot de passe)')
  return { token: body.access_token, expiresIn: body.expires_in }
}

/** Réponse JSON-RPC, qu'elle arrive en JSON ou en flux (SSE) */
export async function rpcBody(response) {
  const text = await response.text()
  if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const data = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim())
    return data.length > 0 ? JSON.parse(data[data.length - 1]) : null
  }
  return text ? JSON.parse(text) : null
}

/** Client MCP minimal : une requête JSON-RPC par appel, réponse affichée (jamais le jeton) */
export function mcpClient(endpoint, token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-06-18',
  }
  let id = 0
  async function request(method, params) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    })
    return { status: response.status, body: await rpcBody(response) }
  }
  return {
    async initialize() {
      const { status, body } = await request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'jeton-test', version: '1.0.0' },
      })
      console.log(`\ninitialize → ${status}`)
      console.log(JSON.stringify(body?.result?.serverInfo ?? body, null, 2))
    },
    async listTools() {
      const { status, body } = await request('tools/list', {})
      console.log(`\ntools/list → ${status}`)
      const tools = body?.result?.tools
      console.log(JSON.stringify(tools ? tools.map(({ name, annotations }) => ({ name, annotations })) : body, null, 2))
    },
    /** Appelle un outil, affiche ses données (ou son erreur) et les rend */
    async callTool(name, args = {}) {
      const { status, body } = await request('tools/call', { name, arguments: args })
      const result = body?.result
      console.log(`\n${name} ${JSON.stringify(args)} → ${status}${result?.isError ? ' (erreur de l’outil)' : ''}`)
      const shown = result?.isError ? result.content?.[0]?.text : (result?.structuredContent ?? result ?? body)
      console.log(typeof shown === 'string' ? shown : JSON.stringify(shown, null, 2))
      return result?.isError ? null : result?.structuredContent
    },
    /** Même appel, sans rien afficher : { data } ou { error } */
    async callQuietly(name, args = {}) {
      const { status, body } = await request('tools/call', { name, arguments: args })
      const result = body?.result
      if (result && !result.isError) return { data: result.structuredContent }
      return { error: result?.content?.[0]?.text ?? `réponse ${status} sans résultat : ${JSON.stringify(body)}` }
    },
  }
}

/**
 * Isolation des comptes (étape 10, gestionnaire MCP partagé) : deux comptes, chacun avec sa fiche d'essai, puis
 * des appels entrelacés et lancés en même temps. Chaque réponse ne doit montrer que le compte et les fiches de
 * celui qui appelle. Rend { ok, total, problems }.
 */
export async function checkIsolation(endpoint, accounts, { rounds = 10 } = {}) {
  const sides = accounts.map(({ label, token }) => ({ label, client: mcpClient(endpoint, token) }))
  for (const side of sides) {
    await side.client.initialize()
    const me = await side.client.callQuietly('whoami')
    side.userId = me.data?.userId
    const added = await side.client.callQuietly('create_prospect', { company_name: `Essai isolation ${side.label}` })
    if (added.error) throw new Error(`Compte ${side.label} : fiche d’essai impossible (${added.error})`)
    console.log(`\nCompte ${side.label} : ${side.userId} ; fiche « Essai isolation ${side.label} » ${added.data.alreadyExisted ? 'déjà là' : 'créée'}`)
  }
  if (!sides[0].userId || sides[0].userId === sides[1].userId) throw new Error('Il faut deux comptes différents')

  const calls = []
  for (let round = 0; round < rounds; round++) {
    for (const side of sides) {
      calls.push(side.client.callQuietly('search_prospects', { query: 'essai isolation' }).then((reply) => ({ side, kind: 'search', reply })))
      calls.push(side.client.callQuietly('whoami').then((reply) => ({ side, kind: 'whoami', reply })))
    }
  }
  const replies = await Promise.all(calls)
  const problems = []
  for (const { side, kind, reply } of replies) {
    if (reply.error) {
      problems.push(`${side.label} ${kind} : ${reply.error}`)
    } else if (kind === 'whoami' && reply.data.userId !== side.userId) {
      problems.push(`${side.label} whoami : compte ${reply.data.userId} au lieu de ${side.userId}`)
    } else if (kind === 'search') {
      const names = reply.data.prospects.map((prospect) => prospect.name)
      if (!names.includes(`Essai isolation ${side.label}`) || names.some((name) => name !== `Essai isolation ${side.label}`)) {
        problems.push(`${side.label} search_prospects : ${JSON.stringify(names)}`)
      }
    }
  }
  console.log(
    problems.length === 0
      ? `\nIsolation : OK. ${replies.length} appels entrelacés et simultanés ; chaque compte n’a vu que lui-même et sa fiche.`
      : `\nIsolation : ÉCHEC (${problems.length} réponse(s) anormale(s)) :\n- ${problems.join('\n- ')}`
  )
  return { ok: problems.length === 0, total: replies.length, problems }
}
