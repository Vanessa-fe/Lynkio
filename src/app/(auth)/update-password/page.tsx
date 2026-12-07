'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  updatePasswordSchema,
  type UpdatePasswordInput,
} from '@/lib/validations/auth'
import { updatePassword } from '@/lib/actions/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { isNavigationError } from '@/lib/utils/navigation-error'

export default function UpdatePasswordPage() {
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdatePasswordInput>({
    resolver: zodResolver(updatePasswordSchema),
  })

  const onSubmit = async (data: UpdatePasswordInput) => {
    setError(null)
    setIsLoading(true)

    // Chargement de la page suivante en cours : le bouton reste en attente jusqu'au changement de page
    let leaving = false
    try {
      const result = await updatePassword(data)

      // Action réussie : le serveur redirige et ne renvoie rien (la navigation est déjà en cours)
      if (result?.success && result.redirectTo) {
        // Chargement complet : la page arrive entière, avec son menu (voir actions/auth.ts)
        leaving = true
        window.location.assign(result.redirectTo)
        return
      }
      if (result && !result.success && result.error) {
        setError(result.error)
      }
    } catch (err) {
      // Mot de passe changé : la redirection vers le tableau de bord arrive comme une « erreur »
      if (isNavigationError(err)) return
      setError('Une erreur inattendue est survenue')
    } finally {
      if (!leaving) setIsLoading(false)
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl font-bold">
          Choisir un nouveau mot de passe
        </CardTitle>
        <CardDescription>
          Saisissez votre nouveau mot de passe pour récupérer votre compte
        </CardDescription>
      </CardHeader>
      {/* POST : envoyé avant le chargement du JS, le formulaire ne met pas les champs dans l’adresse (GET par défaut) */}
      <form method="post" onSubmit={handleSubmit(onSubmit)}>
        <CardContent className="space-y-4">
          {error && (
            <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="password">Nouveau mot de passe</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              disabled={isLoading}
              {...register('password')}
            />
            {errors.password && (
              <p className="text-sm text-destructive">{errors.password.message}</p>
            )}
            <p className="text-xs text-muted-foreground">
              Au moins 10 caractères avec majuscule, minuscule, chiffre et symbole (ex. ! ? @ #)
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirmer le mot de passe</Label>
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              disabled={isLoading}
              {...register('confirmPassword')}
            />
            {errors.confirmPassword && (
              <p className="text-sm text-destructive">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? 'Mise à jour...' : 'Mettre à jour le mot de passe'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
