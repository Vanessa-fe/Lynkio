// Veille des entreprises suivies (supabase/functions/_shared/company-events.ts).
// Lancer : node --experimental-strip-types --test src/lib/__checks__/company-events.check.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bodaccAdministration,
  bodaccChangeText,
  leaderChange,
  bodaccHeadquartersCity,
  classifyBodaccChange,
  eventExpiry,
  headcountGrew,
  isContractWinner,
  readTakeover,
  recentBranches,
  revenueGrowth,
} from '../../../supabase/functions/_shared/company-events.ts'

const PRESIDENT = 'Président partant : KOSKAS CONSULTING ; nomination du Président : Macewicz, Ewelina'
const AUDITOR = 'Commissaire aux comptes titulaire partant : DIAGNOSTIC & INVESTISSEMENT'

test('dirigeant : seulement si l’annonce nomme un dirigeant, jamais pour le commissaire aux comptes', () => {
  assert.deepEqual(leaderChange(PRESIDENT), { role: 'président' })
  assert.deepEqual(leaderChange('Président : ICD'), { role: null })
  assert.deepEqual(leaderChange('nomination du Président : PHOSPHOR & SENS ; modification du Directeur général X'), { role: 'président' })
  assert.equal(leaderChange(AUDITOR), null)
  assert.equal(leaderChange(null), null)
  assert.deepEqual(classifyBodaccChange('Modification survenue sur l’administration.', PRESIDENT), ['manager_change'])
  assert.deepEqual(classifyBodaccChange("modification survenue sur l'administration", AUDITOR), [])
  assert.deepEqual(classifyBodaccChange("modification survenue sur l'administration"), [])
  assert.equal(bodaccAdministration({ listepersonnes: JSON.stringify({ personne: { administration: AUDITOR } }) }), AUDITOR)
})

test('annonces BODACC réelles : dirigeant, siège, ou rien', () => {
  assert.deepEqual(classifyBodaccChange('Modification survenue sur l’administration.', PRESIDENT), ['manager_change'])
  assert.deepEqual(classifyBodaccChange('Nouveau siège.'), ['headquarters_move'])
  assert.deepEqual(classifyBodaccChange("modification survenue sur l'adresse du siège et l'adresse de l'établissement"), ['headquarters_move'])
  assert.deepEqual(classifyBodaccChange('transfert du siège social.'), ['headquarters_move'])
  assert.deepEqual(classifyBodaccChange('Modification de l’administration. Nouveau siège.', PRESIDENT), ['manager_change', 'headquarters_move'])
  assert.deepEqual(
    classifyBodaccChange('immatriculation suite à transfert de son siège social hors ressort.'),
    ['headquarters_move']
  )
  // Rien pour une entreprise qui ferme, ni pour l'activité ou le capital
  assert.deepEqual(classifyBodaccChange('Modification survenue sur l’administration, cessation d’activité, dissolution de la société.', PRESIDENT), [])
  assert.deepEqual(classifyBodaccChange('Dissolution de la société. Modification de l’administration.', PRESIDENT), [])
  assert.deepEqual(classifyBodaccChange('Modification survenue sur l’activité.'), [])
  assert.deepEqual(classifyBodaccChange('Modification survenue sur le capital.'), [])
  assert.deepEqual(classifyBodaccChange(''), [])
})

test('texte et ville lus dans les champs JSON du BODACC', () => {
  const record = {
    modificationsgenerales: null,
    acte: JSON.stringify({ descriptif: 'immatriculation suite à transfert de son siège social hors ressort.' }),
    listepersonnes: JSON.stringify({ personne: { adresseSiegeSocial: { ville: 'Illkirch-Graffenstaden' } } }),
  }
  assert.match(bodaccChangeText(record), /transfert de son siège/)
  assert.equal(bodaccHeadquartersCity(record), 'Illkirch-Graffenstaden')
  assert.equal(bodaccChangeText({ modificationsgenerales: '{pas du json' }), '')
  assert.equal(bodaccHeadquartersCity({ listepersonnes: null }), null)
})

test('nouvel établissement : secondaire, actif, récent, et pas la création de l’entreprise', () => {
  const now = new Date('2026-11-30T12:00:00Z')
  const base = { est_siege: false, etat_administratif: 'A' }
  const list = [
    { ...base, siret: 'recent', date_creation: '2026-09-01' },
    { ...base, siret: 'old', date_creation: '2025-01-01' },
    { ...base, siret: 'closed', date_creation: '2026-09-01', etat_administratif: 'F' },
    { ...base, siret: 'hq', date_creation: '2026-09-01', est_siege: true },
    { ...base, siret: 'future', date_creation: '2027-01-01' },
    { ...base, siret: 'nodate', date_creation: null },
  ]
  assert.deepEqual(recentBranches(list, '2010-05-01', now).map((item) => item.siret), ['recent'])
  // Entreprise créée en même temps : c'est sa création, pas une ouverture
  assert.deepEqual(recentBranches(list, '2026-08-15', now).map((item) => item.siret), [])
  // Date de création inconnue : l'établissement récent compte
  assert.deepEqual(recentBranches(list, null, now).map((item) => item.siret), ['recent'])
})

test('fin de validité : 180 jours après l’événement', () => {
  assert.equal(eventExpiry('2026-06-01'), '2026-11-28T00:00:00.000Z')
  assert.equal(eventExpiry('pas une date'), null)
})

