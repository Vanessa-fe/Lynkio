-- =====================================================================
-- Tests : horloge du compte (migration 00107 : account_clock)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/account_clock.sql
-- Réussite : la dernière ligne affiche « Horloge du compte : tous les tests passent ».

BEGIN;

-- Deux comptes : P à Paris (fuseau par défaut), M à Montréal
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'horloge-p@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'horloge-m@example.invalid', '{}'::jsonb, now(), now());
INSERT INTO public.user_profiles (id) VALUES ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2')
ON CONFLICT (id) DO NOTHING;
UPDATE public.user_profiles SET timezone = 'America/Montreal' WHERE id = '00000000-0000-4000-8000-0000000000c2';

SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- W2a. Paris : fuseau, aujourd'hui, 9 h en hiver et en été, 12 h, jour absent
-- ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);

DO $$
DECLARE
  v record;
BEGIN
  SELECT * INTO v FROM public.account_clock();
  IF v.timezone <> 'Europe/Paris' OR v.today <> (now() AT TIME ZONE 'Europe/Paris')::date OR v.at IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC W2a : horloge de Paris sans jour (%)', v;
  END IF;
  -- Hiver : 9 h à Paris = 8 h UTC
  IF (SELECT at FROM public.account_clock('2026-12-10')) <> timestamptz '2026-12-10 08:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2a : 9 h à Paris en hiver (%)', (SELECT at FROM public.account_clock('2026-12-10'));
  END IF;
  -- Été : 9 h à Paris = 7 h UTC
  IF (SELECT at FROM public.account_clock('2027-07-10')) <> timestamptz '2027-07-10 07:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2a : 9 h à Paris en été';
  END IF;
  -- Jour du changement d'heure (28/03/2027) : 9 h est déjà en heure d'été
  IF (SELECT at FROM public.account_clock('2027-03-28')) <> timestamptz '2027-03-28 07:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2a : 9 h le jour du passage à l''heure d''été';
  END IF;
  -- Échange passé : midi
  IF (SELECT at FROM public.account_clock('2026-12-01', '12:00')) <> timestamptz '2026-12-01 11:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2a : midi à Paris';
  END IF;
  -- Heure absente : 9 h
  IF (SELECT at FROM public.account_clock('2026-12-10', NULL)) <> timestamptz '2026-12-10 08:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2a : heure absente';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- W2b. Montréal : son aujourd'hui et ses heures, au même instant que Paris
-- ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);

DO $$
DECLARE
  v record;
BEGIN
  SELECT * INTO v FROM public.account_clock();
  IF v.timezone <> 'America/Montreal' OR v.today <> (now() AT TIME ZONE 'America/Montreal')::date THEN
    RAISE EXCEPTION 'ÉCHEC W2b : horloge de Montréal (%)', v;
  END IF;
  -- 9 h à Montréal en hiver = 14 h UTC (et non 8 h comme à Paris)
  IF (SELECT at FROM public.account_clock('2026-12-10')) <> timestamptz '2026-12-10 14:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2b : 9 h à Montréal en hiver';
  END IF;
  IF (SELECT at FROM public.account_clock('2027-07-10')) <> timestamptz '2027-07-10 13:00:00+00' THEN
    RAISE EXCEPTION 'ÉCHEC W2b : 9 h à Montréal en été';
  END IF;
  -- Autour de minuit : 3 h 30 UTC le 5/12 (4 h 30 à Paris, déjà le 5) est 22 h 30 le 4/12 à Montréal. Même
  -- calcul que « aujourd'hui » ci-dessus et que la vue des relances
  IF ((timestamptz '2026-12-05 03:30:00+00') AT TIME ZONE v.timezone)::date <> date '2026-12-04' THEN
    RAISE EXCEPTION 'ÉCHEC W2b : jour de Montréal autour de minuit';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- W2c. Sans compte connecté : Europe/Paris (même défaut que reminders_open) ; anon n'a pas le droit
-- ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', true);

DO $$
BEGIN
  IF (SELECT timezone FROM public.account_clock()) <> 'Europe/Paris' THEN
    RAISE EXCEPTION 'ÉCHEC W2c : défaut sans profil';
  END IF;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.account_clock(date, time)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ÉCHEC W2c : anon peut appeler account_clock';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.account_clock(date, time)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ÉCHEC W2c : authenticated ne peut pas appeler account_clock';
  END IF;
END;
$$;

SELECT 'Horloge du compte : tous les tests passent' AS resultat;

ROLLBACK;
