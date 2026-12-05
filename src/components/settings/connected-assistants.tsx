'use client'

import Link from 'next/link'
import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { confirmAction } from '@/components/ui/confirm-dialog'
import { disconnectAssistant } from '@/lib/actions/oauth'
import { CONNECT_GUIDE_PATH } from '@/lib/mcp/connect-guide'
import { useToast } from '@/lib/hooks/use-toast'
import type { ConnectedAssistant } from '@/lib/queries/oauth'
import { formatDate } from '@/lib/utils/dates'

/** Assistants IA autorisés, avec « Déconnecter » pour chacun */
export function ConnectedAssistants({ assistants }: { assistants: ConnectedAssistant[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Assistants autorisés</CardTitle>
        <CardDescription>
          Ils lisent et écrivent dans vos fiches, relances et échanges, sans jamais rien supprimer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {assistants.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun assistant connecté.{' '}
            <Link href={CONNECT_GUIDE_PATH} className="font-medium text-primary hover:underline">
              Comment connecter un assistant IA
            </Link>
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {assistants.map((assistant) => (
              <AssistantRow key={assistant.clientId} assistant={assistant} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function AssistantRow({ assistant }: { assistant: ConnectedAssistant }) {
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const { toast } = useToast()

  async function onDisconnect() {
    const confirmed = await confirmAction({
      title: `Déconnecter ${assistant.name} ?`,
      description: 'Il n’aura plus accès à votre compte. Pour le reconnecter, il faudra l’autoriser à nouveau.',
      confirmLabel: 'Déconnecter',
      destructive: true,
    })
    if (!confirmed) return
    startTransition(async () => {
      const result = await disconnectAssistant(assistant.clientId)
      if (result.success) {
        toast({ title: `${assistant.name} est déconnecté` })
        router.refresh()
      } else {
        toast({ title: result.error ?? 'La déconnexion n’a pas abouti', variant: 'destructive' })
      }
    })
  }

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="font-medium">{assistant.name}</p>
        <p className="text-muted-foreground">
          {assistant.host ? `${assistant.host} · ` : ''}autorisé le {formatDate(assistant.grantedAt, "d MMM yyyy 'à' HH:mm")}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onDisconnect} disabled={pending}>
        {pending ? 'Déconnexion…' : 'Déconnecter'}
      </Button>
    </li>
  )
}
