import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { addProspect, type AddedProspect } from '@/lib/services/prospect-intake'
import { readProspectSummary } from '@/lib/services/prospect-reads'
import type { ServiceContext } from '@/lib/services/types'
import { MCP_TEXT_LIMITS, WRITE_FAILED, guarded, prospectSummarySchema, toProspectSummary, toolError, toolResult, writes } from '../format'

// Outil create_prospect : ajouter une fiche (entreprise, personne, ou les deux) avec ce qu'on sait de la mission
// (étape 9B du plan MCP). Les règles sont dans le service (addProspect) ; ici, l'entrée et la mise en forme.

const text = (max: number, what: string) =>
  z.string().trim().max(max, `${what} trop long (${max} caractères au plus)`).optional()

const input = z.object({
  company_name: text(200, 'Nom de l’entreprise').describe('Nom de l’entreprise (absent pour une personne seule, indépendante)'),
  website: text(500, 'Site').describe('Site web de l’entreprise'),
  registration_id: text(20, 'Numéro').describe('SIREN de l’entreprise (9 chiffres)'),
  city: text(100, 'Nom de ville').describe('Ville'),
  sector: text(200, 'Nom d’activité').describe('Activité de l’entreprise'),
  first_name: text(100, 'Prénom').describe('Prénom de la personne à contacter'),
  last_name: text(100, 'Nom').describe('Nom de la personne'),
  role: text(200, 'Intitulé de fonction').describe('Fonction de la personne'),
  email: text(255, 'E-mail').describe('E-mail de la personne'),
  phone: text(40, 'Numéro de téléphone').describe('Téléphone de la personne'),
  linkedin_url: text(500, 'Lien LinkedIn').describe('Profil LinkedIn de la personne'),
  source_url: text(2000, 'Lien').describe('Lien de l’annonce ou de la page où la mission a été repérée'),
  source_name: text(100, 'Nom de source').describe('Source, parmi celles de l’utilisatrice (« Malt », « LinkedIn »…) ; jamais créée'),
  notes: text(MCP_TEXT_LIMITS.content, 'Texte des notes').describe('Ce qu’on sait de la mission ou de l’entreprise'),
  next_action: text(300, 'Texte de la prochaine action').describe('Prochaine action prévue'),
  estimated_amount: z
    .number()
    .min(0, 'Montant positif attendu')
    .max(10_000_000, 'Montant trop élevé')
    .optional()
    .describe('Montant estimé de la mission, en euros hors taxes'),
})

const MATCHED_BY = ['registration', 'domain', 'name', 'email', 'linkedin', 'same_name'] as const satisfies readonly NonNullable<
  AddedProspect['matchedBy']
>[]

const output = z.object({
  alreadyExisted: z.boolean().describe('Vrai si rien n’a été écrit : la fiche (et la personne) étaient déjà dans Filonea'),
  companyCreated: z.boolean(),
  personAdded: z.boolean(),
  matchedBy: z
    .enum(MATCHED_BY)
    .nullable()
    .describe(
      'Ce qui a fait reconnaître une fiche ou une personne déjà suivie : registration (SIREN), domain (site), name (même nom ' +
        'd’entreprise), email, linkedin, same_name (même personne dans la fiche)'
    ),
  sourceMatched: z.boolean().nullable().describe('Source demandée retrouvée (true) ou inconnue, fiche créée sans source (false)'),
  message: z.string(),
  prospect: prospectSummarySchema,
})

function messageFor(added: AddedProspect): string {
  if (added.alreadyExisted) {
    return 'Déjà dans Filonea : rien n’a été modifié. Pour garder la trace de cette mission, note-la sur cette fiche avec log_interaction (type note).'
  }
  if (added.companyCreated) return added.personAdded ? 'Fiche et personne ajoutées.' : 'Fiche ajoutée.'
  return 'Entreprise déjà suivie : la personne a été ajoutée à sa fiche (le lien et les notes de la mission n’y sont pas recopiés).'
}

export function registerIntakeTools(server: McpServer, ctx: ServiceContext): void {
  server.registerTool(
    'create_prospect',
    {
      title: 'Ajouter une fiche',
      description:
        'Ajoute dans Filonea une entreprise, une personne à contacter, ou les deux, avec ce qu’on sait de la mission ' +
        '(lien de l’annonce, source, notes, prochaine action, montant). Une entreprise ou une personne déjà suivie ' +
        '(SIREN, site, même nom, e-mail, LinkedIn) n’est pas ajoutée une seconde fois : la fiche existante est renvoyée.',
      inputSchema: input,
      outputSchema: output,
      annotations: writes(true),
    },
    async (args) =>
      guarded(
        'create_prospect',
        async () => {
          const added = await addProspect(ctx, {
            company: {
              name: args.company_name,
              website: args.website,
              registrationId: args.registration_id,
              city: args.city,
              sector: args.sector,
            },
            person: {
              firstName: args.first_name,
              lastName: args.last_name,
              role: args.role,
              email: args.email,
              phone: args.phone,
              linkedinUrl: args.linkedin_url,
            },
            mission: {
              sourceUrl: args.source_url,
              sourceName: args.source_name,
              notes: args.notes,
              nextAction: args.next_action,
              estimatedAmount: args.estimated_amount,
            },
          })
          if (!added.ok) return toolError(added.error.message, added.error.code)
          const prospect = await readProspectSummary(ctx, added.data.companyId)
          if (!prospect.ok) return toolError('Fiche enregistrée, mais impossible de la relire : vérifie avec search_prospects', 'reread_failed')
          return toolResult({
            alreadyExisted: added.data.alreadyExisted,
            companyCreated: added.data.companyCreated,
            personAdded: added.data.personAdded,
            matchedBy: added.data.matchedBy,
            sourceMatched: added.data.sourceMatched,
            message: messageFor(added.data),
            prospect: toProspectSummary(prospect.data),
          } satisfies z.infer<typeof output>)
        },
        WRITE_FAILED
      )
  )
}
