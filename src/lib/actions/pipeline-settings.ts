'use server'

import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { UNIQUE_VIOLATION } from '@/lib/db-errors'
import {
  AUTOMATIC_SOURCE_NAME,
  sourceSchema,
  stageSchema,
  type SourceInput,
  type StageInput,
} from '@/lib/validations/pipeline-settings'
import { getAuthUser } from '@/lib/supabase/auth'
import { captureServerError, captureServerEvent } from '@/lib/posthog-server'
import type { SimplifyStepId } from '@/lib/pipeline-simplify'

type ActionResult = {
  success: boolean
  error?: string
}

// Un rôle par compte (index uq_pipeline_stages_role) ; sinon, c'est le nom qui est déjà pris
function uniqueViolationMessage(error: { message?: string }): string {
  return error.message?.includes('uq_pipeline_stages_role')
    ? 'Une autre étape correspond déjà à ce rôle : retirez-le d\'abord de cette étape'
    : 'Une étape porte déjà ce nom'
}

function revalidate() {
  revalidatePath('/settings/pipeline')
  revalidatePath('/companies')
}

function failure(error: unknown, fallback: string): ActionResult {
  if (error instanceof ZodError) {
    return { success: false, error: error.issues[0]?.message ?? 'Données invalides' }
  }
  console.error(fallback, error)
  return { success: false, error: fallback }
}

async function currentUserId() {
  const supabase = await createClient()
  const user = await getAuthUser()
  return { supabase, userId: user?.id ?? null }
}

type OrderedTable = 'pipeline_stages' | 'lead_sources'

/**
 * Échange la position d'un élément avec son voisin (au-dessus ou en dessous)
 */
async function move(table: OrderedTable, id: string, direction: 'up' | 'down'): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId()
  if (!userId) return { success: false, error: 'Vous devez être connecté' }

  const { data: rows, error } = await supabase
    .from(table)
    .select('id, order')
    .eq('user_id', userId)
    .order('order', { ascending: true })

  if (error || !rows) return failure(error, 'Impossible de changer l\'ordre')

  const index = rows.findIndex((row) => row.id === id)
  const neighbor = rows[direction === 'up' ? index - 1 : index + 1]
  const current = rows[index]
  if (!current || !neighbor) return { success: true }

  // Positions réécrites de 0 à n : répare au passage d'éventuels ex aequo
  const reordered = [...rows]
  reordered[index] = neighbor
  reordered[direction === 'up' ? index - 1 : index + 1] = current

  for (const [position, row] of reordered.entries()) {
    if (row.order === position) continue
    const { error: updateError } = await supabase.from(table).update({ order: position }).eq('id', row.id)
    if (updateError) return failure(updateError, 'Impossible de changer l\'ordre')
  }

  revalidate()
  return { success: true }
}

async function nextOrder(table: OrderedTable, userId: string): Promise<number> {
  const supabase = await createClient()
  const { data } = await supabase
    .from(table)
    .select('order')
    .eq('user_id', userId)
    .order('order', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.order ?? -1) + 1
}

// ---------------------------------------------------------------------
// Étapes du pipeline
// ---------------------------------------------------------------------

export async function createStage(input: StageInput): Promise<ActionResult> {
  try {
    const validated = stageSchema.parse(input)
    const { supabase, userId } = await currentUserId()
    if (!userId) return { success: false, error: 'Vous devez être connecté' }

    const { error } = await supabase.from('pipeline_stages').insert({
      user_id: userId,
      name: validated.name,
      color: validated.color,
      kind: validated.kind,
      // Pas de rôle choisi : la base le devine d'après le nom s'il est libre (set_default_stage_role)
      ...(validated.role ? { role: validated.role } : {}),
      order: await nextOrder('pipeline_stages', userId),
    })

    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { success: false, error: uniqueViolationMessage(error) }
      return failure(error, 'Impossible d\'ajouter l\'étape')
    }

    revalidate()
    return { success: true }
  } catch (error) {
    return failure(error, 'Impossible d\'ajouter l\'étape')
  }
}

