// Écritures datées venues d'un assistant (src/lib/services/write-rules.ts) : jours permis, sens d'un message,
// doublons. Lancer : node --experimental-strip-types --test src/lib/__checks__/write-rules.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  directionError,
  exchangeDayError,
  findDuplicateExchange,
  findDuplicateFollowUp,
  findSameNamePerson,
  followUpDayError,
  isCalendarDay,
  personKey,
  sameText,
  shiftYears,
  type RecentExchange,
} from '../services/write-rules.ts'

const today = { today: '2026-12-04', todayLabel: 'vendredi 4 décembre' }

test('jour du calendrier : format et existence', () => {
  for (const day of ['2026-12-04', '2028-02-29', '2027-01-01']) assert.ok(isCalendarDay(day), day)
  for (const day of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-12-4', '04/12/2026', '', 'jeudi']) {
    assert.equal(isCalendarDay(day), false, day)
  }
})

test('même jour un an plus tard ou plus tôt ; le 29 février devient le 28', () => {
  assert.equal(shiftYears('2026-12-04', 1), '2027-12-04')
  assert.equal(shiftYears('2026-12-04', -1), '2025-12-04')
  assert.equal(shiftYears('2028-02-29', 1), '2029-02-28')
  assert.equal(shiftYears('2028-02-29', -1), '2027-02-28')
})

test('relance : d’aujourd’hui à dans un an, sinon un message avec la date du jour (W4, W5)', () => {
  for (const day of ['2026-12-04', '2026-12-10', '2027-12-04']) assert.equal(followUpDayError(day, today), null, day)
  assert.match(followUpDayError('2026-12-03', today) ?? '', /^Date passée : aujourd’hui, c’est le vendredi 4 décembre/)
  assert.match(followUpDayError('2025-12-10', today) ?? '', /Date passée/)
  assert.match(followUpDayError('2027-12-05', today) ?? '', /^Date trop lointaine.*vendredi 4 décembre/)
  assert.match(followUpDayError('2026-02-30', today) ?? '', /^Date invalide/)
})

test('échange : d’il y a un an à aujourd’hui, sinon un message avec la date du jour (W10)', () => {
  for (const day of ['2026-12-04', '2026-12-01', '2025-12-04']) assert.equal(exchangeDayError(day, today), null, day)
  assert.match(exchangeDayError('2026-12-05', today) ?? '', /^Date à venir.*vendredi 4 décembre.*programme une relance/)
  assert.match(exchangeDayError('2025-12-03', today) ?? '', /^Date trop ancienne.*vendredi 4 décembre/)
  assert.match(exchangeDayError('2026-12-32', today) ?? '', /^Date invalide/)
})

test('un message doit dire son sens ; un appel, un rendez-vous ou une note non (W10)', () => {
  for (const type of ['email', 'linkedin_message', 'whatsapp'] as const) {
    assert.match(directionError(type, null) ?? '', /outgoing.*incoming/, type)
    assert.equal(directionError(type, 'outgoing'), null)
  }
  for (const type of ['call', 'meeting', 'note'] as const) assert.equal(directionError(type, undefined), null, type)
})

test('textes comparés sans casse ni différence d’espaces ; vide = absent', () => {
  assert.ok(sameText('Relancer  Marie ', 'relancer marie'))
  assert.ok(sameText(null, ''))
  assert.ok(sameText(undefined, '   '))
  assert.equal(sameText('Relancer Marie', 'Relancer Paul'), false)
  assert.equal(sameText('a', null), false)
})

