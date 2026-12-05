'use client'

import { Check, Copy } from 'lucide-react'
import posthog from 'posthog-js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/lib/hooks/use-toast'
import { cn } from '@/lib/utils'

/** Adresse du serveur MCP à coller dans un assistant IA, avec « Copier » (guide public et Paramètres) */
export function CopyMcpUrl({ url, from, className }: { url: string; from: 'guide' | 'settings'; className?: string }) {
  const { toast } = useToast()
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast({ title: 'Adresse copiée', description: 'Collez-la dans les réglages de votre assistant IA.' })
      // Mesure de l'intérêt pour le connecteur ; les connexions réelles se lisent dans mcp_tool_calls
      posthog.capture('mcp_guide_url_copied', { from })
    } catch {
      toast({ variant: 'destructive', title: 'Copie impossible', description: 'Sélectionnez l’adresse et copiez-la à la main.' })
    }
  }

  return (
    <div className={cn('flex flex-col gap-2 sm:flex-row sm:items-center', className)}>
      {/* break-all : l'adresse passe à la ligne sur un petit écran au lieu de déborder */}
      <code className="min-w-0 flex-1 select-all break-all rounded-md border bg-muted px-3 py-2 font-mono text-sm">
        {url}
      </code>
      <Button type="button" variant="outline" onClick={copy} className="shrink-0">
        {copied ? <Check className="mr-2 h-4 w-4" aria-hidden /> : <Copy className="mr-2 h-4 w-4" aria-hidden />}
        {copied ? 'Copiée' : 'Copier'}
      </Button>
    </div>
  )
}
