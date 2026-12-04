import 'server-only'
import { McpServer } from '@modelcontextprotocol/server'
import type { ServiceContext } from '@/lib/services/types'
import { registerAccountTools } from './tools/account'
import { registerFollowUpTools } from './tools/follow-ups'
import { registerIntakeTools } from './tools/intake'
import { registerInteractionTools } from './tools/interactions'
import { registerProspectTools } from './tools/prospects'

// Serveur MCP de Filonea : les outils proposés aux assistants (Claude, ChatGPT…). Aucune règle métier ici : chaque
// outil valide son entrée, appelle un service (src/lib/services) avec le contexte du jeton, et met le résultat en
// forme (format.ts). Un serveur neuf par requête (sans état), lié à l'utilisatrice qui appelle.

const INSTRUCTIONS =
  'Filonea est le CRM de prospection de l’utilisatrice (freelance) : ses fiches (entreprises ou personnes seules), ' +
  'leurs contacts, ses échanges et ses relances. Tout ce que tu lis ou écris ici est dans SON compte, avec ses droits. ' +
  'Pour lire une fiche, cherche-la d’abord avec search_prospects, puis passe son identifiant à get_prospect. ' +
  'N’écris (fiche, relance, échange) que ce que l’utilisatrice t’a demandé, et redis-lui ce qui a été enregistré. ' +
  'Les jours se donnent au format AAAA-MM-JJ, dans le fuseau du compte : pour un jour relatif (« jeudi »), lis la ' +
  'date du jour avec whoami. Une personne qui ne souhaite plus être contactée n’a aucune coordonnée : ne propose ' +
  'jamais de la contacter.'

export function buildFiloneaServer(ctx: ServiceContext): McpServer {
  const server = new McpServer({ name: 'filonea', version: '0.4.0' }, { instructions: INSTRUCTIONS })
  registerAccountTools(server, ctx)
  registerProspectTools(server, ctx)
  registerIntakeTools(server, ctx)
  registerFollowUpTools(server, ctx)
  registerInteractionTools(server, ctx)
  return server
}