export async function updateStage(stageId: string, input: StageInput): Promise<ActionResult> {
  try {
    const validated = stageSchema.parse(input)
    const { supabase, userId } = await currentUserId()
    if (!userId) return { success: false, error: 'Vous devez être connecté' }

    const { data: stage } = await supabase
      .from('pipeline_stages')
      .select('is_default')
      .eq('id', stageId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!stage) return { success: false, error: 'Étape introuvable' }

    // Les nouvelles entreprises arrivent dans l'étape par défaut : elle doit rester « en cours »
    if (stage.is_default && validated.kind !== 'open') {
      return {
        success: false,
        error: 'L\'étape par défaut doit rester « En cours ». Choisissez d\'abord une autre étape par défaut.',
      }
    }

    const { error } = await supabase
      .from('pipeline_stages')
      .update({
        name: validated.name,
        color: validated.color,
        kind: validated.kind,
        ...(validated.role !== undefined ? { role: validated.role } : {}),
      })
      .eq('id', stageId)
      .eq('user_id', userId)

    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { success: false, error: uniqueViolationMessage(error) }
      return failure(error, 'Impossible de modifier l\'étape')
    }

    revalidate()
    return { success: true }
  } catch (error) {
    return failure(error, 'Impossible de modifier l\'étape')
  }
}

/**
 * Supprime une étape. Ses entreprises vont dans l'étape choisie (lot 1.8c) ; sans choix, elles passent
 * « Sans étape » (la base met stage_id à NULL). Elles ne sont jamais supprimées, et ce déplacement ne
 * fait pas entrer une découverte dans le suivi commercial.
 */
export async function deleteStage(stageId: string, moveToStageId: string | null = null): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId()
  if (!userId) return { success: false, error: 'Vous devez être connecté' }
  if (moveToStageId === stageId) return { success: false, error: 'Choisissez une autre étape' }

  const { data: stage } = await supabase
    .from('pipeline_stages')
    .select('is_default')
    .eq('id', stageId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!stage) return { success: false, error: 'Étape introuvable' }
  if (stage.is_default) {
    return { success: false, error: 'Choisissez d\'abord une autre étape par défaut' }
  }

  if (moveToStageId) {
    const { data: target } = await supabase
      .from('pipeline_stages')
      .select('id')
      .eq('id', moveToStageId)
      .eq('user_id', userId)
      .maybeSingle()
    if (!target) return { success: false, error: 'Étape de destination introuvable' }

    const { data: moving, error: readError } = await supabase
      .from('companies')
      .select('id, engaged_at')
      .eq('user_id', userId)
      .eq('stage_id', stageId)
    if (readError) return failure(readError, 'Impossible de déplacer les entreprises')

    if (moving && moving.length > 0) {
      const { error: moveError } = await supabase
        .from('companies')
        .update({ stage_id: moveToStageId })
        .eq('user_id', userId)
        .eq('stage_id', stageId)
      if (moveError) return failure(moveError, 'Impossible de déplacer les entreprises')

      // Un changement d'étape fait entrer une découverte dans le suivi (engage_on_stage) : ici ce n'est
      // pas un choix de l'utilisateur, les découvertes déplacées restent des découvertes
      const discovered = moving.filter((company) => !company.engaged_at).map((company) => company.id)
      if (discovered.length > 0) {
        const { error: keepError } = await supabase
          .from('companies')
          .update({ engaged_at: null })
          .eq('user_id', userId)
          .in('id', discovered)
        if (keepError) return failure(keepError, 'Impossible de déplacer les entreprises')
      }
    }
  }

  const { error } = await supabase.from('pipeline_stages').delete().eq('id', stageId).eq('user_id', userId)
  if (error) return failure(error, 'Impossible de supprimer l\'étape')

  revalidate()
  return { success: true }
}

export async function moveStage(stageId: string, direction: 'up' | 'down'): Promise<ActionResult> {
  return move('pipeline_stages', stageId, direction)
}

/**
 * Étape où arrivent les nouvelles entreprises (ajoutées à la main ou par Sophie).
 * La base n'accepte qu'une étape par défaut : on retire l'ancienne avant de poser la nouvelle.
 */
export async function setDefaultStage(stageId: string): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId()
  if (!userId) return { success: false, error: 'Vous devez être connecté' }

  const { data: stage } = await supabase
    .from('pipeline_stages')
    .select('kind, is_default')
    .eq('id', stageId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!stage) return { success: false, error: 'Étape introuvable' }
  if (stage.is_default) return { success: true }
  if (stage.kind !== 'open') {
    return { success: false, error: 'Seule une étape « En cours » peut accueillir les nouvelles entreprises' }
  }

  const { data: previous } = await supabase
    .from('pipeline_stages')
    .select('id')
    .eq('user_id', userId)
    .eq('is_default', true)
    .maybeSingle()

  if (previous) {
    const { error } = await supabase.from('pipeline_stages').update({ is_default: false }).eq('id', previous.id)
    if (error) return failure(error, 'Impossible de changer l\'étape par défaut')
  }

  const { error } = await supabase.from('pipeline_stages').update({ is_default: true }).eq('id', stageId)
  if (error) {
    // On remet l'ancienne pour ne pas laisser l'utilisateur sans étape par défaut
    if (previous) await supabase.from('pipeline_stages').update({ is_default: true }).eq('id', previous.id)
    return failure(error, 'Impossible de changer l\'étape par défaut')
  }

  revalidate()
  return { success: true }
}

