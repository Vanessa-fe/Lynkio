-- =====================================================================
-- Tests : contrôle d'un appel MCP en un aller-retour, hit_my_mcp_call (migration 00110)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer sur la base locale (après npm run test:integration, qui l'a remise à zéro) :
--   docker exec -i <conteneur supabase_db_…> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/mcp_call_gate.sql
-- Réussite : la dernière ligne affiche « Contrôle MCP : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'gate-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'gate-b@example.invalid', '{}'::jsonb, now(), now());
INSERT INTO public.billing (user_id, trial_ends_at) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '2030-01-01T00:00:00Z'),
  ('00000000-0000-4000-8000-0000000000e2', '2030-01-01T00:00:00Z')
ON CONFLICT (user_id) DO NOTHING;
UPDATE public.billing SET plan = 'essentiel', status = 'active', exempt = false, trial_ends_at = '2030-01-01T00:00:00Z'
WHERE user_id = '00000000-0000-4000-8000-0000000000e1';
-- B n'a pas de ligne d'abonnement (cas anormal : l'app laisse entrer)
DELETE FROM public.billing WHERE user_id = '00000000-0000-4000-8000-0000000000e2';

-- G2. Compteur de la minute déjà à 60 (écrit par hit_my_rate_limit avant la mise en ligne) : même seau, il continue
INSERT INTO public.rate_limits (bucket, window_start, hits) VALUES
  ('user:00000000-0000-4000-8000-0000000000e1:mcp_minute', to_timestamp(floor(extract(epoch FROM now()) / 60) * 60), 60);

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);

  -- G1. Un appel compte dans la minute ET le jour, et rend l'abonnement de A
  v_result := public.hit_my_mcp_call();
  IF (v_result->>'minute_hits')::int <> 61 OR (v_result->>'day_hits')::int <> 1 THEN
    RAISE EXCEPTION 'ÉCHEC G1/G2 : compteurs inattendus %', v_result;
  END IF;
  IF v_result->'billing'->>'plan' <> 'essentiel' OR v_result->'billing'->>'status' <> 'active'
     OR (v_result->'billing'->>'exempt')::boolean OR (v_result->'billing'->>'trial_ends_at')::timestamptz <> '2030-01-01T00:00:00Z' THEN
    RAISE EXCEPTION 'ÉCHEC G1 : abonnement inattendu %', v_result;
  END IF;
  -- Seuls les champs utiles sortent (pas les identifiants Stripe)
  IF (SELECT count(*) FROM jsonb_object_keys(v_result->'billing')) <> 4 THEN
    RAISE EXCEPTION 'ÉCHEC G1 : champs en trop %', v_result->'billing';
  END IF;

  v_result := public.hit_my_mcp_call();
  IF (v_result->>'minute_hits')::int <> 62 OR (v_result->>'day_hits')::int <> 2 THEN
    RAISE EXCEPTION 'ÉCHEC G1 : le deuxième appel n''a pas compté %', v_result;
  END IF;

  -- G3. B : ses propres compteurs (partent de 1, pas ceux de A) ; sans abonnement, billing null
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
  v_result := public.hit_my_mcp_call();
  IF (v_result->>'minute_hits')::int <> 1 OR (v_result->>'day_hits')::int <> 1 THEN
    RAISE EXCEPTION 'ÉCHEC G3 : B voit les compteurs de A %', v_result;
  END IF;
  IF v_result->'billing' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'ÉCHEC G4 : B sans abonnement reçoit %', v_result->'billing';
  END IF;

  -- G5. Jeton sans utilisatrice : refusé
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  BEGIN
    PERFORM public.hit_my_mcp_call();
    RAISE EXCEPTION 'ÉCHEC G5 : appel sans utilisatrice accepté';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- La table des compteurs reste illisible (aucune ligne sous la RLS, ou droit refusé depuis 00111)
  BEGIN
    IF EXISTS (SELECT 1 FROM public.rate_limits) THEN RAISE EXCEPTION 'ÉCHEC : la table des compteurs est lisible'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  -- G6. Visiteur non connecté : pas le droit d'appeler la fonction
  IF has_function_privilege('anon', 'public.hit_my_mcp_call()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.hit_my_mcp_call()', 'EXECUTE') THEN
    RAISE EXCEPTION 'ÉCHEC G6 : droits d''exécution inattendus';
  END IF;
END;
$$;

SELECT 'Contrôle MCP : tous les tests passent' AS resultat;

ROLLBACK;
