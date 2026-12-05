// Petits outils de terminal partagés par les scripts lancés à la main (jeton-test.mjs, oauth-prod-check.mjs).

import { existsSync, readFileSync } from 'node:fs'
import readline from 'node:readline'

const PUBLIC_KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY']

export function publicConfig() {
  const values = Object.fromEntries(PUBLIC_KEYS.map((key) => [key, process.env[key]]))
  if (PUBLIC_KEYS.some((key) => !values[key]) && existsSync('.env.local')) {
    // Seules ces deux valeurs publiques sont lues ; le reste du fichier est ignoré
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const match = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line)
      if (match && PUBLIC_KEYS.includes(match[1]) && !values[match[1]]) values[match[1]] = match[2].replace(/^["']|["']$/g, '')
    }
  }
  const missing = PUBLIC_KEYS.filter((key) => !values[key])
  if (missing.length > 0) throw new Error(`Variables manquantes : ${missing.join(', ')}`)
  return { url: values.NEXT_PUBLIC_SUPABASE_URL, anonKey: values.NEXT_PUBLIC_SUPABASE_ANON_KEY }
}

export function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: true })
    if (hidden) {
      // Rien de ce qui est tapé ne s'affiche
      rl._writeToOutput = () => {}
      process.stderr.write(question)
    }
    rl.question(hidden ? '' : question, (answer) => {
      rl.close()
      if (hidden) process.stderr.write('\n')
      resolve(answer.trim())
    })
  })
}
