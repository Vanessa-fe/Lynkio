-- Lectures partagées : fuseau du compte, relances ouvertes, recherche de prospects (2026-12-03, étape 6 du plan MCP)
--
-- Deux lectures vivent dans la base, en SECURITY INVOKER : elles s'exécutent avec les droits de la personne qui
-- appelle, donc la RLS s'applique comme partout. L'app, Sophie et le serveur MCP (étape 8) s'en servent au lieu
-- d'écrire chacun leur règle.
--
-- 1. user_profiles.timezone : fuseau du compte (défaut Europe/Paris), pour les utilisatrices hors d'Europe
--    (Québec, Réunion…). Seuls les noms de fuseau reconnus sont acceptés (is_valid_timezone).
-- 2. Vue reminders_open : relances non terminées, avec leur fiche, le jour de l'échéance dans le fuseau du compte
--    (due_on), « du jour ou en retard » (is_due) et « en retard » (is_overdue). Une seule règle pour
--    « aujourd'hui » : avant, quatre calculs différents (heure du serveur, minuit UTC, +01:00 écrit en dur…).
-- 3. search_prospects(texte, natures d'étape, limite) : fiches retrouvées par leur nom, leur site, leur SIREN ou
--    numéro BCE, ou le nom ou l'e-mail d'une de leurs personnes. Les textes sont comparés avec company_name_key,
--    la règle des doublons (accents, ponctuation et formes juridiques ignorés). Texte vide : la liste des fiches.
--
-- Migration : additive (une colonne nouvelle avec son contrôle, une vue et deux fonctions nouvelles ; aucune
-- ligne, contrainte ni fonction existante modifiée).
-- Tests : supabase/tests/shared_reads.sql

-- ---------------------------------------------------------------------------------------------------------
-- 1. Fuseau du compte
-- ---------------------------------------------------------------------------------------------------------
-- Nom de fuseau IANA reconnu par la base (« Europe/Paris », « America/Montreal », « Indian/Reunion », « UTC ») ;
-- les écritures POSIX (« EST5EDT », « UTC+3 ») sont refusées : leur signe est l'inverse de l'usage courant.
CREATE OR REPLACE FUNCTION public.is_valid_timezone(p_timezone text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_timezone IS NULL OR p_timezone !~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$' THEN
    RETURN false;
  END IF;
  PERFORM timestamptz '2000-01-01 00:00:00+00' AT TIME ZONE p_timezone;
  RETURN true;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN false;
END;
$$;

COMMENT ON FUNCTION public.is_valid_timezone(text) IS 'Vrai pour un nom de fuseau IANA reconnu (Europe/Paris, America/Montreal…).';

ALTER TABLE public.user_profiles
  ADD COLUMN timezone text NOT NULL DEFAULT 'Europe/Paris'
  CONSTRAINT user_profiles_timezone_check CHECK (public.is_valid_timezone(timezone));

COMMENT ON COLUMN public.user_profiles.timezone IS
  'Fuseau du compte : « aujourd''hui » pour les relances (vue reminders_open). Défaut Europe/Paris.';

-- ---------------------------------------------------------------------------------------------------------
-- 2. Relances ouvertes
-- ---------------------------------------------------------------------------------------------------------
CREATE VIEW public.reminders_open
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
       (r.due_at AT TIME ZONE tz.name)::date < (now() AT TIME ZONE tz.name)::date AS is_overdue
  FROM public.reminders r
  LEFT JOIN public.companies c ON c.id = r.company_id
  LEFT JOIN public.user_profiles p ON p.id = r.user_id
 CROSS JOIN LATERAL (SELECT COALESCE(p.timezone, 'Europe/Paris') AS name) tz
 WHERE r.completed_at IS NULL;

COMMENT ON VIEW public.reminders_open IS
  'Relances non terminées : jour d''échéance dans le fuseau du compte (due_on), du jour ou en retard (is_due), en retard (is_overdue). Droits de l''appelant (RLS).';

REVOKE ALL ON public.reminders_open FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reminders_open TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Recherche de prospects
-- ---------------------------------------------------------------------------------------------------------
-- Classement : nom identique (ou SIREN / numéro BCE identique), nom qui commence par le texte, nom qui le contient,
-- site qui le contient, personne (nom ou e-mail) qui le contient. À rang égal : fiche en démarche d'abord, puis la
-- plus récemment active. Moins de 2 caractères utiles (« % », « _ », « SAS » seul) : rien. Limite entre 1 et 50.
CREATE OR REPLACE FUNCTION public.search_prospects(
  p_query text DEFAULT NULL,
  p_stage_kinds text[] DEFAULT NULL,
  p_limit integer DEFAULT 10
)
RETURNS TABLE (
  company_id uuid,
  name text,
  kind text,
  city text,
  website text,
  stage_name text,
  stage_kind text,
  engaged_at timestamptz,
  last_interaction_at timestamptz,
  next_reminder_on date,
  matched_on text,
  matched_contact text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  -- Chaque clé n'est calculée qu'une fois (MATERIALIZED) : company_name_key coûte cher, et sans cela la base
  -- recopie son calcul à chaque endroit où la clé sert
  WITH q AS (
    SELECT btrim(COALESCE(p_query, '')) = '' AS list_all,
           CASE WHEN length(public.company_name_key(p_query)) >= 2 THEN public.company_name_key(p_query) END AS key,
           NULLIF(regexp_replace(COALESCE(p_query, ''), '[^0-9]', '', 'g'), '') AS digits
  ),
  companies_k AS MATERIALIZED (
    SELECT c.id, c.name, c.kind, c.city, c.website, c.stage_id, c.engaged_at, c.last_interaction_at,
           q.digits IS NOT NULL AND length(q.digits) >= 9 AND c.registration_id = q.digits AS registration_hit,
           CASE WHEN q.key IS NOT NULL THEN public.company_name_key(c.name) END AS name_key,
           CASE WHEN q.key IS NOT NULL AND c.website_domain IS NOT NULL THEN public.company_name_key(c.website_domain) END AS site_key
      FROM public.companies c
     CROSS JOIN q
     WHERE c.user_id = (SELECT auth.uid())
  ),
  contacts_k AS MATERIALIZED (
    SELECT DISTINCT ON (ct.company_id)
           ct.company_id,
           COALESCE(NULLIF(concat_ws(' ', ct.first_name, ct.last_name), ''), ct.email) AS contact
      FROM public.company_contacts ct
     CROSS JOIN q
     WHERE ct.user_id = (SELECT auth.uid())
       AND q.key IS NOT NULL
       AND (public.company_name_key(concat_ws(' ', ct.first_name, ct.last_name)) LIKE '%' || q.key || '%'
            OR (ct.email IS NOT NULL AND public.company_name_key(ct.email) LIKE '%' || q.key || '%'))
     ORDER BY ct.company_id, ct.is_decision_maker DESC, ct.created_at
  ),
  ranked AS (
    SELECT k.*, ctk.contact AS matched_contact,
           CASE
             WHEN q.list_all THEN 9
             WHEN k.registration_hit THEN 1
             WHEN q.key IS NULL THEN NULL
             WHEN k.name_key = q.key THEN 1
             WHEN k.name_key LIKE q.key || '%' THEN 2
             WHEN k.name_key LIKE '%' || q.key || '%' THEN 3
             WHEN k.site_key LIKE '%' || q.key || '%' THEN 4
             WHEN ctk.contact IS NOT NULL THEN 5
           END AS rank
      FROM companies_k k
     CROSS JOIN q
      LEFT JOIN contacts_k ctk ON ctk.company_id = k.id
  )
  SELECT r.id, r.name, r.kind, r.city, r.website, s.name, s.kind, r.engaged_at, r.last_interaction_at,
         (SELECT min(o.due_on) FROM public.reminders_open o WHERE o.company_id = r.id),
         CASE
           WHEN r.rank = 9 THEN NULL
           WHEN r.registration_hit THEN 'registration'
           WHEN r.rank <= 3 THEN 'name'
           WHEN r.rank = 4 THEN 'website'
           ELSE 'contact'
         END,
         CASE WHEN r.rank = 5 THEN r.matched_contact END
    FROM ranked r
    LEFT JOIN public.pipeline_stages s ON s.id = r.stage_id
   WHERE r.rank IS NOT NULL
     AND (p_stage_kinds IS NULL OR cardinality(p_stage_kinds) = 0 OR s.kind = ANY (p_stage_kinds))
   ORDER BY r.rank, (r.engaged_at IS NULL), r.last_interaction_at DESC NULLS LAST, r.name
   LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
$$;

COMMENT ON FUNCTION public.search_prospects(text, text[], integer) IS
  'Fiches de la personne connectée retrouvées par nom, site, SIREN/BCE ou personne (règle company_name_key). Texte vide : la liste.';

REVOKE EXECUTE ON FUNCTION public.search_prospects(text, text[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_prospects(text, text[], integer) TO authenticated;
