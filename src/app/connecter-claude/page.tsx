import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/legal-page'
import { CopyMcpUrl } from '@/components/oauth/copy-mcp-url'
import { PLAN_LABELS, PLAN_LIMITS } from '@/lib/billing'
import { CONNECT_EXAMPLES, CONNECT_GUIDE_PATH, CONNECT_STEPS, mcpLimitsSentence } from '@/lib/mcp/connect-guide'
import { CONSENT_CANNOT_LINES, CONSENT_TOOL_LINES } from '@/lib/mcp/consent-copy'
import { mcpResourceUrl } from '@/lib/mcp/resource-metadata'
import { SITE_URL } from '@/lib/site'
import { SIGNUPS_OPEN } from '@/lib/constants/signup'

export const metadata: Metadata = {
  title: 'Connecter Claude à Filonea',
  description:
    'Ajoutez Filonea à Claude en 2 minutes : Claude lit vos fiches, note vos échanges et programme vos relances, avec votre accord.',
  alternates: { canonical: CONNECT_GUIDE_PATH },
}

// Page publique (étape O6) : on peut l'envoyer à quelqu'un qui n'est pas connecté. L'adresse du serveur est la même
// que celle publiée dans les métadonnées OAuth (O3) ; « pourra / ne pourra pas » vient de consent-copy.ts, comme la
// page d'autorisation.
export default function ConnectClaudePage() {
  const serverUrl = mcpResourceUrl(SITE_URL)
  // Les deux premières étapes se font avant de coller l'adresse : elle s'affiche entre l'étape 2 et l'étape 3
  const [beforeUrl, afterUrl] = [CONNECT_STEPS.slice(0, 2), CONNECT_STEPS.slice(2)]

  return (
    <LegalPage title="Connecter Claude à Filonea" updatedAt={null}>
      <p>
        Une fois connecté, Claude travaille dans votre compte Filonea, avec vos droits. Vous lui parlez normalement, par
        exemple :
      </p>
      <ul>
        {CONNECT_EXAMPLES.map((example) => (
          <li key={example}>« {example} »</li>
        ))}
      </ul>

      <h2>Avant de commencer</h2>
      <ul>
        <li>
          Un compte Filonea avec un abonnement Essentiel ou Pro, ou un essai en cours.
          {/* Inscriptions fermées : pas de lien vers une page d'inscription qui ne s'ouvre pas */}
          {SIGNUPS_OPEN && (
            <>
              {' '}Pas encore de compte ? <Link href="/signup">Essayer Filonea</Link>.
            </>
          )}
        </li>
        <li>
          Un compte Claude. Avec l’offre gratuite de Claude, vous pouvez ajouter un seul connecteur personnalisé. Avec
          une offre Team ou Enterprise, c’est le propriétaire de votre organisation Claude qui ajoute le connecteur ;
          vous cliquez ensuite sur « Connecter ».
        </li>
      </ul>

      <h2>Les étapes</h2>
      <ol className="list-decimal space-y-3 pl-6">
        {beforeUrl.map((step) => (
          <Step key={step.title} {...step} />
        ))}
      </ol>
      <div className="not-prose my-4">
        <p className="mb-2 text-sm font-medium text-ink">Adresse de Filonea</p>
        <CopyMcpUrl url={serverUrl} from="guide" />
      </div>
      <ol start={beforeUrl.length + 1} className="list-decimal space-y-3 pl-6">
        {afterUrl.map((step) => (
          <Step key={step.title} {...step} />
        ))}
      </ol>

      <h2>Ce que Claude pourra faire</h2>
      <ul>
        {Object.values(CONSENT_TOOL_LINES).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h2>Ce qu’il ne pourra pas faire</h2>
      <ul>
        {CONSENT_CANNOT_LINES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>
        Les personnes qui ont demandé à ne plus être contactées n’apparaissent jamais avec leurs coordonnées. Les fiches
        que Claude crée sont marquées « via un assistant IA » dans Filonea.
      </p>

      <h2>Le déconnecter</h2>
      <p>
        Dans Filonea : Paramètres &gt; <Link href="/settings/assistants">Assistants connectés</Link>, puis
        « Déconnecter ». L’accès est coupé tout de suite. Vous pouvez aussi retirer le connecteur dans Claude, depuis
        l’onglet « Connecteurs ».
      </p>

      <h2>En cas de souci</h2>
      <ul>
        <li>
          <strong>Claude dit « Votre essai gratuit est terminé »</strong> : choisissez une offre dans Filonea
          (Paramètres &gt; Abonnement), puis réessayez.
        </li>
        <li>
          <strong>Claude n’arrive plus à joindre Filonea</strong> : il a peut-être été déconnecté. Reconnectez-le
          depuis l’onglet « Connecteurs » de Claude ; la page d’autorisation de Filonea s’ouvrira à nouveau.
        </li>
        <li>
          <strong>Limites</strong> : {mcpLimitsSentence(PLAN_LIMITS, PLAN_LABELS)} Au-delà, attendez une minute, ou le
          lendemain.
        </li>
        <li>
          Toujours bloquée ? Écrivez-nous depuis la page <Link href="/help">Aide</Link> de Filonea, ou par la page{' '}
          <Link href="/contact">Contact</Link>.
        </li>
      </ul>
    </LegalPage>
  )
}

function Step({ title, detail }: { title: string; detail: string }) {
  return (
    <li>
      <strong>{title}</strong>
      <br />
      {detail}
    </li>
  )
}
