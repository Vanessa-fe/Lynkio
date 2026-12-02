// Constats sur la page d'accueil (supabase/functions/_shared/site-observations.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/site-observations.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { observeSite } from '../../../supabase/functions/_shared/site-observations.ts'

const TEXT = '<p>' + 'Notre boulangerie artisanale prépare chaque matin pains viennoiseries et gâteaux maison. '.repeat(8) + '</p>'
const HEAD = '<head><meta name="viewport" content="width=device-width"><meta name="description" content="Boulangerie artisanale à Lyon depuis 1990"></head>'
const types = (html: string) => observeSite('https://exemple.fr/', html).signals.map((signal) => signal.type).sort()

test('site complet : aucun constat', () => {
  const html = `<html>${HEAD}<body>${TEXT}<iframe src="https://www.youtube.com/embed/abc"></iframe><a href="https://www.instagram.com/boulangerie">Instagram</a></body></html>`
  assert.deepEqual(types(html), [])
})

test('site ancien et pauvre : chaque constat', () => {
  const html = `<html><head><title>Boulangerie</title></head><body>${TEXT}<img src="/uploads/shutterstock_123456789.jpg"></body></html>`
  assert.deepEqual(types(html), ['missing_meta_description', 'no_site_video', 'no_social_links', 'outdated_website', 'stock_photos'])
  const stock = observeSite('https://exemple.fr/', html).signals.find((signal) => signal.type === 'stock_photos')
  assert.deepEqual(stock?.detail, { banques: ['Shutterstock'] })
})

test('page affichée en JavaScript : seulement les constats sur l’en-tête', () => {
  const html = '<html><head><meta name=viewport content=width=device-width></head><body><div id="root"></div><script src="/app.js"></script></body></html>'
  const result = observeSite('https://exemple.fr/', html)
  assert.equal(result.readable, false)
  assert.deepEqual(result.signals.map((signal) => signal.type), ['missing_meta_description'])
})

test('réseaux sociaux : liens écrits dans du JSON comptés, partage et pixel Facebook ignorés', () => {
  const json = `<html>${HEAD}<body>${TEXT}<video src="a.mp4"></video><script>{"href":"https:\\/\\/www.linkedin.com\\/company\\/x"}</script></body></html>`
  assert.ok(!types(json).includes('no_social_links'))
  const share = `<html>${HEAD}<body>${TEXT}<video></video><a href="https://www.facebook.com/sharer/sharer.php?u=x">Partager</a><img src="https://www.facebook.com/tr?id=1"></body></html>`
  assert.ok(types(share).includes('no_social_links'))
})

test('description trop courte ou attribut dans l’autre ordre', () => {
  assert.ok(types(`<html><head><meta name="viewport"><meta content="Accueil" name="description"></head><body>${TEXT}</body></html>`).includes('missing_meta_description'))
  assert.ok(!types(`<html><head><meta name="viewport"><meta content="Boulangerie artisanale à Lyon" name='description'></head><body>${TEXT}</body></html>`).includes('missing_meta_description'))
})

test('la base et l’application ont la même liste de signaux par métier', async () => {
  const { readFileSync } = await import('node:fs')
  const { TRADE_SIGNALS } = await import('../../../supabase/functions/_shared/signal-capabilities.ts')
  const { SITE_OBSERVATION_SIGNALS } = await import('../../../supabase/functions/_shared/site-observations.ts')
  const sql = readFileSync(new URL('../../../supabase/migrations/00096_site_signals_by_trade.sql', import.meta.url), 'utf8')
  for (const type of SITE_OBSERVATION_SIGNALS) {
    const line = sql.match(new RegExp(`WHEN '${type}' THEN ARRAY\\[([^\\]]*)\\]`))
    assert.ok(line, type)
    const trades = [...line[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).sort()
    assert.deepEqual(trades, [...(TRADE_SIGNALS[type] ?? [])].sort(), type)
  }
})
