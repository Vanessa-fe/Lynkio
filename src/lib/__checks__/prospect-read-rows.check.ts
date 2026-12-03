// Lectures d'une fiche et de la recherche (src/lib/services/prospect-read-rows.ts) : lignes vérifiées et converties.
// Lancer : node --experimental-strip-types --test src/lib/__checks__/prospect-read-rows.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PROSPECT_LIMITS,
  TEXT_LIMITS,
  excerpt,
  followUpCounts,
  personName,
  toProspectContact,
  toProspectDetail,
  toProspectMatch,
  toProspectMatches,
  type ProspectCompanyRow,
  type ProspectContactRow,
  type ProspectExchangeRow,
  type SearchProspectRow,
} from '../services/prospect-read-rows.ts'
import type { OpenReminder } from '../../../supabase/functions/_shared/open-reminders.ts'

const ID = '00000000-0000-4000-8000-000000000001'

test('extrait : espaces resserrés, coupé avec « … », vide → null (L15)', () => {
  for (const empty of [null, undefined, '', '   \n\t ']) assert.equal(excerpt(empty, 10), null, String(empty))
  assert.equal(excerpt('  Bonjour\n\n  Marie  ', 50), 'Bonjour Marie')
  assert.equal(excerpt('abcdefghij', 10), 'abcdefghij')
  const cut = excerpt('abcdefghijk', 10)
  assert.equal(cut, 'abcdefghi…')
  assert.equal(Array.from(cut ?? '').length, 10)
  // Pas d'espace avant « … »
  assert.equal(excerpt('abcd efghij', 6), 'abcd…')
  // Un émoji n'est jamais coupé en deux
  assert.equal(excerpt('😀😀😀😀', 3), '😀😀…')
  const long = excerpt('x'.repeat(TEXT_LIMITS.exchange + 50), TEXT_LIMITS.exchange) ?? ''
  assert.equal(Array.from(long).length, TEXT_LIMITS.exchange)
  assert.ok(long.endsWith('…'))
})

test('nom d’une personne : prénom et nom, sinon null', () => {
  assert.equal(personName('Marie', 'Durand'), 'Marie Durand')
  assert.equal(personName(' Marie ', null), 'Marie')
  assert.equal(personName(null, 'Durand'), 'Durand')
  assert.equal(personName('', '  '), null)
  assert.equal(personName(null, undefined), null)
})

function searchRow(overrides: Partial<SearchProspectRow> = {}): SearchProspectRow {
  return {
    company_id: ID,
    name: 'Atelier Test',
    kind: 'organization',
    city: 'Lille',
    website: 'https://atelier.test',
    stage_name: 'Contacté',
    stage_kind: 'open',
    engaged_at: '2026-11-30T09:00:00+00:00',
    last_interaction_at: '2026-12-02T10:00:00+00:00',
    next_reminder_on: '2026-12-04',
    matched_on: 'name',
    matched_contact: null,
    ...overrides,
  }
}

test('recherche : ligne convertie, colonnes vides gardées vides (L1, L3)', () => {
  assert.deepEqual(toProspectMatch(searchRow()), {
    id: ID,
    name: 'Atelier Test',
    kind: 'organization',
    city: 'Lille',
    website: 'https://atelier.test',
    stage: { name: 'Contacté', kind: 'open' },
    engagedAt: '2026-11-30T09:00:00+00:00',
    lastInteractionAt: '2026-12-02T10:00:00+00:00',
    nextFollowUpOn: '2026-12-04',
    matchedOn: 'name',
    matchedContact: null,
  })
  const byContact = toProspectMatch(searchRow({ matched_on: 'contact', matched_contact: 'Marie Durand' }))
  assert.equal(byContact?.matchedOn, 'contact')
  assert.equal(byContact?.matchedContact, 'Marie Durand')
  // Liste (texte vide) : rien n'a « correspondu »
  assert.equal(toProspectMatch(searchRow({ matched_on: null }))?.matchedOn, null)
  const bare = toProspectMatch(
    searchRow({ city: null, website: null, stage_name: null, stage_kind: null, engaged_at: null, last_interaction_at: null, next_reminder_on: null })
  )
  assert.equal(bare?.stage, null)
  assert.equal(bare?.nextFollowUpOn, null)
  assert.equal(bare?.engagedAt, null)
})

