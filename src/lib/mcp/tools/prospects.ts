import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { companyInteractionStatuses, companyInteractionTypes, sizeCategories } from '@/lib/validations/company'
import { readProspect, searchProspects } from '@/lib/services/prospect-reads'
import {
  COMPANY_KINDS,
  COMPANY_ORIGINS,
  INTERACTION_DIRECTIONS,
  MATCHED_ON,
  PROSPECT_LIMITS,
  STAGE_KINDS,
  TEXT_LIMITS,
  type ProspectDetail,
  type ProspectMatch,
} from '@/lib/services/prospect-read-rows'
import type { ReadContext } from '@/lib/services/types'
import {
  READ_ONLY,
  followUpSchema,
  guarded,
  prospectUrl,
  stageSchema,
  toFollowUp,
  toolError,
  toolResult,
  urlSchema,
} from '../format'

// Outils de lecture des fiches : search_prospects (retrouver) et get_prospect (lire). Étape 8 du plan MCP.

const instant = (what: string) => z.string().nullable().describe(`${what} (instant ISO 8601, en UTC)`)

// ---------------------------------------------------------------------------------------------------------
// search_prospects
// ---------------------------------------------------------------------------------------------------------

const searchInput = z.object({
  query: z
    .string()
    .max(200, 'Texte de recherche trop long (200 caractères au plus)')
    .optional()
    .describe(
      'Nom de l’entreprise, site web, SIREN ou numéro BCE, nom ou e-mail d’une personne. Accents, ponctuation et ' +
        'formes juridiques (SAS, SARL…) sont ignorés. Vide : la liste des fiches, en démarche d’abord, puis les plus récemment actives.'
    ),
  stages: z
    .array(z.enum(STAGE_KINDS, { error: 'Nature d’étape inconnue : open, won, lost ou excluded' }))
    .max(STAGE_KINDS.length)
    .optional()
    .describe('Natures d’étape à garder : open (en cours), won (signée), lost (non concrétisée), excluded (hors cible). Absent : toutes.'),
  limit: z
    .number()
    .int('Nombre entier attendu')
    .min(1, 'Au moins 1 fiche')
    .max(50, 'Au plus 50 fiches')
    .default(10)
    .describe('Nombre de fiches, de 1 à 50 (10 par défaut)'),
})

const prospectMatchSchema = z.object({
  id: z.string().describe('Identifiant de la fiche, à passer à get_prospect'),
  name: z.string(),
  kind: z.enum(COMPANY_KINDS).describe('organization : entreprise ; individual : personne seule (indépendant)'),
  city: z.string().nullable(),
  website: z.string().nullable(),
  stage: stageSchema,
  engagedAt: instant('En démarche depuis ; null : découverte, pas encore en démarche'),
  lastInteractionAt: instant('Dernier échange'),
  nextFollowUpOn: z.string().nullable().describe('Jour de la prochaine relance à faire, dans le fuseau du compte (AAAA-MM-JJ)'),
  matchedOn: z
    .enum(MATCHED_ON)
    .nullable()
    .describe('Ce qui a correspondu : name (nom), website (site), registration (SIREN ou numéro BCE), contact (une personne) ; null pour la liste'),
  matchedContact: z.string().nullable().describe('Personne qui a correspondu (matchedOn = contact)'),
  url: urlSchema,
})

const searchOutput = z.object({
  count: z.number().int(),
  prospects: z.array(prospectMatchSchema),
  message: z.string().optional().describe('Présent quand aucune fiche ne correspond'),
})

const NO_MATCH = 'Aucune fiche ne correspond'

function toSearchOutput(matches: ProspectMatch[]): z.infer<typeof searchOutput> {
  const prospects = matches.map((match) => ({ ...match, url: prospectUrl(match.id) }))
  return prospects.length > 0 ? { count: prospects.length, prospects } : { count: 0, prospects, message: NO_MATCH }
}

// ---------------------------------------------------------------------------------------------------------
// get_prospect
// ---------------------------------------------------------------------------------------------------------

const getInput = z.object({
  prospect_id: z
    .string({ error: 'Identifiant de fiche requis' })
    .uuid('Identifiant de fiche invalide')
    .describe('Identifiant de la fiche, donné par search_prospects'),
})

const contactSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  role: z.string().nullable().describe('Fonction'),
  isDecisionMaker: z.boolean(),
  optedOut: z
    .boolean()
    .describe('Ne souhaite plus être contactée : aucune coordonnée n’est donnée, et il ne faut pas proposer de la contacter'),
  email: z.string().nullable(),
  phone: z.string().nullable().describe('Format international (+33…)'),
  linkedinUrl: z.string().nullable(),
})

