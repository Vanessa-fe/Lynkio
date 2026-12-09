'use server'

import { headers } from 'next/headers'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser } from '@/lib/supabase/auth'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { captureServerError, captureServerEvent } from '@/lib/posthog-server'
import { syncBrevoContact } from '@/lib/brevo'
import {
  INVALID_TRIAL_CODE_MESSAGE,
  REDEEM_ERROR_MESSAGES,
  isTrialCodeFormat,
  normalizeTrialCode,
  type RedeemReason,
} from '@/lib/trial-codes'

type BillingResult = { url?: string; error?: string }

const UNAVAILABLE = 'Le paiement est indisponible pour le moment : réessayez dans un instant.'

/** Adresse du site vue par le navigateur, pour revenir au bon endroit après Stripe */
async function currentOrigin(): Promise<string | undefined> {
  const list = await headers()
  const origin = list.get('origin')
  if (origin) return origin
  const host = list.get('x-forwarded-host') ?? list.get('host')
  if (!host) return undefined
  return `${list.get('x-forwarded-proto') ?? 'https'}://${host}`
}

async function callBilling(body: Record<string, string>): Promise<BillingResult> {
  const user = await getAuthUser()
  if (!user) return { error: 'Vous devez être connecté' }
  const supabase = await createClient()
  try {
    const { data, error } = await supabase.functions.invoke<BillingResult>('billing', {
      body: { ...body, origin: await currentOrigin() },
    })
    if (error) {
      const detail =
        error instanceof FunctionsHttpError
          ? ((await error.context.json().catch(() => null)) as BillingResult | null)?.error
          : null
      return { error: detail ?? UNAVAILABLE }
    }
    return data ?? { error: UNAVAILABLE }
  } catch (error) {
    captureServerError(error, user.id, { action: `billing_${body.action}` })
    return { error: UNAVAILABLE }
  }
}

/** Page de paiement Stripe pour une offre (ou l'espace client si un abonnement existe déjà) */
export async function startCheckout(plan: string, interval: string): Promise<BillingResult> {
  if (!['essentiel', 'pro'].includes(plan) || !['month', 'year'].includes(interval)) return { error: 'Offre invalide' }
  return callBilling({ action: 'checkout', plan, interval })
}

/** Espace client Stripe : changer d'offre ou de carte, factures, résiliation */
export async function openBillingPortal(): Promise<BillingResult> {
  return callBilling({ action: 'portal' })
}

/** Recopie l'abonnement depuis Stripe, au retour de la page de paiement (avant la notification de Stripe) */
export async function syncBilling(): Promise<void> {
  await callBilling({ action: 'sync' })
}

type RedeemResult = { trialEndsAt?: string; error?: string }

/**
 * Rattrapage depuis la page Abonnement : applique un code d'essai au compte connecté (inscription faite sans le
 * lien). La base fait le calcul (inscription + N jours) et refuse ce qui ne va pas (migration 00113).
 */
export async function redeemTrialCode(input: string): Promise<RedeemResult> {
  const parsed = z.string().max(40).refine(isTrialCodeFormat).safeParse(input)
  if (!parsed.success) return { error: INVALID_TRIAL_CODE_MESSAGE }

  const user = await getAuthUser()
  if (!user) return { error: 'Vous devez être connecté' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('redeem_trial_code', { p_code: normalizeTrialCode(parsed.data) })
  if (error || !data) {
    captureServerError(error ?? new Error('redeem_trial_code: réponse vide'), user.id, { action: 'redeem_trial_code' })
    return { error: 'Impossible d’activer le code pour le moment : réessayez dans un instant.' }
  }

  const result = data as { reason: RedeemReason; trial_ends_at?: string }
  if (result.reason !== 'ok') return { error: REDEEM_ERROR_MESSAGES[result.reason] ?? INVALID_TRIAL_CODE_MESSAGE }

  // La fiche Brevo existe déjà (adresse confirmée) : sans ça, l'e-mail « votre essai se termine » partirait au 14e jour
  syncBrevoContact(supabase, user.id)
  captureServerEvent(user.id, 'trial_code_redeemed', { source: 'billing_page' })
  revalidatePath('/', 'layout')
  return { trialEndsAt: result.trial_ends_at }
}
