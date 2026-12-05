import type { Metadata } from 'next'
import { ConnectClaudeCard } from '@/components/settings/connect-claude-card'
import { ConnectedAssistants } from '@/components/settings/connected-assistants'
import { getConnectedAssistants } from '@/lib/queries/oauth'

export const metadata: Metadata = { title: 'Assistants connectés - Filonea' }

export default async function ConnectedAssistantsPage() {
  // Liste illisible (serveur OAuth pas encore activé, Supabase injoignable) : affichée vide, sans planter
  const { assistants } = await getConnectedAssistants()

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold">Assistants connectés</h1>
        <p className="mt-2 text-muted-foreground">
          Les assistants IA (Claude…) que vous avez autorisés à travailler dans votre compte Filonea.
        </p>
      </div>
      <ConnectClaudeCard />
      <ConnectedAssistants assistants={assistants} />
    </div>
  )
}