const exchangeSchema = z.object({
  id: z.string(),
  type: z.enum(companyInteractionTypes).describe('email, linkedin_message, whatsapp, call (appel), meeting (rendez-vous), note'),
  direction: z.enum(INTERACTION_DIRECTIONS).nullable().describe('incoming : reçu ; outgoing : envoyé'),
  status: z.enum(companyInteractionStatuses).describe('done : fait ; scheduled : prévu ; draft : brouillon'),
  occurredAt: z.string().describe('Date de l’échange (instant ISO 8601, en UTC)'),
  contactName: z.string().nullable(),
  subject: z.string().nullable(),
  excerpt: z.string().nullable().describe(`Début du contenu (${TEXT_LIMITS.exchange} caractères au plus)`),
})

const prospectOutput = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(COMPANY_KINDS).describe('organization : entreprise ; individual : personne seule (indépendant)'),
  sector: z.string().nullable().describe('Activité'),
  city: z.string().nullable(),
  postalCode: z.string().nullable(),
  country: z.string().describe('Code pays (FR, BE…)'),
  website: z.string().nullable(),
  registrationId: z.string().nullable().describe('SIREN (France) ou numéro BCE (Belgique)'),
  legalForm: z.string().nullable(),
  sizeCategory: z.enum(sizeCategories).nullable().describe('solo, tpe, pme, eti, ge'),
  origin: z
    .enum(COMPANY_ORIGINS)
    .describe('Provenance : manual (ajoutée dans Filonea), import (fichier CSV), detector (trouvée par Filonea), mcp (ajoutée via un assistant IA)'),
  sourceUrl: z.string().nullable().describe('Page d’où vient la fiche (annonce, article…)'),
  createdAt: z.string().describe('Ajoutée le (instant ISO 8601, en UTC)'),
  stage: stageSchema,
  engagedAt: instant('En démarche depuis ; null : découverte, pas encore en démarche'),
  nextAction: z.string().nullable().describe('Prochaine action prévue'),
  estimatedAmount: z.number().nullable().describe('Montant estimé, en euros hors taxes'),
  score: z.number().nullable().describe('Compatibilité avec le client idéal, sur 100 (pas une probabilité de signer)'),
  notes: z.string().nullable().describe(`Début des notes de la fiche (${TEXT_LIMITS.notes} caractères au plus)`),
  lastInteractionAt: instant('Dernier échange'),
  contacts: z.array(contactSchema).describe(`Personnes de la fiche, décideurs d’abord (${PROSPECT_LIMITS.contacts} au plus)`),
  recentExchanges: z.array(exchangeSchema).describe(`Derniers échanges, les plus récents d’abord (${PROSPECT_LIMITS.exchanges} au plus)`),
  openFollowUps: z.array(followUpSchema).describe('Relances à faire, de la plus proche à la plus lointaine'),
  url: urlSchema,
})

function toProspectOutput(detail: ProspectDetail): z.infer<typeof prospectOutput> {
  return { ...detail, openFollowUps: detail.openFollowUps.map(toFollowUp), url: prospectUrl(detail.id) }
}

// ---------------------------------------------------------------------------------------------------------

export function registerProspectTools(server: McpServer, ctx: ReadContext): void {
  server.registerTool(
    'search_prospects',
    {
      title: 'Chercher des fiches',
      description:
        'Cherche des fiches (entreprises ou personnes seules) dans le CRM Filonea de l’utilisatrice : par nom, site, ' +
        'SIREN ou numéro BCE, ou par le nom ou l’e-mail d’une personne. Rend l’identifiant de chaque fiche, à passer à get_prospect.',
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: READ_ONLY,
    },
    async ({ query, stages, limit }) =>
      guarded('search_prospects', async () => {
        const matches = await searchProspects(ctx, { query, stageKinds: stages, limit })
        if (!matches.ok) return toolError(matches.error.message, matches.error.code)
        return toolResult(toSearchOutput(matches.data))
      })
  )

  server.registerTool(
    'get_prospect',
    {
      title: 'Lire une fiche',
      description:
        'Lit une fiche du CRM Filonea : l’entreprise, où en est la démarche (étape, prochaine action, montant estimé, ' +
        'notes), les personnes et leurs coordonnées, les derniers échanges (extraits) et les relances à faire. Prend ' +
        'l’identifiant donné par search_prospects : cherche d’abord la fiche.',
      inputSchema: getInput,
      outputSchema: prospectOutput,
      annotations: READ_ONLY,
    },
    async ({ prospect_id }) =>
      guarded('get_prospect', async () => {
        const prospect = await readProspect(ctx, prospect_id)
        if (!prospect.ok) return toolError(prospect.error.message, prospect.error.code)
        return toolResult(toProspectOutput(prospect.data))
      })
  )
}
