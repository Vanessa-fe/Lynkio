'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SIGNUPS_CLOSED_MESSAGE, SIGNUPS_OPEN } from '@/lib/constants/signup'
import { SITE_URL, toOrigin } from '@/lib/site'
import { captureServerError, captureServerEvent } from '@/lib/posthog-server'
import { notifySignup, syncBrevoContact } from '@/lib/brevo'
import { INVALID_TRIAL_CODE_MESSAGE, normalizeTrialCode } from '@/lib/trial-codes'
import {
  loginSchema,
  signupSchema,
  resetPasswordSchema,
  updatePasswordSchema,
  type LoginInput,
  type SignupInput,
  type ResetPasswordInput,
  type UpdatePasswordInput,
} from '@/lib/validations/auth'

/**
 * Type de retour pour les actions d'authentification
 */
type ActionResult = {
  success: boolean
  error?: string
  /**
   * Page où aller ensuite. Le navigateur la charge entièrement (window.location) au lieu d'une navigation
   * interne : en passant des pages de connexion à l'application, Safari et Chrome sur iPhone n'affichaient
   * parfois que le haut du tableau de bord (le reste vide, sans le menu) jusqu'à un rechargement.
   */
  redirectTo?: string
}

/**
 * Adresse du site depuis lequel la demande est faite : les liens des e-mails (inscription,
 * mot de passe oublié) ramènent au même endroit, en ligne comme en local.
 * Supabase n'accepte ces adresses que si elles figurent dans ses « Redirect URLs ».
 */
async function requestOrigin(): Promise<string> {
  const requestHeaders = await headers()
  const forwardedHost = requestHeaders.get('x-forwarded-host')
  const forwardedProto = requestHeaders.get('x-forwarded-proto') ?? 'https'
  return (
    toOrigin(requestHeaders.get('origin')) ??
    (forwardedHost ? toOrigin(`${forwardedProto}://${forwardedHost}`) : null) ??
    SITE_URL
  )
}

/**
 * Connexion d'un utilisateur
 */
export async function login(data: LoginInput, requestedPath?: string | null): Promise<ActionResult> {
  // Lien suivi avant la connexion (un bouton d'e-mail, par exemple) : on y revient ensuite.
  // Seulement un chemin du site, jamais une autre adresse ni les pages de connexion.
  const safePath =
    requestedPath && /^\/(?!\/)[\w\-./?=&%]*$/.test(requestedPath) && !/^\/(login|signup|reset-password|update-password|auth)\b/.test(requestedPath)
      ? requestedPath
      : null
  let destination = safePath ?? '/dashboard'

  try {
    // Validation
    const validated = loginSchema.parse(data)

    const supabase = await createClient()

    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: validated.email,
      password: validated.password,
    })

    if (error) {
      return {
        success: false,
        error: 'Email ou mot de passe incorrect',
      }
    }

    const { data: profile } = await supabase
      .from('user_profiles')
      .select('onboarding_completed')
      .eq('id', authData.user.id)
      .maybeSingle()

    const onboardingCompleted = (profile as {
      onboarding_completed: boolean
    } | null)?.onboarding_completed

    if (!onboardingCompleted) {
      destination = '/onboarding'
    }

    captureServerEvent(authData.user.id, 'user_logged_in', { onboarding_completed: !!onboardingCompleted })
  } catch (error) {
    captureServerError(error, undefined, { action: 'login' })
    return {
      success: false,
      error: 'Une erreur est survenue lors de la connexion',
    }
  }

  return { success: true, redirectTo: destination }
}

/**
 * Inscription d'un nouvel utilisateur
 */
