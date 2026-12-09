-- =====================================================================
-- Tests : codes d'essai à usage unique (migrations 00113, 00114 et 00115, plan docs/plan-codes-essai.md)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK). Lancé par npm run test:integration (base
-- locale) ; à la main :
--   docker exec -i <conteneur supabase_db_…> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/trial_codes.sql
-- Réussite : la dernière ligne affiche « Codes d'essai : tous les tests passent ».
-- Les numéros renvoient au tableau de cas du plan.

BEGIN;

INSERT INTO public.trial_campaigns (name, max_codes, trial_days) VALUES
  ('test-campagne', 10, 30),
  ('test-generation', 50, 30);

INSERT INTO public.trial_codes (code, campaign, trial_days, expires_at) VALUES
  ('FILO-TEST-AAAA', 'test-campagne', 30, NULL),
  ('FILO-TEST-BBBB', 'test-campagne', 30, NULL),
  ('FILO-TEST-CCCC', 'test-campagne', 30, NULL),
  ('FILO-TEST-DDDD', 'test-campagne', 30, NULL),
  ('FILO-TEST-EXPI', 'test-campagne', 30, now() - interval '1 day');

-- Inscriptions (le trigger d'inscription crée le profil, puis la ligne billing, puis applique le code)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  -- 1 + 4 : code valide, saisi en minuscules avec des espaces
  ('00000000-0000-4000-8000-00000000c0d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-1@example.invalid', '{"trial_code":" filo-test-aaaa "}'::jsonb, now(), now()),
  -- 2 : même code, déjà pris
  ('00000000-0000-4000-8000-00000000c0d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-2@example.invalid', '{"trial_code":"FILO-TEST-AAAA"}'::jsonb, now(), now()),
  -- 3 : code expiré
  ('00000000-0000-4000-8000-00000000c0d3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-3@example.invalid', '{"trial_code":"FILO-TEST-EXPI"}'::jsonb, now(), now()),
  -- 3 : code inconnu
  ('00000000-0000-4000-8000-00000000c0d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-4@example.invalid', '{"trial_code":"FILO-NOPE-NOPE"}'::jsonb, now(), now()),
  -- 7, 8 : inscrite il y a 3 jours, sans code
  ('00000000-0000-4000-8000-00000000c0d5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-5@example.invalid', '{}'::jsonb, now() - interval '3 days', now()),
  -- 9 : inscrite il y a 40 jours
  ('00000000-0000-4000-8000-00000000c0d6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-6@example.invalid', '{}'::jsonb, now() - interval '40 days', now()),
  -- 10 : abonnée, puis compte offert
  ('00000000-0000-4000-8000-00000000c0d7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-7@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-00000000c0d8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-8@example.invalid', '{}'::jsonb, now(), now()),
  -- Essai déjà plus long que 30 jours : jamais raccourci
  ('00000000-0000-4000-8000-00000000c0d9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'code-9@example.invalid', '{}'::jsonb, now(), now());

UPDATE public.billing SET status = 'active', plan = 'pro' WHERE user_id = '00000000-0000-4000-8000-00000000c0d7';
UPDATE public.billing SET exempt = true WHERE user_id = '00000000-0000-4000-8000-00000000c0d8';
UPDATE public.billing SET trial_ends_at = now() + interval '60 days' WHERE user_id = '00000000-0000-4000-8000-00000000c0d9';

-- ---------------------------------------------------------------------
-- Inscription avec code (vérifié avec les droits complets)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_end timestamptz;
  v_signed_up timestamptz;
  v_by uuid;
BEGIN
  -- 1 + 4. Inscription + 30 jours (pas 14 + 30), code lié au compte malgré minuscules et espaces
  SELECT b.trial_ends_at, u.created_at INTO v_end, v_signed_up
  FROM public.billing b JOIN auth.users u ON u.id = b.user_id WHERE b.user_id = '00000000-0000-4000-8000-00000000c0d1';
  IF v_end <> v_signed_up + interval '30 days' THEN RAISE EXCEPTION 'ÉCHEC 1 : fin d''essai % au lieu de inscription + 30 j', v_end; END IF;
  SELECT redeemed_by INTO v_by FROM public.trial_codes WHERE code = 'FILO-TEST-AAAA';
  IF v_by IS DISTINCT FROM '00000000-0000-4000-8000-00000000c0d1' THEN RAISE EXCEPTION 'ÉCHEC 1 : code non lié au compte'; END IF;

  -- 2. Code déjà pris : inscription faite, 14 jours, code toujours lié au 1er compte
  SELECT trial_ends_at INTO v_end FROM public.billing WHERE user_id = '00000000-0000-4000-8000-00000000c0d2';
  IF v_end > now() + interval '15 days' THEN RAISE EXCEPTION 'ÉCHEC 2 : code déjà pris accepté'; END IF;

  -- 3. Code expiré ou inconnu : 14 jours, le code expiré reste libre
  IF EXISTS (SELECT 1 FROM public.billing WHERE user_id IN ('00000000-0000-4000-8000-00000000c0d3', '00000000-0000-4000-8000-00000000c0d4')
             AND trial_ends_at > now() + interval '15 days') THEN
    RAISE EXCEPTION 'ÉCHEC 3 : code expiré ou inconnu accepté';
  END IF;
  IF EXISTS (SELECT 1 FROM public.trial_codes WHERE code = 'FILO-TEST-EXPI' AND redeemed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'ÉCHEC 3 : code expiré consommé';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- Avant l'inscription, sans être connecté : le code est-il utilisable ?
-- ---------------------------------------------------------------------
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF NOT public.trial_code_available('filo-test-bbbb') THEN RAISE EXCEPTION 'ÉCHEC 6 : code libre vu indisponible'; END IF;
  IF public.trial_code_available('FILO-TEST-AAAA') THEN RAISE EXCEPTION 'ÉCHEC 6 : code pris vu disponible'; END IF;
  IF public.trial_code_available('FILO-TEST-EXPI') THEN RAISE EXCEPTION 'ÉCHEC 6 : code expiré vu disponible'; END IF;
  IF public.trial_code_available('') THEN RAISE EXCEPTION 'ÉCHEC 6 : code vide vu disponible'; END IF;

  -- 11. anon ne génère pas de codes et n'en applique pas
  BEGIN
    PERFORM public.generate_trial_codes('testeuses-2026-12');
    RAISE EXCEPTION 'ÉCHEC 11 : anon génère des codes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.redeem_trial_code('FILO-TEST-BBBB');
    RAISE EXCEPTION 'ÉCHEC 11 : anon utilise un code';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

-- ---------------------------------------------------------------------
-- Rattrapage depuis la page Abonnement (connectée, droits du site)
-- ---------------------------------------------------------------------
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_result jsonb;
  v_end timestamptz;
  v_rows int;
BEGIN
  -- 7. Inscrite il y a 3 jours : fin = inscription + 30 jours (soit dans 27 jours)
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d5","role":"authenticated"}', true);
  v_result := public.redeem_trial_code('FILO-TEST-BBBB');
  IF v_result->>'reason' <> 'ok' THEN RAISE EXCEPTION 'ÉCHEC 7 : %', v_result; END IF;
  v_end := (v_result->>'trial_ends_at')::timestamptz;
  IF v_end < now() + interval '27 days' - interval '1 minute' OR v_end > now() + interval '27 days' + interval '1 minute' THEN
    RAISE EXCEPTION 'ÉCHEC 7 : fin d''essai % au lieu de dans 27 jours', v_end;
  END IF;

  -- 8. Deuxième code sur le même compte : refusé, le code reste libre
  v_result := public.redeem_trial_code('FILO-TEST-CCCC');
  IF v_result->>'reason' <> 'already_used' THEN RAISE EXCEPTION 'ÉCHEC 8 : %', v_result; END IF;
  IF NOT public.trial_code_available('FILO-TEST-CCCC') THEN RAISE EXCEPTION 'ÉCHEC 8 : 2e code consommé'; END IF;

  -- 9. Inscrite il y a 40 jours : trop tard, le code reste libre
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d6","role":"authenticated"}', true);
  v_result := public.redeem_trial_code('FILO-TEST-CCCC');
  IF v_result->>'reason' <> 'too_late' THEN RAISE EXCEPTION 'ÉCHEC 9 : %', v_result; END IF;
  IF NOT public.trial_code_available('FILO-TEST-CCCC') THEN RAISE EXCEPTION 'ÉCHEC 9 : code consommé'; END IF;

  -- 10. Abonnée, puis compte offert : refusé, le code reste libre
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d7","role":"authenticated"}', true);
  v_result := public.redeem_trial_code('FILO-TEST-CCCC');
  IF v_result->>'reason' <> 'subscribed' THEN RAISE EXCEPTION 'ÉCHEC 10 : abonnée %', v_result; END IF;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d8","role":"authenticated"}', true);
  v_result := public.redeem_trial_code('FILO-TEST-CCCC');
  IF v_result->>'reason' <> 'exempt' THEN RAISE EXCEPTION 'ÉCHEC 10 : offert %', v_result; END IF;
  IF NOT public.trial_code_available('FILO-TEST-CCCC') THEN RAISE EXCEPTION 'ÉCHEC 10 : code consommé'; END IF;

  -- Essai déjà de 60 jours : code accepté, essai jamais raccourci
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d9","role":"authenticated"}', true);
  v_result := public.redeem_trial_code('FILO-TEST-DDDD');
  IF v_result->>'reason' <> 'ok' OR (v_result->>'trial_ends_at')::timestamptz < now() + interval '59 days' THEN
    RAISE EXCEPTION 'ÉCHEC essai raccourci : %', v_result;
  END IF;

  -- 11 bis. Assistant connecté par OAuth (serveur MCP, 00114) : ni vérification ni utilisation d'un code
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d7","role":"authenticated","client_id":"assistant-test"}', true);
  IF public.trial_code_available('FILO-TEST-CCCC') THEN RAISE EXCEPTION 'ÉCHEC 11 bis : code vu par un jeton OAuth'; END IF;
  BEGIN
    PERFORM public.redeem_trial_code('FILO-TEST-CCCC');
    RAISE EXCEPTION 'ÉCHEC 11 bis : code utilisé par un jeton OAuth';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0d9","role":"authenticated"}', true);

  -- 11. Un compte connecté ne génère pas de codes et n'en applique pas pour quelqu'un d'autre
  BEGIN
    PERFORM public.generate_trial_codes('testeuses-2026-12');
    RAISE EXCEPTION 'ÉCHEC 11 : authenticated génère des codes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.apply_trial_code('00000000-0000-4000-8000-00000000c0d6', 'FILO-TEST-CCCC');
    RAISE EXCEPTION 'ÉCHEC 11 : authenticated applique un code à un autre compte';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- 12. Lecture directe de la table : refusée
  BEGIN
    SELECT count(*) INTO v_rows FROM public.trial_codes;
    IF v_rows > 0 THEN RAISE EXCEPTION 'ÉCHEC 12 : % code(s) lisible(s)', v_rows; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

-- ---------------------------------------------------------------------
-- 13. Génération (service_role) et plafond par campagne (00115)
-- ---------------------------------------------------------------------
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_count int;
  v_distinct int;
  v_bad int;
  v_first text[];
  v_again text[];
BEGIN
  -- 13. Complète jusqu'au plafond : 50 codes distincts, bon format, durée de la campagne
  SELECT count(*), count(DISTINCT code), count(*) FILTER (WHERE code !~ '^FILO-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$' OR redeemed),
         array_agg(code ORDER BY code)
  INTO v_count, v_distinct, v_bad, v_first
  FROM public.generate_trial_codes('test-generation');
  IF v_count <> 50 OR v_distinct <> 50 OR v_bad <> 0 THEN
    RAISE EXCEPTION 'ÉCHEC 13 : % codes, % distincts, % mal formés', v_count, v_distinct, v_bad;
  END IF;
  IF EXISTS (SELECT 1 FROM public.trial_codes WHERE campaign = 'test-generation' AND trial_days <> 30) THEN
    RAISE EXCEPTION 'ÉCHEC 13 : durée différente de celle de la campagne';
  END IF;

  -- 15. Relancée : aucun code de plus, les mêmes codes
  SELECT array_agg(code ORDER BY code) INTO v_again FROM public.generate_trial_codes('test-generation');
  IF v_again IS DISTINCT FROM v_first THEN RAISE EXCEPTION 'ÉCHEC 15 : la relance change les codes'; END IF;
  IF (SELECT count(*) FROM public.trial_codes WHERE campaign = 'test-generation') <> 50 THEN
    RAISE EXCEPTION 'ÉCHEC 15 : plafond dépassé par la relance';
  END IF;

  -- 16. Insertion à la main au-delà du plafond : refusée par la base
  BEGIN
    INSERT INTO public.trial_codes (code, campaign) VALUES ('FILO-HORS-PLAF', 'test-generation');
    RAISE EXCEPTION 'ÉCHEC 16 : 51e code accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- 16 bis. Campagne complétée en partie (5 codes à la main sur 10) : la génération ajoute les 5 manquants
  SELECT count(*) INTO v_count FROM public.generate_trial_codes('test-campagne');
  IF v_count <> 10 THEN RAISE EXCEPTION 'ÉCHEC 16 bis : % codes au lieu de 10', v_count; END IF;

  -- 17. Campagne inconnue : refusée (génération et insertion)
  BEGIN
    PERFORM public.generate_trial_codes('inconnue');
    RAISE EXCEPTION 'ÉCHEC 17 : campagne inconnue acceptée';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'ÉCHEC%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.trial_codes (code, campaign) VALUES ('FILO-SANS-CAMP', 'inconnue');
    RAISE EXCEPTION 'ÉCHEC 17 : code sans campagne accepté';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END;
$$;
RESET ROLE;

SELECT 'Codes d''essai : tous les tests passent' AS resultat;

ROLLBACK;
