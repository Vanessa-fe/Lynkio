-- =====================================================================
-- Tests : journal des appels MCP (migration 00109) ; compteurs et abonnement verrouillés (00035, 00044)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/mcp_tool_calls.sql
-- Réussite : la dernière ligne affiche « Journal MCP : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'journal-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'journal-b@example.invalid', '{}'::jsonb, now(), now());
INSERT INTO public.user_profiles (id) VALUES ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2')
ON CONFLICT (id) DO NOTHING;

-- Une ligne de B, une vieille ligne de A (91 jours) et une récente (89 jours), écrites par le serveur de la base
INSERT INTO public.mcp_tool_calls (user_id, tool, ok, duration_ms, client_id, created_at) VALUES
  ('00000000-0000-4000-8000-0000000000d2', 'whoami', true, 12, 'filonea-session', now()),
  ('00000000-0000-4000-8000-0000000000d1', 'whoami', true, 10, 'filonea-session', now() - INTERVAL '91 days'),
  ('00000000-0000-4000-8000-0000000000d1', 'whoami', true, 11, 'filonea-session', now() - INTERVAL '89 days');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d1","role":"authenticated"}', true);

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000d1';
  v_b CONSTANT uuid := '00000000-0000-4000-8000-0000000000d2';
  v_count integer;
BEGIN
  -- E1. A écrit ses lignes (user_id rempli par la base), réussie ou en erreur
  INSERT INTO public.mcp_tool_calls (tool, ok, duration_ms, client_id) VALUES ('search_prospects', true, 42, 'filonea-session');
  INSERT INTO public.mcp_tool_calls (tool, ok, error_code, duration_ms, client_id) VALUES ('get_prospect', false, 'not_found', 30, 'filonea-session');
  IF (SELECT count(*) FROM public.mcp_tool_calls WHERE user_id = v_a) <> 4 THEN
    RAISE EXCEPTION 'ÉCHEC E1 : A ne voit pas ses 4 lignes';
  END IF;

  -- E9. A ne voit pas les lignes de B, ne modifie ni ne supprime rien (aucune règle : 0 ligne touchée, ou refus)
  IF EXISTS (SELECT 1 FROM public.mcp_tool_calls WHERE user_id = v_b) THEN
    RAISE EXCEPTION 'ÉCHEC E9 : A voit le journal de B';
  END IF;
  BEGIN
    UPDATE public.mcp_tool_calls SET ok = false, error_code = 'unexpected' WHERE user_id = v_a;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC E9 : A a modifié son journal'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.mcp_tool_calls WHERE user_id = v_a;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC E9 : A a supprimé son journal'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- E10. Ligne au nom de B : refusée
  BEGIN
    INSERT INTO public.mcp_tool_calls (user_id, tool, ok, duration_ms) VALUES (v_b, 'whoami', true, 1);
    RAISE EXCEPTION 'ÉCHEC E10 : A a écrit au nom de B';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Contrôles : nom d'outil, code d'erreur cohérent avec la réussite, durée
  BEGIN
    INSERT INTO public.mcp_tool_calls (tool, ok, duration_ms) VALUES ('Delete Everything!', true, 1);
    RAISE EXCEPTION 'ÉCHEC contrôles : nom d''outil libre accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.mcp_tool_calls (tool, ok, error_code, duration_ms) VALUES ('whoami', true, 'not_found', 1);
    RAISE EXCEPTION 'ÉCHEC contrôles : réussite avec un code d''erreur acceptée';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.mcp_tool_calls (tool, ok, duration_ms) VALUES ('whoami', false, 1);
    RAISE EXCEPTION 'ÉCHEC contrôles : échec sans code d''erreur accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Compteurs (00035) : A n'en voit, n'ajoute, ne modifie ni ne supprime aucun, même le sien
  PERFORM public.hit_my_rate_limit('mcp_test', 5, 60);
  IF EXISTS (SELECT 1 FROM public.rate_limits) THEN RAISE EXCEPTION 'ÉCHEC compteurs : A lit la table des compteurs'; END IF;
  UPDATE public.rate_limits SET hits = 0;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC compteurs : A a remis un compteur à zéro'; END IF;
  DELETE FROM public.rate_limits;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC compteurs : A a supprimé un compteur'; END IF;
  BEGIN
    INSERT INTO public.rate_limits (bucket, window_start, hits) VALUES ('user:' || v_a || ':mcp_test', now(), -1000);
    RAISE EXCEPTION 'ÉCHEC compteurs : A a écrit un compteur';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Abonnement (00044) : A lit le sien mais ne peut pas rouvrir son essai ni s'exempter
  UPDATE public.billing SET trial_ends_at = now() + INTERVAL '1 year', exempt = true WHERE user_id = v_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC abonnement : A a modifié son abonnement'; END IF;

  -- E11. La purge est interdite aux utilisatrices
  BEGIN
    PERFORM public.purge_old_mcp_tool_calls();
    RAISE EXCEPTION 'ÉCHEC E11 : A peut lancer la purge';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

RESET ROLE;

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000d1';
  v_plan text;
BEGIN
  -- Le compteur de A a bien compté (seule la fonction y écrit) et n'a pas été remis à zéro
  IF (SELECT hits FROM public.rate_limits WHERE bucket = 'user:' || v_a || ':mcp_test') <> 1 THEN
    RAISE EXCEPTION 'ÉCHEC compteurs : le compteur de A a changé';
  END IF;
  IF (SELECT exempt FROM public.billing WHERE user_id = v_a) THEN
    RAISE EXCEPTION 'ÉCHEC abonnement : A est exemptée';
  END IF;

  -- E11. Purge : la ligne de 91 jours part, celle de 89 jours reste
  PERFORM public.purge_old_mcp_tool_calls();
  IF EXISTS (SELECT 1 FROM public.mcp_tool_calls WHERE user_id = v_a AND created_at < now() - INTERVAL '90 days')
     OR NOT EXISTS (SELECT 1 FROM public.mcp_tool_calls WHERE user_id = v_a AND created_at < now() - INTERVAL '88 days') THEN
    RAISE EXCEPTION 'ÉCHEC E11 : purge à 90 jours incorrecte';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'mcp-tool-calls-retention' AND schedule = '35 3 * * *') THEN
    RAISE EXCEPTION 'ÉCHEC E11 : tâche planifiée absente';
  END IF;

  -- E12. Compter les appels du mois d'un compte passe par l'index
  PERFORM set_config('enable_seqscan', 'off', true);
  EXECUTE 'EXPLAIN (FORMAT JSON) SELECT count(*) FROM public.mcp_tool_calls WHERE user_id = ''' || v_a
    || ''' AND created_at >= date_trunc(''month'', now())' INTO v_plan;
  IF position('mcp_tool_calls_user_created' IN v_plan) = 0 THEN
    RAISE EXCEPTION 'ÉCHEC E12 : l''index n''est pas utilisé (%)', v_plan;
  END IF;

  IF has_table_privilege('anon', 'public.mcp_tool_calls', 'SELECT') OR has_table_privilege('anon', 'public.mcp_tool_calls', 'INSERT')
     OR has_table_privilege('authenticated', 'public.mcp_tool_calls', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.mcp_tool_calls', 'DELETE') THEN
    RAISE EXCEPTION 'ÉCHEC droits : droits en trop sur le journal';
  END IF;
END;
$$;

SELECT 'Journal MCP : tous les tests passent' AS resultat;

ROLLBACK;
