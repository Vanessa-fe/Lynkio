// Relances ouvertes : lecture des lignes de reminders_open et libellés (supabase/functions/_shared/open-reminders.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/open-reminders.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  OPEN_REMINDER_COLUMNS,
  dueDayPhrase,
  formatDueOn,
  reminderTone,
  shiftDay,
  toOpenReminder,
  todayOf,
  toOpenReminders,
  type OpenReminderRow,
} from '../../../supabase/functions/_shared/open-reminders.ts'

function row(overrides: Partial<OpenReminderRow> = {}): OpenReminderRow {
  return {
    id: 'r1',
    company_id: 'c1',
    company_name: 'Atelier Martin',
    company_kind: 'organization',
    title: 'Relancer après le devis',
    priority: 'high',
    due_at: '2026-12-03T08:00:00+00:00',
    due_on: '2026-12-03',
    days_until: 0,
    is_due: true,
    is_overdue: false,
    created_via: 'app',
    ...overrides,
  }
}

test('ligne complète : convertie en relance propre', () => {
  assert.deepEqual(toOpenReminder(row()), {
    id: 'r1',
    companyId: 'c1',
    companyName: 'Atelier Martin',
    companyKind: 'organization',
    title: 'Relancer après le devis',
    priority: 'high',
    dueAt: '2026-12-03T08:00:00+00:00',
    dueOn: '2026-12-03',
    daysUntil: 0,
    isDue: true,
    isOverdue: false,
    createdVia: 'app',
  })
})

test('sans fiche, priorité absente, assistant : valeurs propres', () => {
  const reminder = toOpenReminder(row({ company_id: null, company_name: null, company_kind: null, priority: null, created_via: 'mcp' }))
  assert.equal(reminder?.companyId, null)
  assert.equal(reminder?.companyKind, null)
  assert.equal(reminder?.priority, 'medium')
  assert.equal(reminder?.createdVia, 'mcp')
  assert.equal(toOpenReminder(row({ priority: 'urgente', created_via: 'autre', company_kind: 'autre' }))?.priority, 'medium')
})

test('colonne indispensable vide ou mal formée : ligne ignorée, jamais un « ! »', () => {
  for (const broken of [
    { id: null },
    { title: null },
    { title: '' },
    { due_at: null },
    { due_on: null },
    { due_on: '03/12/2026' },
    { days_until: null },
    { days_until: 0.5 },
    { is_due: null },
    { is_overdue: null },
  ] satisfies Partial<OpenReminderRow>[]) {
    assert.equal(toOpenReminder(row(broken)), null, JSON.stringify(broken))
  }
})

test('lecture d’une liste : les lignes illisibles sont écartées et signalées', () => {
  const errors: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => errors.push(args)
  try {
    const reminders = toOpenReminders([row(), row({ id: 'r2', due_on: null }), row({ id: 'r3', days_until: -1, is_overdue: true })])
    assert.deepEqual(reminders.map((reminder) => reminder.id), ['r1', 'r3'])
    assert.equal(errors.length, 1)
    assert.deepEqual(toOpenReminders(null), [])
  } finally {
    console.error = original
  }
})

test('les colonnes lues sont celles que la conversion attend', () => {
  assert.deepEqual(OPEN_REMINDER_COLUMNS.split(', ').sort(), Object.keys(row()).sort())
})

test('ton : en retard la veille ou avant, du jour, bientôt jusqu’à 7 jours, puis plus tard (J2, J3)', () => {
  assert.equal(reminderTone(-3), 'overdue')
  assert.equal(reminderTone(-1), 'overdue')
  assert.equal(reminderTone(0), 'today')
  assert.equal(reminderTone(1), 'soon')
  assert.equal(reminderTone(7), 'soon')
  assert.equal(reminderTone(8), 'later')
})

test('jour en mots : relatif autour d’aujourd’hui, sinon la date (sans conversion de fuseau)', () => {
  assert.equal(dueDayPhrase({ daysUntil: 0, dueOn: '2026-12-03' }), 'aujourd’hui')
  assert.equal(dueDayPhrase({ daysUntil: 1, dueOn: '2026-12-04' }), 'demain')
  assert.equal(dueDayPhrase({ daysUntil: -1, dueOn: '2026-12-02' }), 'hier')
  assert.equal(dueDayPhrase({ daysUntil: 5, dueOn: '2026-12-08' }), 'le mardi 8 décembre')
  assert.equal(dueDayPhrase({ daysUntil: -5, dueOn: '2026-11-28' }, 'short'), 'le 28 nov.')
  assert.equal(formatDueOn('2026-07-01', 'medium'), '1 juillet')
  // 1er janvier : jamais décalé à la veille, quel que soit le fuseau de la machine
  assert.equal(formatDueOn('2027-01-01', 'long'), 'vendredi 1 janvier')
})

test('semaine : aujourd’hui tel que la base l’a compté, jours décalés sans fuseau', () => {
  assert.equal(todayOf([{ dueOn: '2026-12-08', daysUntil: 5 }, { dueOn: '2026-12-02', daysUntil: -1 }]), '2026-12-03')
  assert.equal(todayOf([]), null)
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28')
  assert.equal(shiftDay('2026-03-28', 2), '2026-03-30')
  assert.equal(formatDueOn('2026-12-07', 'weekday'), 'lundi 7')
})