test('recherche : valeurs inattendues écartées, lignes illisibles ignorées', () => {
  assert.equal(toProspectMatch(searchRow({ stage_kind: 'autre' }))?.stage, null)
  assert.equal(toProspectMatch(searchRow({ next_reminder_on: '4 décembre' }))?.nextFollowUpOn, null)
  assert.equal(toProspectMatch(searchRow({ matched_on: 'autre' }))?.matchedOn, null)
  assert.equal(toProspectMatch(searchRow({ company_id: '' })), null)
  assert.equal(toProspectMatch(searchRow({ name: '' })), null)
  assert.equal(toProspectMatch(searchRow({ kind: 'autre' })), null)
  const errors = console.error
  console.error = () => {}
  try {
    const matches = toProspectMatches([searchRow(), searchRow({ kind: 'autre' }), searchRow({ company_id: 'b', name: 'B' })])
    assert.deepEqual(matches.map((match) => match.name), ['Atelier Test', 'B'])
    assert.deepEqual(toProspectMatches(null), [])
  } finally {
    console.error = errors
  }
})

function contactRow(overrides: Partial<ProspectContactRow> = {}): ProspectContactRow {
  return {
    id: 'contact',
    first_name: 'Marie',
    last_name: 'Durand',
    role: 'Gérante',
    is_decision_maker: false,
    email: 'marie@atelier.test',
    phone: '+33612345678',
    linkedin_url: 'https://www.linkedin.com/in/marie',
    opted_out_at: null,
    ...overrides,
  }
}

test('personne : coordonnées données, sauf si elle ne souhaite plus être contactée (L10)', () => {
  assert.deepEqual(toProspectContact(contactRow()), {
    id: 'contact',
    name: 'Marie Durand',
    role: 'Gérante',
    isDecisionMaker: false,
    optedOut: false,
    email: 'marie@atelier.test',
    phone: '+33612345678',
    linkedinUrl: 'https://www.linkedin.com/in/marie',
  })
  assert.deepEqual(toProspectContact(contactRow({ opted_out_at: '2026-11-20T08:00:00+00:00' })), {
    id: 'contact',
    name: 'Marie Durand',
    role: 'Gérante',
    isDecisionMaker: false,
    optedOut: true,
    email: null,
    phone: null,
    linkedinUrl: null,
  })
})

const company: ProspectCompanyRow = {
  id: ID,
  name: 'Atelier Test',
  kind: 'organization',
  sector: 'Agence web',
  city: 'Lille',
  postal_code: '59000',
  country: 'FR',
  website: 'https://atelier.test',
  registration_id: '123456789',
  legal_form: 'SAS',
  size_category: 'tpe',
  origin: 'manual',
  source_url: null,
  created_at: '2026-11-01T08:00:00+00:00',
  engaged_at: '2026-11-30T09:00:00+00:00',
  next_action: 'Envoyer le devis',
  estimated_amount: 4500,
  score: 72,
  notes: 'n'.repeat(TEXT_LIMITS.notes + 10),
  last_interaction_at: '2026-12-02T10:00:00+00:00',
  stage: { name: 'Contacté', kind: 'open' },
}

function exchangeRow(day: number, overrides: Partial<ProspectExchangeRow> = {}): ProspectExchangeRow {
  return {
    id: `echange-${day}`,
    type: 'email',
    direction: 'outgoing',
    status: 'done',
    occurred_at: `2026-11-${String(day).padStart(2, '0')}T10:00:00+00:00`,
    subject: 'Proposition',
    content: 'Bonjour Marie',
    contact: { first_name: 'Marie', last_name: 'Durand' },
    ...overrides,
  }
}

const followUp: OpenReminder = {
  id: 'relance',
  companyId: ID,
  companyName: 'Atelier Test',
  companyKind: 'organization',
  title: 'Relancer Marie',
  priority: 'medium',
  dueAt: '2026-12-04T08:00:00+00:00',
  dueOn: '2026-12-04',
  daysUntil: 1,
  isDue: false,
  isOverdue: false,
  createdVia: 'app',
}

