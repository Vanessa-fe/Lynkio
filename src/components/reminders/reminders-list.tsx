'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { completeReminder, uncompleteReminder, deleteReminder } from '@/lib/actions/reminders'
import { useToast } from '@/lib/hooks/use-toast'
import type { ReminderWithRelations } from '@/types'
import {
  reminderPriorities,
  reminderPriorityLabels,
  reminderPriorityBadgeVariants,
  type ReminderPriority,
} from '@/lib/validations/reminder'
import { reminderTone, type OpenReminder } from '../../../supabase/functions/_shared/open-reminders'
import { ArrowRight, Clock, Building2, Trash2, AlertCircle } from 'lucide-react'
import { ReminderFormDialog } from './reminder-form-dialog'
import { formatDate } from '@/lib/utils/dates'
import { confirmAction } from '@/components/ui/confirm-dialog'
import { VIA_ASSISTANT } from '@/lib/constants/companies'

type ReminderGroup = 'today' | 'overdue' | 'upcoming' | 'completed'

// Une relance telle que la liste l'affiche : à faire (classée par la base, vue reminders_open) ou terminée
type ReminderCard = {
  id: string
  title: string
  priority: ReminderPriority
  dueAt: string
  companyId: string | null
  companyName: string | null
  createdVia: string
  completedAt: string | null
  group: ReminderGroup
  // Prévue un jour précédent (jamais pour une relance terminée)
  overdue: boolean
}

function openCard(reminder: OpenReminder): ReminderCard {
  const tone = reminderTone(reminder.daysUntil)
  return {
    id: reminder.id,
    title: reminder.title,
    priority: reminder.priority,
    dueAt: reminder.dueAt,
    companyId: reminder.companyId,
    companyName: reminder.companyName,
    createdVia: reminder.createdVia,
    completedAt: null,
    group: tone === 'overdue' ? 'overdue' : tone === 'today' ? 'today' : 'upcoming',
    overdue: reminder.isOverdue,
  }
}

function completedCard(reminder: ReminderWithRelations): ReminderCard {
  return {
    id: reminder.id,
    title: reminder.title,
    priority: reminder.priority ?? 'medium',
    dueAt: reminder.due_at,
    companyId: reminder.company?.id ?? null,
    companyName: reminder.company?.name ?? null,
    createdVia: reminder.created_via,
    completedAt: reminder.completed_at,
    group: 'completed',
    overdue: false,
  }
}

interface RemindersListProps {
  // À faire : lues dans la vue reminders_open (getOpenReminders)
  open: OpenReminder[]
  // Historique
  completed: ReminderWithRelations[]
  totalCount: number
  companyId?: string
  // Entreprises proposées à la création d'une relance (page Relances)
  companies?: { id: string; name: string }[]
  // Bouton « Nouvelle relance » déjà affiché ailleurs sur la page (en-tête de la page Relances)
  hideCreate?: boolean
}

