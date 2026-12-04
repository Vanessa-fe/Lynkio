-- Horloge du compte : « aujourd'hui » et l'instant d'un jour à une heure donnée, dans le fuseau du compte
-- (2026-12-04, étape 9A du plan MCP)
--
-- Le serveur MCP (et demain Sophie) reçoit des jours (« 2026-12-10 ») : une relance se programme à 9 h ce
-- jour-là, un échange passé se note à 12 h. Ces heures sont celles du compte (user_profiles.timezone, défaut
-- Europe/Paris), comme dans la vue reminders_open : la règle du fuseau reste dans la base, le code ne recalcule
-- jamais « aujourd'hui » ni le décalage horaire (avant : parisTime, Paris écrit en dur).
--
-- account_clock(p_day, p_time) → fuseau, aujourd'hui (jour du compte), et l'instant de p_day à p_time dans ce
-- fuseau (NULL sans p_day). Lit le profil de la personne connectée (auth.uid()), RLS comprise.
--
-- Migration : additive (une fonction nouvelle ; aucune ligne, contrainte, vue ni fonction existante modifiée).
-- Tests : supabase/tests/account_clock.sql

CREATE OR REPLACE FUNCTION public.account_clock(p_day date DEFAULT NULL, p_time time DEFAULT '09:00')
RETURNS TABLE (timezone text, today date, at timestamptz)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT tz.name,
         (now() AT TIME ZONE tz.name)::date,
         CASE WHEN p_day IS NULL THEN NULL ELSE (p_day + COALESCE(p_time, time '09:00')) AT TIME ZONE tz.name END
    FROM (
      SELECT COALESCE(
               (SELECT p.timezone FROM public.user_profiles p WHERE p.id = (SELECT auth.uid())),
               'Europe/Paris'
             ) AS name
    ) tz;
$$;

COMMENT ON FUNCTION public.account_clock(date, time) IS
  'Fuseau du compte connecté, son « aujourd''hui », et l''instant de p_day à p_time dans ce fuseau (NULL sans p_day).';

REVOKE EXECUTE ON FUNCTION public.account_clock(date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_clock(date, time) TO authenticated;
