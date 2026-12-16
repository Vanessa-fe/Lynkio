-- =====================================================================
-- Tests : liste Brevo de la campagne d'essai (migration 00116, plan docs/plan-brevo-testeurs.md)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK). Lancé par npm run test:integration (base
-- locale) ; à la main :
--   docker exec -i <conteneur supabase_db_…> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/brevo_campaign_list.sql
-- Réussite : la dernière ligne affiche « Liste Brevo de campagne : tous les tests passent ».
-- Les numéros renvoient au tableau de cas du plan.

BEGIN;

INSERT INTO public.trial_campaigns (name, max_codes, trial_days, brevo_list_id) VALUES
  ('test-avec-liste', 10, 30, 42),
  ('test-sans-liste', 10, 30, NULL);

INSERT INTO public.trial_codes (code, campaign, trial_days) VALUES
  ('FILO-LIST-AAAA', 'test-avec-liste', 30),
  ('FILO-LIST-BBBB', 'test-sans-liste', 30);

-- Inscriptions (le trigger d'inscription applique le code)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000b7e01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'brevo-1@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000b7e02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'brevo-2@example.invalid', '{"trial_code":"FILO-LIST-AAAA"}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000b7e03', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'brevo-3@example.invalid', '{"trial_code":"FILO-LIST-BBBB"}'::jsonb, now(), now());

-- La campagne réelle des testeuses pointe sur la liste « Tester » (6), si elle existe dans cette base
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.trial_campaigns WHERE name = 'testeuses-2026-12' AND brevo_list_id IS DISTINCT FROM 6) THEN
    RAISE EXCEPTION 'ÉCHEC : testeuses-2026-12 ne pointe pas sur la liste 6';
  END IF;
END;
$$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v jsonb;
BEGIN
  -- 1. Sans code : aucune liste en plus, CAMPAGNE vide
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000b7e01","role":"authenticated"}', true);
  v := public.brevo_contact('00000000-0000-4000-8000-0000000b7e01');
  IF v->'list_ids' <> '[]'::jsonb OR v->'attributes'->>'CAMPAGNE' <> '' THEN RAISE EXCEPTION 'ÉCHEC 1 : %', v; END IF;

  -- 2. Code d'une campagne avec liste : la liste et le nom de campagne
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000b7e02","role":"authenticated"}', true);
  v := public.brevo_contact('00000000-0000-4000-8000-0000000b7e02');
  IF v->'list_ids' <> '[42]'::jsonb OR v->'attributes'->>'CAMPAGNE' <> 'test-avec-liste' THEN RAISE EXCEPTION 'ÉCHEC 2 : %', v; END IF;
  -- Les champs existants sont toujours là
  IF v->'attributes'->>'STATUT' IS NULL OR v->>'email' <> 'brevo-2@example.invalid' THEN RAISE EXCEPTION 'ÉCHEC 2 : champs manquants %', v; END IF;

  -- 3. Code d'une campagne sans liste : pas de liste, CAMPAGNE remplie
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000b7e03","role":"authenticated"}', true);
  v := public.brevo_contact('00000000-0000-4000-8000-0000000b7e03');
  IF v->'list_ids' <> '[]'::jsonb OR v->'attributes'->>'CAMPAGNE' <> 'test-sans-liste' THEN RAISE EXCEPTION 'ÉCHEC 3 : %', v; END IF;

  -- 6. Fiche d'un autre compte : refusée
  BEGIN
    PERFORM public.brevo_contact('00000000-0000-4000-8000-0000000b7e02');
    RAISE EXCEPTION 'ÉCHEC 6 : fiche d''un autre compte lue';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'ÉCHEC%' THEN RAISE; END IF;
  END;

  -- 5. Assistant connecté (jeton OAuth) : refusé
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000b7e02","role":"authenticated","client_id":"test-client"}', true);
  BEGIN
    PERFORM public.brevo_contact('00000000-0000-4000-8000-0000000b7e02');
    RAISE EXCEPTION 'ÉCHEC 5 : assistant connecté accepté';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

SELECT 'Liste Brevo de campagne : tous les tests passent' AS resultat;

ROLLBACK;