export function RemindersList({
  open,
  completed,
  totalCount,
  companyId,
  companies,
  hideCreate = false,
}: RemindersListProps) {
  const router = useRouter()
  const { toast } = useToast()
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('pending')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const handleToggleComplete = async (reminderId: string, isCompleted: boolean) => {
    const result = isCompleted
      ? await uncompleteReminder(reminderId)
      : await completeReminder(reminderId)

    if (!result.success) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        description: result.error || 'Une erreur est survenue',
      })
    } else {
      router.refresh()
    }
  }

  const handleDelete = async (reminderId: string, title: string) => {
    const confirmed = await confirmAction({ title: `Supprimer la relance « ${title} » ?`, confirmLabel: 'Supprimer', destructive: true })
    if (!confirmed) return

    setDeletingId(reminderId)

    const result = await deleteReminder(reminderId)

    if (!result.success) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        description: result.error || 'Une erreur est survenue',
      })
    } else {
      toast({
        title: 'Succès',
        description: 'Relance supprimée avec succès',
      })
      router.refresh()
    }

    setDeletingId(null)
  }

  // Filtrer les relances
  const cards = [
    ...(statusFilter === 'completed' ? [] : open.map(openCard)),
    ...(statusFilter === 'pending' ? [] : completed.map(completedCard)),
  ]
  const filteredReminders = cards.filter((card) => priorityFilter === 'all' || card.priority === priorityFilter)

  // Grouper par jour, compté par la base dans le fuseau du compte : aujourd'hui d'abord, puis en retard, à venir,
  // et les relances terminées gardées en dernier
  const groupedReminders = filteredReminders.reduce(
    (groups, card) => {
      ;(groups[card.group] ??= []).push(card)
      return groups
    },
    {} as Partial<Record<ReminderGroup, ReminderCard[]>>
  )
  // Terminées : les plus récentes d'abord
  groupedReminders.completed?.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))

  const urgencyLabels = {
    today: 'Aujourd’hui',
    overdue: 'En retard',
    upcoming: 'À venir',
    completed: 'Terminées',
  }

  const urgencyOrder: ReminderGroup[] = ['today', 'overdue', 'upcoming', 'completed']

  return (
    <div className="space-y-6">
      {/* En-tête avec filtres */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div>
          <p className="text-sm text-muted-foreground">
            {filteredReminders.length} relance{filteredReminders.length !== 1 ? 's' : ''} trouvée
            {filteredReminders.length !== 1 ? 's' : ''} sur {totalCount}
          </p>
        </div>

        <div className="flex gap-2 w-full sm:w-auto flex-wrap">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[150px]" aria-label="Filtrer par état">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">En cours</SelectItem>
              <SelectItem value="completed">Terminées</SelectItem>
              <SelectItem value="all">Toutes</SelectItem>
            </SelectContent>
          </Select>

          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger className="w-full sm:w-[150px]" aria-label="Filtrer par priorité">
              <SelectValue placeholder="Priorité" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes</SelectItem>
              {reminderPriorities.map((priority) => (
                <SelectItem key={priority} value={priority}>
                  {reminderPriorityLabels[priority]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {!hideCreate && (
            <ReminderFormDialog
              companyId={companyId}
              companies={companies}
            />
          )}
        </div>
      </div>

      {/* Liste des relances groupées par urgence */}
      {filteredReminders.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-muted-foreground">Aucune relance trouvée</p>
        </Card>
      ) : (
        <div className="space-y-8">
          {urgencyOrder.map((urgency) => {
            const urgencyReminders = groupedReminders[urgency]
            if (!urgencyReminders || urgencyReminders.length === 0) return null

            return (
              <div key={urgency}>
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                  {urgency === 'overdue' && <AlertCircle className="w-5 h-5 text-red-500" />}
                  {urgencyLabels[urgency]}
                  <Badge variant="outline">{urgencyReminders.length}</Badge>
                </h3>

                <div className="grid grid-cols-1 gap-3">
                  {urgencyReminders.map((reminder) => {
                    const dueDate = new Date(reminder.dueAt)
                    const isOverdue = reminder.overdue
                    const isCompleted = !!reminder.completedAt

                    return (
                      <Card
                        key={reminder.id}
                        className={`p-4 ${isCompleted ? 'opacity-60' : ''}`}
                      >
                        <div className="flex items-start gap-4">
                          {/* Checkbox */}
                          <div className="pt-1">
                            <Checkbox
                              checked={isCompleted}
                              onCheckedChange={() => handleToggleComplete(reminder.id, isCompleted)}
                            />
                          </div>

                          {/* Détails */}
                          <div className="flex-1">
                            <div className="flex items-start justify-between gap-4 mb-2">
                              <div>
                                <h4
                                  className={`font-semibold ${
                                    isCompleted ? 'line-through text-muted-foreground' : ''
                                  }`}
                                >
                                  {reminder.title}
                                </h4>
                                {reminder.createdVia === 'mcp' && (
                                  <p className="text-xs text-muted-foreground">Programmée {VIA_ASSISTANT}</p>
                                )}
                              </div>
                              <Badge variant={reminderPriorityBadgeVariants[reminder.priority]}>
                                {reminderPriorityLabels[reminder.priority]}
                              </Badge>
                            </div>

                            <div className="space-y-1 text-sm text-muted-foreground">
                              <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                <span className={isOverdue ? 'text-red-500 font-medium' : ''}>
                                  {formatDate(dueDate, 'dd MMMM yyyy à HH:mm')}
                                  {isOverdue && !isCompleted && ' - En retard'}
                                </span>
                              </div>

                              {reminder.companyId && !companyId && (
                                <div className="flex items-center gap-2">
                                  <Building2 className="w-4 h-4" />
                                  <Link
                                    href={`/companies/${reminder.companyId}`}
                                    className="hover:underline"
                                  >
                                    {reminder.companyName}
                                  </Link>
                                </div>
                              )}

                              {isCompleted && reminder.completedAt && (
                                <div className="flex items-center gap-2 text-green-600">
                                  <span>
                                    Terminé le{' '}
                                    {formatDate(new Date(reminder.completedAt), 'dd MMMM yyyy')}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Actions */}
                            <div className="flex gap-2 mt-3">
                              {/* Depuis la page Relances : aller préparer le message sur la fiche */}
                              {reminder.companyId && !companyId && !isCompleted && (
                                <Button variant="outline" size="sm" asChild className="group">
                                  <Link href={`/companies/${reminder.companyId}`}>
                                    Préparer
                                    <ArrowRight className="w-4 h-4 ml-2 transition-transform group-hover:translate-x-0.5" />
                                  </Link>
                                </Button>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleDelete(reminder.id, reminder.title)}
                                disabled={deletingId === reminder.id}
                                aria-label={`Supprimer la relance ${reminder.title}`}
                              >
                                <Trash2 className="w-4 h-4 text-destructive" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      </Card>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
