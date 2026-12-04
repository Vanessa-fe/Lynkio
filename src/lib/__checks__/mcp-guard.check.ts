// Garde-fou du serveur MCP : jamais de clé service_role dans son code (règle du plan, docs/mcp-plan.md).
// Chaque requête utilise un client lié au jeton de l'utilisatrice. Ce test échoue si un fichier du serveur MCP lit la
// clé service_role ou importe un client « admin ».
// Lancer : node --experimental-strip-types --test src/lib/__checks__/mcp-guard.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../../../', import.meta.url).pathname

// Fichiers du serveur MCP, et ce qu'il appelle directement
const MCP_PATHS = [
  'src/app/api/mcp',
  'src/lib/mcp',
  'src/lib/supabase/token.ts',
  'src/lib/services/account.ts',
  'src/lib/services/clock.ts',
  'src/lib/services/companies.ts',
  'src/lib/services/company-rows.ts',
  'src/lib/services/contacts.ts',
  'src/lib/services/interactions.ts',
  'src/lib/services/pipeline.ts',
  'src/lib/services/prospect-intake.ts',
  'src/lib/services/prospect-reads.ts',
  'src/lib/services/prospect-read-rows.ts',
  'src/lib/services/prospect-rows.ts',
  'src/lib/services/prospects.ts',
  'src/lib/services/reminders.ts',
  'src/lib/services/sources.ts',
  'src/lib/services/write-rules.ts',
  'scripts/jeton-test.mjs',
]

function files(path: string): string[] {
  const full = join(ROOT, path)
  if (statSync(full).isFile()) return [full]
  return readdirSync(full).flatMap((entry) => files(join(path, entry)))
}

const FORBIDDEN = [/SERVICE_ROLE_KEY/, /SUPABASE_SECRET/, /sb_secret_/, /createAdminClient/, /from ['"][^'"]*admin['"]/]

test('aucun fichier du serveur MCP ne lit la clé service_role ni un client admin (M9)', () => {
  const checked = MCP_PATHS.flatMap(files)
  assert.ok(checked.length >= 5, 'fichiers du serveur MCP introuvables')
  for (const file of checked) {
    const source = readFileSync(file, 'utf8')
    for (const pattern of FORBIDDEN) assert.doesNotMatch(source, pattern, `${file} : ${pattern}`)
  }
})