export async function signup(data: SignupInput): Promise<ActionResult> {
  if (!SIGNUPS_OPEN) {
    return { success: false, error: SIGNUPS_CLOSED_MESSAGE }
  }

  try {
    // Validation
    const validated = signupSchema.parse(data)

    // Champ caché rempli : un robot. On lui répond comme à une vraie inscription, sans rien créer
    if (validated.website) {
      captureServerEvent('signup-bot', 'signup_bot_blocked')
      return { success: true }
    }

    const supabase = await createClient()

    // Code d'essai : vérifié avant de créer le compte, pour le dire tout de suite plutôt que d'inscrire la
    // personne avec 14 jours sans prévenir. La base l'applique ensuite elle-même (trigger de la migration 00113).
    const trialCode = validated.trialCode?.trim() ? normalizeTrialCode(validated.trialCode) : undefined
    if (trialCode) {
      const { data: available, error: codeError } = await supabase.rpc('trial_code_available', { p_code: trialCode })
      if (codeError) throw codeError
      if (!available) return { success: false, error: INVALID_TRIAL_CODE_MESSAGE }
    }

    const { data: authData, error } = await supabase.auth.signUp({
      email: validated.email,
      password: validated.password,
      options: {
        emailRedirectTo: `${await requestOrigin()}/auth/callback`,
        // Accord marketing, recopié dans Brevo (OPT_IN) à la confirmation de l'adresse.
        // trial_code : lu par la base à la création de la ligne billing (essai compté depuis l'inscription)
        data: { marketing_opt_in: validated.marketingOptIn === true, ...(trialCode ? { trial_code: trialCode } : {}) },
      },
    })

    if (error) {
      return {
        success: false,
        error:
          error.code === 'weak_password'
            ? 'Mot de passe trop faible ou trop courant : choisissez-en un autre.'
            : 'Impossible de créer le compte. Cet email est peut-être déjà utilisé.',
      }
    }

    if (!authData.user) {
      return {
        success: false,
        error: 'Une erreur est survenue lors de la création du compte',
      }
    }

    // Le profil utilisateur sera créé automatiquement par un trigger PostgreSQL
    // Pas besoin de le créer manuellement ici

    // Adresse déjà inscrite : Supabase répond comme pour un nouveau compte, mais sans identité.
    // Ce n'est pas une inscription.
    if (authData.user.identities?.length !== 0) {
      captureServerEvent(authData.user.id, 'user_signed_up', {
        email_confirmation_required: !authData.session,
        with_trial_code: Boolean(trialCode),
      })
      notifySignup({ email: validated.email, confirmationRequired: !authData.session })
      // Adresse à confirmer : l'ajout à la liste se fait au clic sur le lien (/auth/confirm)
      if (authData.session) syncBrevoContact(supabase, authData.user.id, { withOptIn: true })
    }

    // Sans session, Supabase attend la confirmation de l'adresse email.
    // Ne pas envoyer l'utilisateur vers une page protégée avant cette étape.
    if (!authData.session) {
      return {
        success: true,
      }
    }
  } catch (error) {
    captureServerError(error, undefined, { action: 'signup' })
    return {
      success: false,
      error: 'Une erreur est survenue lors de l\'inscription',
    }
  }

  revalidatePath('/', 'layout')
  redirect('/onboarding')
}

/**
 * Déconnexion de l'utilisateur
 */
export async function logout(): Promise<ActionResult> {
  try {
    const supabase = await createClient()

    // Cet appareil seulement (étape O2) : la portée par défaut, « global », fermait aussi les autres appareils et
    // les assistants connectés (Claude…), qui perdaient l'accès sans que la personne l'ait demandé. Pour couper un
    // assistant : Paramètres > Assistants connectés.
    const { error } = await supabase.auth.signOut({ scope: 'local' })

    if (error) {
      return {
        success: false,
        error: 'Impossible de se déconnecter',
      }
    }
  } catch (error) {
    return {
      success: false,
      error: 'Une erreur est survenue lors de la déconnexion',
    }
  }

  revalidatePath('/', 'layout')
  redirect('/login')
}

/**
 * Demande de réinitialisation de mot de passe
 */
export async function resetPassword(data: ResetPasswordInput): Promise<ActionResult> {
  try {
    // Validation
    const validated = resetPasswordSchema.parse(data)

    const supabase = await createClient()

    const { error } = await supabase.auth.resetPasswordForEmail(validated.email, {
      redirectTo: `${await requestOrigin()}/auth/callback?next=/update-password`,
    })

    if (error) {
      return {
        success: false,
        error: 'Impossible d\'envoyer l\'email de réinitialisation',
      }
    }

    return {
      success: true,
    }
  } catch (error) {
    return {
      success: false,
      error: 'Une erreur est survenue lors de la réinitialisation',
    }
  }
}

/**
 * Mise à jour du mot de passe
 */
export async function updatePassword(data: UpdatePasswordInput): Promise<ActionResult> {
  try {
    // Validation
    const validated = updatePasswordSchema.parse(data)

    const supabase = await createClient()

    const { error } = await supabase.auth.updateUser({
      password: validated.password,
    })

    if (error) {
      return {
        success: false,
        error:
          error.code === 'weak_password'
            ? 'Mot de passe trop faible ou trop courant : choisissez-en un autre.'
            : error.code === 'same_password'
              ? 'Choisissez un mot de passe différent de l’ancien.'
              : 'Impossible de mettre à jour le mot de passe',
      }
    }
  } catch (error) {
    return {
      success: false,
      error: 'Une erreur est survenue lors de la mise à jour',
    }
  }

  return { success: true, redirectTo: '/dashboard' }
}
