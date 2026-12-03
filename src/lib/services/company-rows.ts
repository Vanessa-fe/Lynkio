// Lignes écrites par createCompany et updateCompany (src/lib/services/companies.ts) : les décisions de la
// création et de la modification d'une fiche, en fonctions pures. Sans import à l'exécution : testé par
// `npm run check` (src/lib/__checks__/company-rows.check.ts).

import type { z } from 'zod'
import type { companySchemaFor } from '@/lib/validations/company'
import type { RegistryRecord } from '@/lib/registry-parse'
import type { Database } from '@/types/database'

export type ValidCompany = z.output<ReturnType<typeof companySchemaFor>>

type CompanyColumns = Database['public']['Tables']['companies']['Update']
type ContactInsert = Database['public']['Tables']['company_contacts']['Insert']

/** Ce que le registre officiel apporte à une fiche (relu par le serveur, jamais reçu du navigateur) */
export type OfficialData = Pick<RegistryRecord, 'nafCode' | 'headcountCode' | 'foundedOn' | 'finances' | 'directors'>

/**
 * Colonnes de la fiche pour les champs fournis, et seulement ceux-là : une modification ne touche pas aux
 * autres. Seul endroit où un champ du formulaire devient une colonne, pour la création comme pour la
 * modification. Technologies : la date d'analyse suit la liste.
 */
export function companyColumns(fields: Partial<ValidCompany>, now: Date): CompanyColumns {
  const columns: CompanyColumns = {}
  if (fields.name !== undefined) columns.name = fields.name
  if (fields.website !== undefined) columns.website = fields.website
  if (fields.registrationId !== undefined) columns.registration_id = fields.registrationId
  if (fields.sector !== undefined) columns.sector = fields.sector
  if (fields.sizeCategory !== undefined) columns.size_category = fields.sizeCategory
  if (fields.city !== undefined) columns.city = fields.city
  if (fields.postalCode !== undefined) columns.postal_code = fields.postalCode
  if (fields.stageId !== undefined) columns.stage_id = fields.stageId
  if (fields.sourceId !== undefined) columns.source_id = fields.sourceId
  if (fields.sourceUrl !== undefined) columns.source_url = fields.sourceUrl
  if (fields.notes !== undefined) columns.notes = fields.notes
  if (fields.estimatedAmount !== undefined) columns.estimated_amount = fields.estimatedAmount
  if (fields.nextAction !== undefined) columns.next_action = fields.nextAction
  if (fields.detectedStack !== undefined) {
    columns.detected_stack = fields.detectedStack
    columns.stack_detected_at = now.toISOString()
  }
  return columns
}

/**
 * Fiche ajoutée à la main (formulaire, offre France Travail identifiée) ou par l'assistant de l'utilisatrice.
 * - Provenance « manual » ou « mcp », décidée par le service (manualOrigin).
 * - Sans étape choisie : l'étape par défaut, décidée par le service.
 * - En démarche tout de suite, sauf « Commencer à prospecter » décoché (lot 1.8b).
 * - Pas de date d'analyse sans technologies.
 * - Pré-remplie depuis le registre : code NAF, effectif, date de création et derniers chiffres publiés.
 */
export function newCompanyRow(
  company: ValidCompany,
  context: { origin: 'manual' | 'mcp'; stageId: string | null; official: OfficialData | null; now: Date }
) {
  const { official, now } = context
  return {
    ...companyColumns(company, now),
    name: company.name,
    origin: context.origin,
    stage_id: context.stageId,
    engaged_at: company.startProspecting === false ? null : now.toISOString(),
    stack_detected_at: company.detectedStack?.length ? now.toISOString() : null,
    ...(official && {
      naf_code: official.nafCode,
      headcount_code: official.headcountCode,
      founded_on: official.foundedOn,
      revenue: official.finances?.revenue ?? null,
      net_income: official.finances?.netIncome != null ? Math.round(official.finances.netIncome) : null,
      finances_year: official.finances?.year ?? null,
    }),
  } satisfies Omit<Database['public']['Tables']['companies']['Insert'], 'user_id'>
}

/** Dirigeants du registre, ajoutés comme décideurs de la nouvelle fiche (RGPD : d'où vient la donnée) */
export function directorContacts(official: OfficialData) {
  return official.directors.map((director) => ({
    first_name: director.firstName,
    last_name: director.lastName,
    role: director.role,
    is_decision_maker: true,
    data_source: 'recherche-entreprises',
  })) satisfies Omit<ContactInsert, 'user_id' | 'company_id'>[]
}
