import { authorizationServerOf, protectedResourceMetadata } from '@/lib/mcp/resource-metadata'
import { SITE_URL } from '@/lib/site'

// Métadonnées OAuth du serveur MCP (étape O3, RFC 9728), à l'adresse que donne le 401 de /api/mcp. Document
// public, lu par les assistants avant toute connexion : exclu du middleware (src/proxy.ts laisse passer
// /.well-known/) et lisible depuis un navigateur (CORS ouvert, comme le demande la RFC pour un client web).

// Pas de clé, pas de cookie : le document ne dépend que de la configuration
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
}

export function GET(): Response {
  const authorizationServer = authorizationServerOf(process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (!authorizationServer) {
    // Configuration incomplète : ne jamais publier une fiche fausse (qu'un assistant garderait en cache)
    return Response.json({ error: 'server_error' }, { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })
  }
  return Response.json(protectedResourceMetadata(SITE_URL, authorizationServer), {
    headers: { ...CORS_HEADERS, 'Cache-Control': 'public, max-age=3600' },
  })
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, 'Access-Control-Max-Age': '86400' } })
}