test('relance en double : même fiche (ou aucune), même jour, même titre (W6)', () => {
  const open = [
    { id: 'r1', companyId: 'f1', dueOn: '2026-12-10', title: 'Relancer Marie' },
    { id: 'r2', companyId: null, dueOn: '2026-12-10', title: 'Préparer le devis' },
  ]
  assert.equal(findDuplicateFollowUp(open, { companyId: 'f1', day: '2026-12-10', title: ' relancer  MARIE' }), 'r1')
  assert.equal(findDuplicateFollowUp(open, { companyId: null, day: '2026-12-10', title: 'Préparer le devis' }), 'r2')
  // Autre jour, autre fiche, autre titre, ou fiche au lieu d'aucune : pas un doublon
  assert.equal(findDuplicateFollowUp(open, { companyId: 'f1', day: '2026-12-11', title: 'Relancer Marie' }), null)
  assert.equal(findDuplicateFollowUp(open, { companyId: 'f2', day: '2026-12-10', title: 'Relancer Marie' }), null)
  assert.equal(findDuplicateFollowUp(open, { companyId: 'f1', day: '2026-12-10', title: 'Relancer Paul' }), null)
  assert.equal(findDuplicateFollowUp(open, { companyId: 'f1', day: '2026-12-10', title: 'Préparer le devis' }), null)
})

test('échange en double : même type, sens et contenu, il y a moins de 10 minutes (W16)', () => {
  const now = new Date('2026-12-04T10:00:00.000Z')
  const row = (overrides: Partial<RecentExchange>): RecentExchange => ({
    id: 'e1',
    type: 'email',
    direction: 'outgoing',
    content: 'Bonjour Marie, voici le devis.',
    occurred_at: '2026-12-04T09:55:00.000Z',
    created_at: '2026-12-04T09:55:00.000Z',
    ...overrides,
  })
  const wanted = { type: 'email' as const, direction: 'outgoing' as const, content: 'Bonjour Marie,  voici le devis. ' }
  assert.equal(findDuplicateExchange([row({})], wanted, now)?.id, 'e1')
  // 10 minutes pile : encore un doublon ; 10 min 1 s : non
  assert.equal(findDuplicateExchange([row({ created_at: '2026-12-04T09:50:00.000Z' })], wanted, now)?.id, 'e1')
  assert.equal(findDuplicateExchange([row({ created_at: '2026-12-04T09:49:59.000Z' })], wanted, now), null)
  // Autre sens, autre type, autre contenu : pas un doublon
  assert.equal(findDuplicateExchange([row({ direction: 'incoming' })], wanted, now), null)
  assert.equal(findDuplicateExchange([row({ type: 'linkedin_message' })], wanted, now), null)
  assert.equal(findDuplicateExchange([row({ content: 'Autre message' })], wanted, now), null)
  // Appel sans contenu ni sens, répété : doublon
  assert.equal(
    findDuplicateExchange([row({ type: 'call', direction: null, content: null })], { type: 'call', direction: null, content: undefined }, now)?.id,
    'e1'
  )
})

test('nom d’une personne comparé sans casse, accents ni différence d’espaces (P5)', () => {
  assert.equal(personKey('Léa', 'DURAND'), 'lea durand')
  assert.equal(personKey(' Léa ', '  Durand'), personKey('lea', 'durand'))
  assert.equal(personKey('Jean-Éric', null), 'jean-eric')
  assert.equal(personKey(null, undefined), '')
})

test('même personne dans la fiche : reconnue par son nom ; sans nom, jamais (P5, P7)', () => {
  const people = [
    { first_name: 'Marie', last_name: 'Durand', company_id: 'f1' },
    { first_name: null, last_name: 'Martin', company_id: 'f2' },
  ]
  assert.equal(findSameNamePerson(people, { firstName: 'marie', lastName: 'DURAND' })?.company_id, 'f1')
  assert.equal(findSameNamePerson(people, { lastName: 'Martin' })?.company_id, 'f2')
  assert.equal(findSameNamePerson(people, { firstName: 'Marie', lastName: 'Martin' }), null)
  assert.equal(findSameNamePerson(people, { firstName: 'Marie' }), null)
  assert.equal(findSameNamePerson(people, { firstName: '  ', lastName: null }), null)
})
