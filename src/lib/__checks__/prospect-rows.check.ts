// Ajout d'une personne : la fiche créée avec elle et la ligne de la personne (src/lib/services/prospect-rows.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/prospect-rows.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newProspectCompany, newProspectContact, type ValidPerson } from '../services/prospect-rows.ts'

const now = new Date('2026-12-02T10:00:00.000Z')
const context = { origin: 'manual' as const, stageId: 'etape', sourceId: null, now }

// Personne validée (valeurs par défaut du schéma)
function person(overrides: Partial<ValidPerson>): ValidPerson {
  return {
    firstName: 'Nina',
    lastName: 'Martin',
    role: null,
    isDecisionMaker: false,
    email: null,
    emailSource: null,
    emailConfidence: null,
    phone: null,
    linkedinUrl: null,
    notes: null,
    companyMode: 'new',
    companyId: null,
    companyName: 'Atelier Martin',
    isIndependent: false,
    stageId: null,
    nextAction: null,
    estimatedAmount: null,
    listName: null,
    startProspecting: undefined,
    origin: 'manual',
    sourceName: null,
    sourceUrl: null,
    ...overrides,
  } as ValidPerson
}

test('nouvelle entreprise ajoutée à la main : organisation, en démarche tout de suite', () => {
  const row = newProspectCompany(person({}), context)
  assert.equal(row.kind, 'organization')
  assert.equal(row.name, 'Atelier Martin')
  assert.equal(row.origin, 'manual')
  assert.equal(row.engaged_at, now.toISOString())
  assert.equal(row.stage_id, 'etape')
})

test('« Commencer à prospecter » décoché : une découverte (pas en démarche)', () => {
  assert.equal(newProspectCompany(person({ startProspecting: false }), context).engaged_at, null)
})

test('personne seule : sa propre fiche, à son nom ; « solo » si elle travaille à son compte', () => {
  const alone = newProspectCompany(person({ companyMode: 'none', companyName: null }), context)
  assert.equal(alone.kind, 'individual')
  assert.equal(alone.name, 'Nina Martin')
  assert.equal(alone.size_category, null)
  assert.equal(newProspectCompany(person({ companyMode: 'none', isIndependent: true }), context).size_category, 'solo')
})

test('auteur d’un post LinkedIn trouvé par Sophie : origine « detector », une découverte', () => {
  const row = newProspectCompany(person({ origin: 'linkedin_post' }), context)
  assert.equal(row.origin, 'detector')
  assert.equal(row.engaged_at, null)
})

test('la personne : décideuse si elle est seule, source de l’e-mail seulement s’il y en a un', () => {
  const alone = newProspectContact(person({ companyMode: 'none' }), { origin: 'manual', phone: null, linkedinUrl: null })
  assert.equal(alone.is_decision_maker, true)
  assert.equal(alone.email_source, null)
  const withEmail = newProspectContact(person({ email: 'nina@exemple.fr' }), { origin: 'manual', phone: '+33612345678', linkedinUrl: null })
  assert.equal(withEmail.is_decision_maker, false)
  assert.equal(withEmail.email_source, 'manual')
  assert.equal(withEmail.phone, '+33612345678')
  assert.equal(withEmail.data_source, 'manual')
})

test('ajoutée par un assistant IA : fiche et personne « mcp », lien de l’annonce sur la fiche (T7)', () => {
  const mcp = { ...context, origin: 'mcp' as const }
  const row = newProspectCompany(person({ sourceUrl: 'https://exemple.fr/offre' }), mcp)
  assert.equal(row.origin, 'mcp')
  assert.equal(row.source_url, 'https://exemple.fr/offre')
  assert.equal(newProspectContact(person({}), { origin: 'mcp', phone: null, linkedinUrl: null }).data_source, 'mcp')
  // Depuis l'app : inchangé (T8)
  assert.equal(newProspectCompany(person({}), context).origin, 'manual')
  assert.equal(newProspectCompany(person({}), context).source_url, null)
  assert.equal(newProspectContact(person({ origin: 'linkedin' }), { origin: 'manual', phone: null, linkedinUrl: null }).data_source, 'linkedin')
  // Auteur d'un post trouvé par Sophie : toujours « detector », quelle que soit la porte d'entrée
  assert.equal(newProspectCompany(person({ origin: 'linkedin_post' }), mcp).origin, 'detector')
})
