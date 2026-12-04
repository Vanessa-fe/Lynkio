'use client'

import { useFormStatus } from 'react-dom'
import { Button } from '@/components/ui/button'

/** Boutons de la page de consentement : un seul envoi possible, puis le retour vers l'assistant */
export function ConsentButtons({ canApprove }: { canApprove: boolean }) {
  const { pending, data } = useFormStatus()
  const choice = pending ? data?.get('decision') : null
  return (
    <div className="flex w-full flex-col-reverse gap-3 sm:flex-row">
      <Button type="submit" name="decision" value="deny" variant="outline" className="flex-1" disabled={pending}>
        {choice === 'deny' ? 'Refus…' : 'Refuser'}
      </Button>
      {canApprove && (
        <Button type="submit" name="decision" value="approve" className="flex-1" disabled={pending}>
          {choice === 'approve' ? 'Autorisation…' : 'Autoriser'}
        </Button>
      )}
    </div>
  )
}
