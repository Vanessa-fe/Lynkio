import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { ConsentButtons } from '@/components/oauth/consent-buttons'
import { decideAuthorization } from '@/lib/actions/oauth'
import { getAccess } from '@/lib/billing'
import { CONSENT_CANNOT_LINES, CONSENT_TOOL_LINES } from '@/lib/mcp/consent-copy'
import { getBilling } from '@/lib/queries/billing'
import { readAuthorization } from '@/lib/queries/oauth'

export const metadata: Metadata = {
  title: 'Autoriser un assistant - Filonea',
  robots: { index: false },
}

// Page de consentement du serveur OAuth de Supabase (réglage « Authorization Path », étape O4) : un assistant
// (Claude…) demande l'accès au compte. Pas connectée : le middleware passe par /login en gardant la demande.

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { authorization_id: authorizationId } = await searchParams
  const request = await readAuthorization(authorizationId)

  // Accord déjà donné à cet assistant : retour direct, avec un code
  if (request.kind === 'redirect') redirect(request.url)

  if (request.kind === 'invalid') {
    return (
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Demande plus valable</CardTitle>
          <CardDescription>
            Cette demande d’accès a expiré ou a déjà été utilisée. Relancez la connexion à Filonea depuis votre
            assistant.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-primary">
            Aller à mon tableau de bord
          </Link>
        </CardFooter>
      </Card>
    )
  }

  // Essai terminé : le serveur MCP refuserait chaque appel, on ne propose pas d'accord inutile
  const canApprove = getAccess(await getBilling()).allowed

  return (
    <Card>
      <CardHeader className="space-y-3">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-xl font-semibold text-primary"
        >
          {request.clientName.charAt(0).toUpperCase()}
        </span>
        <CardTitle className="text-2xl font-bold">
          {request.clientName} demande l’accès à votre compte Filonea
        </CardTitle>
        <CardDescription>
          Compte : <span className="font-medium text-foreground">{request.email}</span>
        </CardDescription>
      </CardHeader>

      <form action={decideAuthorization}>
        <input type="hidden" name="authorization_id" value={request.authorizationId} />
        <CardContent className="space-y-5 text-sm">
          {request.redirectHost && (
            <p className="rounded-md border bg-muted/40 p-3">
              Après votre choix, vous serez renvoyée vers <strong>{request.redirectHost}</strong>. Si ce n’est pas
              l’assistant que vous venez de connecter, refusez.
            </p>
          )}

          {canApprove ? (
            <>
              <div>
                <p className="mb-2 font-medium">Il pourra :</p>
                <ul className="space-y-1.5">
                  {Object.values(CONSENT_TOOL_LINES).map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-2 font-medium">Il ne pourra pas :</p>
                <ul className="space-y-1.5">
                  {CONSENT_CANNOT_LINES.map((line) => (
                    <li key={line} className="flex items-start gap-2 text-muted-foreground">
                      <X className="mt-0.5 size-4 shrink-0" aria-hidden />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-muted-foreground">
                Vous pourrez le déconnecter à tout moment dans Paramètres &gt; Assistants connectés.
              </p>
            </>
          ) : (
            <p className="rounded-md bg-destructive/10 p-3 text-destructive">
              Votre essai gratuit est terminé : un assistant ne peut pas encore accéder à votre compte.{' '}
              <Link href="/billing" className="underline">
                Choisir une offre
              </Link>
            </p>
          )}
        </CardContent>
        <CardFooter>
          <ConsentButtons canApprove={canApprove} />
        </CardFooter>
      </form>
    </Card>
  )
}