test('fiche complète : entreprise, personnes (décideurs d’abord), derniers échanges, relances (L9)', () => {
  const detail = toProspectDetail({
    company,
    contacts: [
      contactRow({ id: 'a', first_name: 'Paul', is_decision_maker: false }),
      contactRow({ id: 'b', first_name: 'Léa', is_decision_maker: true }),
      contactRow({ id: 'c', first_name: 'Jean', is_decision_maker: false, opted_out_at: '2026-11-20T08:00:00+00:00' }),
    ],
    exchanges: [
      exchangeRow(3),
      exchangeRow(20, { type: 'system_event', subject: 'Étape changée' }),
      exchangeRow(10, { type: 'call', direction: null, subject: null, content: null, contact: null }),
    ],
    followUps: [followUp],
  })

  assert.equal(detail.id, ID)
  assert.equal(detail.postalCode, '59000')
  assert.equal(detail.registrationId, '123456789')
  assert.deepEqual(detail.stage, { name: 'Contacté', kind: 'open' })
  assert.equal(detail.nextAction, 'Envoyer le devis')
  assert.equal(detail.estimatedAmount, 4500)
  assert.equal(Array.from(detail.notes ?? '').length, TEXT_LIMITS.notes)
  assert.ok(detail.notes?.endsWith('…'))
  // Décideurs d'abord, puis l'ordre de la requête ; la personne opposée reste, sans coordonnées
  assert.deepEqual(detail.contacts.map((contact) => contact.id), ['b', 'a', 'c'])
  assert.equal(detail.contacts[2]?.optedOut, true)
  assert.equal(detail.contacts[2]?.email, null)
  // Sans les événements de Filonea, les plus récents d'abord
  assert.deepEqual(detail.recentExchanges.map((exchange) => exchange.id), ['echange-10', 'echange-3'])
  assert.deepEqual(detail.recentExchanges[0], {
    id: 'echange-10',
    type: 'call',
    direction: null,
    status: 'done',
    occurredAt: '2026-11-10T10:00:00+00:00',
    contactName: null,
    subject: null,
    excerpt: null,
  })
  assert.equal(detail.recentExchanges[1]?.contactName, 'Marie Durand')
  assert.equal(detail.recentExchanges[1]?.excerpt, 'Bonjour Marie')
  assert.deepEqual(detail.openFollowUps, [followUp])
})

test('fiche : listes bornées, textes des échanges coupés (L9, L15)', () => {
  const detail = toProspectDetail({
    company: { ...company, notes: null, stage: null },
    contacts: Array.from({ length: PROSPECT_LIMITS.contacts + 5 }, (_, index) => contactRow({ id: `p${index}` })),
    exchanges: Array.from({ length: 15 }, (_, index) =>
      exchangeRow(index + 1, { content: 'c'.repeat(TEXT_LIMITS.exchange + 1), subject: 's'.repeat(TEXT_LIMITS.subject + 1) })
    ),
    followUps: [],
  })
  assert.equal(detail.notes, null)
  assert.equal(detail.stage, null)
  assert.equal(detail.contacts.length, PROSPECT_LIMITS.contacts)
  assert.equal(detail.recentExchanges.length, PROSPECT_LIMITS.exchanges)
  assert.equal(detail.recentExchanges[0]?.id, 'echange-15')
  assert.equal(Array.from(detail.recentExchanges[0]?.excerpt ?? '').length, TEXT_LIMITS.exchange)
  assert.equal(Array.from(detail.recentExchanges[0]?.subject ?? '').length, TEXT_LIMITS.subject)
  assert.deepEqual(detail.openFollowUps, [])
})

test('relances : en retard, du jour, à venir, d’après les jours restants de la base (L12)', () => {
  assert.deepEqual(followUpCounts([]), { overdue: 0, today: 0, upcoming: 0 })
  assert.deepEqual(followUpCounts([{ daysUntil: -3 }, { daysUntil: -1 }, { daysUntil: 0 }, { daysUntil: 1 }, { daysUntil: 7 }]), {
    overdue: 2,
    today: 1,
    upcoming: 2,
  })
})
