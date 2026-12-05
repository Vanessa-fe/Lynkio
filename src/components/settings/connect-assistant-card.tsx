import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CopyMcpUrl } from '@/components/oauth/copy-mcp-url'
import { CONNECT_GUIDE_PATH } from '@/lib/mcp/connect-guide'
import { mcpResourceUrl } from '@/lib/mcp/resource-metadata'
import { SITE_URL } from '@/lib/site'

/** Point d'entrée dans Paramètres > Assistants connectés (étape O6) : l'adresse à coller et le lien du guide */
export function ConnectAssistantCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connecter un assistant IA</CardTitle>
        <CardDescription>
          Dans votre assistant IA, ajoutez un serveur MCP personnalisé avec cette adresse, puis autorisez-le dans Filonea.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <CopyMcpUrl url={mcpResourceUrl(SITE_URL)} from="settings" />
        <Link
          href={CONNECT_GUIDE_PATH}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          Voir le guide pas à pas
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  )
}
