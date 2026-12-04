// Syntaxe de toutes les fonctions Edge (supabase/functions), avant un déploiement. `npm run typecheck` ne couvre pas
// ce dossier (code Deno), et Supabase refuse au déploiement une fonction qui ne se lit pas (vu le 4/12 : un import
// placé au milieu d'un autre dans company-deep-dive et signal-advisor, #238).
// Seulement la syntaxe (analyseur TypeScript, sans les types : les imports Deno ne sont pas résolus ici).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/edge-syntax.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

const ROOT = new URL('../../../', import.meta.url).pathname
const FUNCTIONS = join(ROOT, 'supabase/functions')

/** Fichiers .ts et .tsx du dossier, sous-dossiers compris */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Erreurs de syntaxe d'un code source (vide si le code se lit) */
function syntaxErrors(code: string, fileName: string): string[] {
  const { diagnostics = [] } = ts.transpileModule(code, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve },
  })
  return diagnostics.map((diagnostic) => {
    const where =
      diagnostic.file && diagnostic.start !== undefined
        ? `:${diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1}`
        : ''
    return `${fileName}${where} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`
  })
}

test('le contrôle repère un import placé au milieu d’un autre (erreur du 4/12)', () => {
  const broken = "import {\nimport { a } from './a.ts'\n  b,\n} from './b.ts'\n"
  assert.ok(syntaxErrors(broken, 'cassé.ts').length > 0)
  assert.deepEqual(syntaxErrors("import { a } from './a.ts'\nimport {\n  b,\n} from './b.ts'\n", 'sain.ts'), [])
})

test('toutes les fonctions Edge se lisent', () => {
  const files = sourceFiles(FUNCTIONS)
  assert.ok(files.length > 10, `trop peu de fichiers trouvés dans ${FUNCTIONS} : ${files.length}`)
  const errors = files.flatMap((file) => syntaxErrors(readFileSync(file, 'utf8'), relative(ROOT, file)))
  assert.deepEqual(errors, [])
})
