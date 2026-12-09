'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Ticket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { redeemTrialCode } from '@/lib/actions/billing'
import { CONNECTION_ERROR } from '@/lib/constants/errors'

const longDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(
    new Date(iso)
  )

/**
 * Rattrapage d'un code d'essai, pour une testeuse inscrite sans son lien. defaultCode : ?code= de l'adresse.
 * Pas d'activation automatique au chargement : la personne clique, elle sait ce qui se passe.
 */
export function TrialCodeForm({ defaultCode = '' }: { defaultCode?: string }) {
  const router = useRouter()
  const [code, setCode] = useState(defaultCode)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trialEnd, setTrialEnd] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      const result = await redeemTrialCode(code)
      if (result.error) setError(result.error)
      else if (result.trialEndsAt) {
        setTrialEnd(result.trialEndsAt)
        router.refresh()
      }
    } catch {
      setError(CONNECTION_ERROR)
    }
    setPending(false)
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start gap-3 space-y-0">
        <Ticket className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1.5">
          <CardTitle className="text-base">Vous avez un code d&apos;essai ?</CardTitle>
          <CardDescription>Il prolonge votre essai gratuit de l&apos;offre Pro, compté depuis votre inscription.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {trialEnd ? (
          <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            C&apos;est fait : votre essai Pro court jusqu&apos;au {longDate(trialEnd)}.
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2">
              <Label htmlFor="trial-code">Code</Label>
              <Input
                id="trial-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="FILO-XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
                disabled={pending}
              />
            </div>
            <Button type="submit" disabled={pending || !code.trim()}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Activer
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
