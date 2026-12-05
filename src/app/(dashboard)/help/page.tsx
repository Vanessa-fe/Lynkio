import Link from 'next/link'
import { ArrowRight, Bot, LifeBuoy } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { SupportForm } from '@/components/support/support-form'
import { CONNECT_GUIDE_PATH } from '@/lib/mcp/connect-guide'
import { supportDefaults } from '@/lib/support-defaults'

export default async function HelpPage() {
  const defaults = await supportDefaults()

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold">
          <LifeBuoy className="h-7 w-7 text-primary" aria-hidden />
          Aide
        </h1>
      </div>
      <Link href={CONNECT_GUIDE_PATH} className="group block">
        <Card className="transition-colors group-hover:border-primary/40">
          <CardContent className="flex items-center gap-4 pt-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10">
              <Bot className="h-5 w-5 text-violet-500" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Connecter votre assistant IA à Filonea</span>
              <span className="block text-sm text-muted-foreground">
                Ajoutez une mission, notez un échange ou programmez une relance en parlant à votre assistant IA.
              </span>
            </span>
            <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </CardContent>
        </Card>
      </Link>
      <Card>
        <CardContent className="pt-6">
          <SupportForm defaultName={defaults.name} defaultEmail={defaults.email} />
        </CardContent>
      </Card>
    </div>
  )
}
