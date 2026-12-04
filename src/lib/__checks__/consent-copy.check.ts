// Page de consentement OAuth (étape O2) : chaque outil MCP y est annoncé ; adresses de retour.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { CONSENT_TOOL_LINES, isFollowableRedirect, redirectHostOf } from '../mcp/consent-copy.ts'

const TOOLS_DIR = join(import.meta.dirname, '..', 'mcp', 'tools')

function registeredTools(): string[] {
  const names: string[] = []
  for (const file of readdirSync(TOOLS_DIR).filter((name) => name.endsWith('.ts'))) {
    const source = readFileSync(join(TOOLS_DIR, file), 'utf8')
    for (const match of source.matchAll(/registerTool\(\s*'([a-z_]+)'/g)) names.push(match[1])
  }
  return names.sort()
}

test('chaque outil MCP a sa ligne sur la page de consentement, et seulement eux', () => {
  const tools = registeredTools()
  assert.ok(tools.length >= 7, `outils trouvés : ${tools.join(', ')}`)
  assert.deepEqual(Object.keys(CONSENT_TOOL_LINES).sort(), tools)
})

test('hôte de retour affiché', () => {
  assert.equal(redirectHostOf('https://claude.ai/api/mcp/auth_callback'), 'claude.ai')
  assert.equal(redirectHostOf('http://localhost:6274/oauth/callback'), 'localhost:6274')
  assert.equal(redirectHostOf('cursor://anysphere.cursor-retrieval/oauth/callback'), 'anysphere.cursor-retrieval')
  assert.equal(redirectHostOf('pas une adresse'), null)
})

test('adresse de retour suivie seulement si elle ne peut pas exécuter de code', () => {
  assert.equal(isFollowableRedirect('https://claude.ai/api/mcp/auth_callback?code=x&state=y'), true)
  assert.equal(isFollowableRedirect('http://localhost:9/callback?error=access_denied'), true)
  assert.equal(isFollowableRedirect('cursor://callback?code=x'), true)
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '', '/relative']) {
    assert.equal(isFollowableRedirect(bad), false, bad)
  }
})
