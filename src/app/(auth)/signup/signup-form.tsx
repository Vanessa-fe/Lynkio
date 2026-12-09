'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { signupSchema, type SignupInput } from '@/lib/validations/auth'
import { signup } from '@/lib/actions/auth'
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

export function SignupForm({ defaultTrialCode }: { defaultTrialCode?: string }) {
  const [error, setError] = useState<string | null>(null)
  // Champ replié par défaut, ouvert d'office quand le lien apporte un code
  const [showTrialCode, setShowTrialCode] = useState(Boolean(defaultTrialCode))
  const [success, setSuccess] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { trialCode: defaultTrialCode ?? '' },
  })

  const onSubmit = async (data: SignupInput) => {
    setError(null)
    setSuccess(false)
    setIsLoading(true)

    try {
      const result = await signup(data)

      // Compte créé avec session : le serveur redirige et ne renvoie rien
      if (result?.success) {
        setSuccess(true)
      } else if (result?.error) {
        setError(result.error)
      }
    } catch (err) {
      // Inscription réussie : la redirection vers l'onboarding arrive comme une « erreur »
      if (isNavigationError(err)) return
      setError('Une erreur inattendue est survenue')
    } finally {
      setIsLoading(false)
    }
  }

  if (success) {
    return (
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Vérifiez votre email</CardTitle>
          <CardDescription>
            Un email de confirmation a été envoyé
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-md">
            <p className="text-sm text-green-800 dark:text-green-200">
              Nous vous avons envoyé un email de confirmation. Cliquez sur le lien dans
              l&apos;email pour activer votre compte.
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            Vous n&apos;avez pas reçu l&apos;email ? Vérifiez vos spams ou réessayez.
          </p>
        </CardContent>
        <CardFooter>
          <Link href="/login" className="w-full">
            <Button variant="outline" className="w-full">
              Retour à la connexion
            </Button>
          </Link>
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl font-bold">Créer un compte</CardTitle>
        <CardDescription>
          Créez votre compte pour commencer à gérer vos prospects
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
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              placeholder="vous@exemple.com"
              autoComplete="email"
              disabled={isLoading}
              {...register('email')}
            />
            {errors.email && (
              <p className="text-sm text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Mot de passe</Label>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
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
              placeholder="••••••••"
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

          {showTrialCode ? (
            <div className="space-y-2">
              <Label htmlFor="trialCode">Code d&apos;essai</Label>
              <Input
                id="trialCode"
                placeholder="FILO-XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                disabled={isLoading}
                {...register('trialCode')}
              />
              {errors.trialCode ? (
                <p className="text-sm text-destructive">{errors.trialCode.message}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Votre essai gratuit de l&apos;offre Pro passe à la durée offerte par le code.</p>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="text-sm text-primary hover:underline"
              onClick={() => setShowTrialCode(true)}
            >
              J&apos;ai un code d&apos;essai
            </button>
          )}

          {/* Accord marketing : jamais coché d'office ; les e-mails liés à l'essai et au compte partent sans */}
          <label className="flex cursor-pointer items-start gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-input accent-primary"
              {...register('marketingOptIn')}
            />
            <span>Recevoir par e-mail les conseils de prospection et les nouveautés de Filonea (désinscription en un clic).</span>
          </label>

          {/* Piège à robots : invisible et hors de la navigation au clavier, une personne le laisse vide */}
          <div aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
            <label htmlFor="website">Laissez ce champ vide</label>
            <input id="website" type="text" tabIndex={-1} autoComplete="off" {...register('website')} />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col space-y-4">
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? 'Création...' : 'Créer mon compte'}
          </Button>
          <p className="text-xs text-center text-muted-foreground">
            En créant un compte, vous acceptez les{' '}
            <Link href="/conditions" className="underline hover:text-primary">
              conditions générales
            </Link>{' '}
            et la{' '}
            <Link href="/confidentialite" className="underline hover:text-primary">
              politique de confidentialité
            </Link>
.
          </p>
          <p className="text-sm text-center text-muted-foreground">
            Vous avez déjà un compte ?{' '}
            <Link href="/login" className="text-primary hover:underline">
              Se connecter
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  )
}