test('reprise d’un commerce : achat oui, apport et fusion non', () => {
  const people = JSON.stringify({ personne: { typePersonne: 'pm', numeroImmatriculation: { numeroIdentification: '910 002 435' }, denomination: 'LA TAVERNE' } })
  const place = JSON.stringify({
    etablissement: {
      origineFonds: 'Etablissement principal acquis par achat au prix stipulé de 130000 EUR',
      activite: 'Un fonds de commerce de restaurant, bar, crêperie',
      adresse: { codePostal: '05200', ville: 'Embrun' },
    },
  })
  const sale = (category: string, descriptif = '') => JSON.stringify({ descriptif, vente: { categorieVente: category } })

  const takeover = readTakeover({
    acte: sale('Achat d’un établissement principal par une personne morale lors de l’immatriculation'),
    listepersonnes: people,
    listeetablissements: place,
  })
  assert.deepEqual(takeover, {
    siren: '910002435',
    buyerType: 'pm',
    activity: 'Un fonds de commerce de restaurant, bar, crêperie',
    city: 'Embrun',
    postalCode: '05200',
  })
  assert.ok(readTakeover({ acte: sale('Mise en activité d’une société suite à achat'), listepersonnes: people, listeetablissements: place }))
  assert.ok(readTakeover({ acte: sale('Achat d’un fonds par une personne morale (insertion provisoire)'), listepersonnes: people, listeetablissements: place }))
  // « Autre achat » : seulement si l'origine du fonds parle d'achat
  assert.ok(readTakeover({ acte: sale('Autre achat, apport, attribution (immatriculation d’une personne morale, uniquement)'), listepersonnes: people, listeetablissements: place }))
  assert.equal(
    readTakeover({
      acte: sale('Autre achat, apport, attribution (immatriculation d’une personne morale, uniquement)', 'AVIS DE PROJET DE FUSION SIMPLIFIEE PAR VOIE D’ABSORPTION'),
      listepersonnes: people,
      listeetablissements: JSON.stringify({ etablissement: {} }),
    }),
    null
  )
  assert.equal(
    readTakeover({
      acte: sale('Autre achat, apport, attribution (immatriculation d’une personne morale, uniquement)', 'apport en société'),
      listepersonnes: people,
      listeetablissements: JSON.stringify({ etablissement: {} }),
    }),
    null
  )
  assert.equal(readTakeover({ acte: sale('Apport d’un établissement principal (immatriculation d’une personne morale, uniquement)'), listepersonnes: people, listeetablissements: place }), null)
  assert.equal(readTakeover({ acte: '{}', listepersonnes: people, listeetablissements: place }), null)
})

test('effectif en hausse : seulement une tranche supérieure, deux tranches connues', () => {
  assert.equal(headcountGrew('02', '03'), true)
  assert.equal(headcountGrew('03', '11'), true)
  assert.equal(headcountGrew('11', '11'), false)
  assert.equal(headcountGrew('12', '11'), false)
  assert.equal(headcountGrew(null, '11'), false)
  assert.equal(headcountGrew('NN', '11'), false)
  assert.equal(headcountGrew('02', 'NN'), false)
})

test('chiffre d’affaires en hausse : année plus récente, +20 % au moins, base sérieuse', () => {
  const now = new Date('2026-11-30')
  // Comptes trop anciens, ou exercices trop éloignés : pas un signal d'aujourd'hui
  assert.equal(revenueGrowth({ revenue: 1_683_792, year: 2019 }, { revenue: 8_341_183, year: 2023 }, now), null)
  assert.equal(revenueGrowth({ revenue: 100_000, year: 2021 }, { revenue: 200_000, year: 2024 }, now), null)
  assert.ok(revenueGrowth({ revenue: 100_000, year: 2023 }, { revenue: 200_000, year: 2025 }, now))
  assert.deepEqual(revenueGrowth({ revenue: 100_000, year: 2024 }, { revenue: 130_000, year: 2025 }, now), {
    fromYear: 2024, toYear: 2025, from: 100_000, to: 130_000, percent: 30,
  })
  assert.equal(revenueGrowth({ revenue: 100_000, year: 2024 }, { revenue: 110_000, year: 2025 }), null)
  assert.equal(revenueGrowth({ revenue: 100_000, year: 2025 }, { revenue: 200_000, year: 2025 }), null)
  assert.equal(revenueGrowth({ revenue: 5_000, year: 2024 }, { revenue: 50_000, year: 2025 }), null)
  assert.equal(revenueGrowth({ revenue: null, year: null }, { revenue: 50_000, year: 2025 }), null)
  assert.equal(revenueGrowth({ revenue: 100_000, year: 2024 }, null), null)
})

test('marché public : le titulaire doit être cette entreprise', () => {
  assert.equal(isContractWinner(['EDENRED FRANCE SAS'], ['EDENRED FRANCE']), true)
  assert.equal(isContractWinner(['EDENRED'], ['EDENRED FRANCE']), true)
  assert.equal(isContractWinner(['Société Martin Paysage'], ['MARTIN PAYSAGE']), true)
  assert.equal(isContractWinner(['ATELIER DUPONT'], ['MARTIN PAYSAGE']), false)
  assert.equal(isContractWinner(['SAS'], ['SAS']), false)
  assert.equal(isContractWinner([], ['MARTIN PAYSAGE']), false)
})