/**
 * Assistant « Simplifier mon pipeline » (lot 1.11) : applique les propositions cochées par l'utilisateur
 * après l'aperçu, en une seule transaction (fonction SQL simplify_pipeline, qui revérifie chaque condition).
 */
const SIMPLIFY_STEPS: readonly SimplifyStepId[] = ['arrival', 'followed_up', 'negotiation', 'rename']

export async function simplifyPipeline(steps: SimplifyStepId[]): Promise<ActionResult & { applied?: string[] }> {
  const chosen = steps.filter((step) => SIMPLIFY_STEPS.includes(step))
  if (chosen.length === 0) return { success: false, error: 'Cochez au moins une proposition' }
  const { supabase, userId } = await currentUserId()
  if (!userId) return { success: false, error: 'Vous devez être connecté' }

  const { data, error } = await supabase.rpc('simplify_pipeline', { p_steps: chosen })
  if (error) {
    captureServerError(error, userId, { action: 'simplify_pipeline' })
    return { success: false, error: 'La simplification n’a pas pu se faire : rien n’a été modifié.' }
  }
  const applied = ((data as { applied?: string[] } | null)?.applied ?? []) as string[]
  captureServerEvent(userId, 'pipeline_simplified', { chosen, applied })
  revalidate()
  revalidatePath('/', 'layout')
  return { success: true, applied }
}

// ---------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------

export async function createSource(input: SourceInput): Promise<ActionResult> {
  try {
    const validated = sourceSchema.parse(input)
    const { supabase, userId } = await currentUserId()
    if (!userId) return { success: false, error: 'Vous devez être connecté' }

    const { error } = await supabase.from('lead_sources').insert({
      user_id: userId,
      name: validated.name,
      order: await nextOrder('lead_sources', userId),
    })

    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { success: false, error: 'Une source porte déjà ce nom' }
      return failure(error, 'Impossible d\'ajouter la source')
    }

    revalidate()
    return { success: true }
  } catch (error) {
    return failure(error, 'Impossible d\'ajouter la source')
  }
}

async function isAutomaticSource(sourceId: string, userId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('lead_sources')
    .select('name')
    .eq('id', sourceId)
    .eq('user_id', userId)
    .maybeSingle()
  return { exists: !!data, automatic: data?.name === AUTOMATIC_SOURCE_NAME }
}

export async function updateSource(sourceId: string, input: SourceInput): Promise<ActionResult> {
  try {
    const validated = sourceSchema.parse(input)
    const { supabase, userId } = await currentUserId()
    if (!userId) return { success: false, error: 'Vous devez être connecté' }

    const source = await isAutomaticSource(sourceId, userId)
    if (!source.exists) return { success: false, error: 'Source introuvable' }
    if (source.automatic) {
      return { success: false, error: 'Sophie utilise cette source pour ce qu\'elle trouve : elle ne peut pas être renommée' }
    }

    const { error } = await supabase
      .from('lead_sources')
      .update({ name: validated.name })
      .eq('id', sourceId)
      .eq('user_id', userId)

    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { success: false, error: 'Une source porte déjà ce nom' }
      return failure(error, 'Impossible de modifier la source')
    }

    revalidate()
    return { success: true }
  } catch (error) {
    return failure(error, 'Impossible de modifier la source')
  }
}

/**
 * Supprime une source. Les entreprises gardent leur fiche, sans source.
 */
export async function deleteSource(sourceId: string): Promise<ActionResult> {
  const { supabase, userId } = await currentUserId()
  if (!userId) return { success: false, error: 'Vous devez être connecté' }

  const source = await isAutomaticSource(sourceId, userId)
  if (!source.exists) return { success: false, error: 'Source introuvable' }
  if (source.automatic) {
    return { success: false, error: 'Sophie utilise cette source pour ce qu\'elle trouve : elle ne peut pas être supprimée' }
  }

  const { error } = await supabase.from('lead_sources').delete().eq('id', sourceId).eq('user_id', userId)
  if (error) return failure(error, 'Impossible de supprimer la source')

  revalidate()
  return { success: true }
}

export async function moveSource(sourceId: string, direction: 'up' | 'down'): Promise<ActionResult> {
  return move('lead_sources', sourceId, direction)
}
