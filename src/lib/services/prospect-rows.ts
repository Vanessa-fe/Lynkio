// Lignes écrites par createProspect (src/lib/services/prospects.ts) : les décisions de l'ajout d'une
// personne, en fonctions pures. Sans import à l'exécution : testé par `npm run check`
// (src/lib/__checks__/prospect-rows.check.ts).

import type { z } from 'zod'
import type { personSchema } from '@/lib/validations/company'

export type ValidPerson = z.output<typeof personSchema>

/**
 * Fiche créée avec la personne (nouvelle entreprise, ou fiche de la personne seule).
 * - En démarche tout de suite, sauf « Commencer à prospecter » décoché (lot 1.8b) ou auteur d'un post
 *   LinkedIn trouvé par Sophie (une découverte comme les autres).
 * - Trouvée par Sophie dans un post : origine « detector » ; sinon celle de la porte d'entrée (« manual », ou
 *   « mcp » pour un assistant IA, décidée par le service).
 */
export function newProspectCompany(
  person: ValidPerson,
  context: { origin: 'manual' | 'mcp'; stageId: string | null; sourceId: string | null; now: Date }
) {
  const isIndividual = person.companyMode === 'none'
  const discovery = person.startProspecting === false || person.origin === 'linkedin_post'
  return {
    origin: person.origin === 'linkedin_post' ? 'detector' : context.origin,
    kind: isIndividual ? 'individual' : 'organization',
    name: isIndividual ? [person.firstName, person.lastName].filter(Boolean).join(' ') : (person.companyName ?? ''),
    size_category: isIndividual && person.isIndependent ? 'solo' : null,
    stage_id: context.stageId,
    source_id: context.sourceId,
    source_url: person.sourceUrl ?? null,
    next_action: person.nextAction ?? null,
    estimated_amount: person.estimatedAmount ?? null,
    engaged_at: discovery ? null : context.now.toISOString(),
  } as const
}

/**
 * La personne. Téléphone (E.164) et profil LinkedIn (format standard) arrivent déjà normalisés. Ajoutée par un
 * assistant IA : source « mcp » ; sinon d'où vient la donnée (saisie, profil LinkedIn, post).
 */
export function newProspectContact(
  person: ValidPerson,
  context: { origin: 'manual' | 'mcp'; phone: string | null; linkedinUrl: string | null }
) {
  return {
    first_name: person.firstName ?? null,
    last_name: person.lastName ?? null,
    role: person.role ?? null,
    // Une personne seule décide pour elle-même
    is_decision_maker: person.companyMode === 'none' || person.isDecisionMaker,
    email: person.email ?? null,
    // La source de l'e-mail n'a de sens que s'il y a un e-mail
    email_source: person.email ? (person.emailSource ?? 'manual') : null,
    email_confidence: person.email ? (person.emailConfidence ?? null) : null,
    phone: context.phone,
    linkedin_url: context.linkedinUrl,
    notes: person.notes ?? null,
    // RGPD : d'où vient la donnée
    data_source: context.origin === 'mcp' ? 'mcp' : person.origin,
  }
}
