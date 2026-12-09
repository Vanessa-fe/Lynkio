#!/usr/bin/env node
// Génère (ou retrouve) les codes d'essai d'une campagne et écrit un fichier CSV prêt pour l'envoi.
//
//   node scripts/generer-codes-essai.mjs testeuses-2026-12
//
// - Passe par la CLI Supabase liée au projet (supabase login + supabase link, déjà faits sur le Mac) : aucune clé
//   à taper ni à enregistrer.
// - Le plafond (50 pour testeuses-2026-12) est appliqué par la base (migration 00115) : relancer le script ne crée
//   aucun code de plus, il redonne les mêmes. Une nouvelle campagne se déclare d'abord dans trial_campaigns.
// - Le CSV (code, déjà utilisé, lien d'inscription, envoyé à) est écrit dans codes-essai/, ignoré par Git : ces
//   codes donnent un mois de Pro, ils ne doivent pas finir dans le dépôt. La colonne « envoye_a » est à remplir à
//   la main au fil des envois ; relancer le script la garde (seule « deja_utilise » est mise à jour).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SIGNUP_URL = 'https://filonea.fr/signup?code='
// Repère autour du JSON renvoyé, pour le retrouver quel que soit le format d'affichage de la CLI
const MARK = '@@CODES@@'

const campaign = process.argv[2] ?? ''
// Même règle que trial_campaigns.name (00115) : le nom finit dans une requête SQL, on n'accepte rien d'autre
if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(campaign)) {
  console.error('Utilisation : node scripts/generer-codes-essai.mjs <campagne>   (ex. testeuses-2026-12)')
  process.exit(2)
}

const sql =
  `select '${MARK}' || coalesce(json_agg(json_build_object('code', code, 'redeemed', redeemed) order by code), '[]')::text || '${MARK}' ` +
  `as codes from public.generate_trial_codes('${campaign}')`

console.log(`Campagne ${campaign} : génération sur la base liée (production)…`)
const result = spawnSync('npx', ['supabase', 'db', 'query', '--linked', sql], { cwd: ROOT, encoding: 'utf8' })
if (result.status !== 0) {
  console.error(`La base a refusé : ${(result.stderr || result.stdout).trim()}`)
  process.exit(1)
}

/** Le JSON entre les deux repères, cherché dans la sortie brute puis dans la sortie JSON décodée */
function extractCodes(output) {
  const pattern = new RegExp(`${MARK}(.*?)${MARK}`, 's')
  const candidates = [output]
  try {
    candidates.push(JSON.stringify(JSON.parse(output)))
  } catch {
    // sortie texte : la recherche brute suffit
  }
  for (const text of candidates) {
    const match = text.match(pattern)?.[1]
    if (!match) continue
    for (const attempt of [match, `"${match}"`]) {
      try {
        const value = JSON.parse(attempt)
        const list = typeof value === 'string' ? JSON.parse(value) : value
        if (Array.isArray(list)) return list
      } catch {
        // essai suivant (texte échappé dans une sortie JSON)
      }
    }
  }
  return null
}

const codes = extractCodes(result.stdout)
if (!codes) {
  console.error('Réponse inattendue de la CLI Supabase :\n' + result.stdout.slice(0, 1000))
  process.exit(1)
}

/** Lecture d'un CSV simple (guillemets possibles, comme en écrit un tableur) */
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',' || char === ';') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  if (field || row.length) rows.push([...row, field])
  return rows
}

const csvField = (value) => (/[",;\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

const file = join(ROOT, 'codes-essai', `${campaign}.csv`)
// Notes déjà prises (« envoyé à ») : gardées d'une exécution à l'autre
const sentTo = new Map()
if (existsSync(file)) {
  const [header = [], ...rows] = parseCsv(readFileSync(file, 'utf8'))
  const codeIndex = header.indexOf('code')
  const sentIndex = header.indexOf('envoye_a')
  if (codeIndex >= 0 && sentIndex >= 0) for (const row of rows) if (row[codeIndex]) sentTo.set(row[codeIndex], row[sentIndex] ?? '')
}

const lines = [
  'code,deja_utilise,lien_inscription,envoye_a',
  ...codes.map((c) =>
    [c.code, c.redeemed ? 'oui' : 'non', `${SIGNUP_URL}${c.code}`, sentTo.get(c.code) ?? ''].map(csvField).join(',')
  ),
]
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file, lines.join('\n') + '\n')

const used = codes.filter((c) => c.redeemed).length
console.log(`${codes.length} codes (${used} déjà utilisé${used > 1 ? 's' : ''}) → ${file}`)
