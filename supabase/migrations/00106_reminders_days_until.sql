-- Relances ouvertes : nombre de jours avant l'échéance (2026-12-03, PR A de « aujourd'hui », avant l'étape 7)
--
-- reminders_open (00105) gagne days_until : jours entre aujourd'hui et le jour de l'échéance, dans le fuseau du
-- compte. 0 : aujourd'hui ; -1 : hier ; 1 : demain ; 7 : dans une semaine. Les écrans et Sophie en tirent
-- « hier », « demain », « dans les 7 prochains jours » sans recalculer « aujourd'hui » de leur côté.
-- Règle unique : « en retard » = prévue un jour précédent (days_until < 0), « du jour » = days_until = 0.
-- Les colonnes existantes sont inchangées (même définition) ; days_until est ajoutée à la fin.
--
-- Lecture côté TypeScript : supabase/functions/_shared/open-reminders.ts (vérifie et convertit les lignes,
-- libellés partagés par l'app et Sophie).
--
-- Migration : additive (une colonne ajoutée à la vue ; colonnes existantes, droits et options inchangés ; aucun
-- code ne lit encore la vue, search_prospects n'en lit que due_on).
-- Tests : supabase/tests/shared_reads.sql

CREATE OR REPLACE VIEW public.reminders_open
WITH (security_invoker = true)
AS
SELECT r.id,
       r.user_id,
       r.company_id,
       c.name AS company_name,
       c.kind AS company_kind,
       r.title,
       r.priority,
       r.due_at,
       r.created_via,
       r.created_at,
       tz.name AS timezone,
       (r.due_at AT TIME ZONE tz.name)::date AS due_on,
       (r.due_at AT TIME ZONE tz.name)::date <= (now() AT TIME ZONE tz.name)::date AS is_due,
       (r.due_at AT TIME ZONE tz.name)::date < (now() AT TIME ZONE tz.name)::date AS is_overdue,
       (r.due_at AT TIME ZONE tz.name)::date - (now() AT TIME ZONE tz.name)::date AS days_until
  FROM public.reminders r
  LEFT JOIN public.companies c ON c.id = r.company_id
  LEFT JOIN public.user_profiles p ON p.id = r.user_id
 CROSS JOIN LATERAL (SELECT COALESCE(p.timezone, 'Europe/Paris') AS name) tz
 WHERE r.completed_at IS NULL;

COMMENT ON VIEW public.reminders_open IS
  'Relances non terminées : jour d''échéance dans le fuseau du compte (due_on), jours restants (days_until : 0 aujourd''hui, -1 hier), du jour ou en retard (is_due), en retard (is_overdue). Droits de l''appelant (RLS).';

-- Inchangés (CREATE OR REPLACE les garde) ; rappelés pour ne pas dépendre de l'ordre des migrations
REVOKE ALL ON public.reminders_open FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reminders_open TO authenticated, service_role;
