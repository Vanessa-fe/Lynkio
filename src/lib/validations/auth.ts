import { z } from 'zod'
import { INVALID_TRIAL_CODE_MESSAGE, isTrialCodeFormat } from '@/lib/trial-codes'

/**
 * Schémas de validation pour l'authentification
 */

// Même règle que Supabase (Authentication > Email > Password requirements) : minuscule, majuscule,
// chiffre et symbole. Sinon Supabase refuserait un mot de passe que le formulaire a accepté.
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|<>?,./`~])/
const STRONG_PASSWORD_MESSAGE =
  'Le mot de passe doit contenir au moins une majuscule, une minuscule, un chiffre et un symbole (ex. ! ? @ #)'

export const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'L\'email est requis')
    .email('L\'email n\'est pas valide'),
  password: z
    .string()
    .min(1, 'Le mot de passe est requis')
    .min(6, 'Le mot de passe doit contenir au moins 6 caractères'),
})

export const signupSchema = z.object({
  email: z
    .string()
    .min(1, 'L\'email est requis')
    .email('L\'email n\'est pas valide'),
  password: z
    .string()
    .min(1, 'Le mot de passe est requis')
    .min(10, 'Le mot de passe doit contenir au moins 10 caractères')
    .regex(STRONG_PASSWORD, STRONG_PASSWORD_MESSAGE),
  confirmPassword: z.string().min(1, 'La confirmation du mot de passe est requise'),
  // Accord pour les conseils et nouveautés par e-mail (case non cochée par défaut)
  marketingOptIn: z.boolean().optional(),
  // Piège à robots : champ caché qu'une personne laisse toujours vide
  website: z.string().max(200).optional(),
  // Code d'essai (campagne testeuses) : facultatif ; sa validité réelle est vérifiée en base
  trialCode: z
    .string()
    .max(40)
    .optional()
    .refine((code) => !code?.trim() || isTrialCodeFormat(code), INVALID_TRIAL_CODE_MESSAGE),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'Les mots de passe ne correspondent pas',
  path: ['confirmPassword'],
})

export const resetPasswordSchema = z.object({
  email: z
    .string()
    .min(1, 'L\'email est requis')
    .email('L\'email n\'est pas valide'),
})

export const updatePasswordSchema = z.object({
  password: z
    .string()
    .min(1, 'Le mot de passe est requis')
    .min(10, 'Le mot de passe doit contenir au moins 10 caractères')
    .regex(STRONG_PASSWORD, STRONG_PASSWORD_MESSAGE),
  confirmPassword: z.string().min(1, 'La confirmation du mot de passe est requise'),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'Les mots de passe ne correspondent pas',
  path: ['confirmPassword'],
})

export type LoginInput = z.infer<typeof loginSchema>
export type SignupInput = z.infer<typeof signupSchema>
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>
