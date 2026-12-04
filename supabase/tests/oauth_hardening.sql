-- =====================================================================
-- Tests : durcissement des jetons OAuth (migration 00111, étape O1)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancé par npm run test:integration sur la base locale ; à la main :
--   docker exec -i <conteneur supabase_db_…> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/oauth_hardening.sql
-- Réussite : la dernière ligne affiche « Jetons OAuth : tous les tests passent ».
--
-- Un « jeton OAuth » est simulé par des claims avec client_id ; une session de l'app, par des claims sans client_id.
-- Le parcours OAuth complet (vrai jeton émis par le serveur OAuth local) est testé par npm run test:integration.

BEGIN;

-- ---------------------------------------------------------------------------------------------------------------
-- C1. Couverture : chaque table de public a une décision pour les jetons OAuth (règle restrictive oauth_*)
-- ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_missing TEXT;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_missing
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
     AND NOT EXISTS (
       SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname
          AND p.policyname LIKE 'oauth\_%' AND p.permissive = 'RESTRICTIVE'
     );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC C1 : tables sans règle pour les jetons OAuth (voir 00111) : %', v_missing;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- C2. Couverture : chaque fonction SECURITY DEFINER appelable par authenticated est gardée ou volontairement ouverte
-- ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  -- Ouvertes aux jetons OAuth, par décision (00111)
  v_open CONSTANT TEXT[] := ARRAY['hit_my_mcp_call', 'opt_out_by_token'];
  v_missing TEXT;
BEGIN
  SELECT string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ', ') INTO v_missing
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef
     AND p.prorettype <> 'trigger'::regtype
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND p.proname <> ALL (v_open)
     AND position('is_oauth_client()' IN p.prosrc) = 0;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC C2 : fonctions SECURITY DEFINER sans garde pour les jetons OAuth (voir 00111) : %', v_missing;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Données : compte A avec ses réglages par défaut (étapes, sources, client idéal), une fiche, une relance
-- ---------------------------------------------------------------------------------------------------------------
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'oauth-a@example.invalid', '{}'::jsonb, now(), now());
UPDATE public.user_profiles
   SET profession_key = (SELECT key FROM public.professions WHERE is_active ORDER BY key LIMIT 1)
 WHERE id = '00000000-0000-4000-8000-0000000000f1';

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000f1';
  v_session CONSTANT TEXT := '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
  v_oauth CONSTANT TEXT := '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated","client_id":"9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d"}';
  v_company uuid;
  v_other uuid;
  v_count integer;
  v_counts_session TEXT;
  v_counts_oauth TEXT;
  v_score_session TEXT;
  v_score_oauth TEXT;
  v_result record;
  v_failed boolean;
BEGIN
  -- Préparation par une session de l'app
  PERFORM set_config('request.jwt.claims', v_session, true);
  IF public.is_oauth_client() THEN RAISE EXCEPTION 'ÉCHEC 0 : une session est vue comme un jeton OAuth'; END IF;
  PERFORM public.initialize_prospection_defaults();
  INSERT INTO public.companies (user_id, kind, name, website, city)
  VALUES (v_a, 'organization', 'Fiche OAuth', 'http://exemple-oauth.fr', 'Lyon') RETURNING id INTO v_company;
  INSERT INTO public.reminders (user_id, company_id, title, due_at)
  VALUES (v_a, v_company, 'Relance test', now() + interval '1 day');
  INSERT INTO public.prospect_lists (user_id, name) VALUES (v_a, 'Liste A');

  -- Ce que lit le calcul du score, vu par une session
  SELECT format('%s/%s/%s/%s/%s/%s/%s',
                (SELECT count(*) FROM public.icp_profiles), (SELECT count(*) FROM public.prospect_strategies),
                (SELECT count(*) FROM public.company_signals WHERE company_id = v_company),
                (SELECT count(*) FROM public.profession_signals),
                (SELECT count(*) FROM public.signal_types), (SELECT count(*) FROM public.professions),
                (SELECT count(*) FROM public.company_deep_analyses))
    INTO v_counts_session;
  SELECT row_to_json(s)::text INTO v_score_session FROM public.compute_company_score_v2(v_company) s;

  -- ===== Jeton OAuth =====
  PERFORM set_config('request.jwt.claims', v_oauth, true);
  IF NOT public.is_oauth_client() THEN RAISE EXCEPTION 'ÉCHEC 0 : jeton OAuth non reconnu'; END IF;

  -- 2. Lecture de ses fiches
  SELECT count(*) INTO v_count FROM public.companies WHERE id = v_company;
  IF v_count <> 1 THEN RAISE EXCEPTION 'ÉCHEC 2 : fiche invisible pour le jeton OAuth'; END IF;

  -- 3. Aucune suppression sur les tables du CRM (0 ligne, sans erreur)
  DELETE FROM public.reminders WHERE company_id = v_company;
  DELETE FROM public.company_signals WHERE company_id = v_company;
  DELETE FROM public.companies WHERE id = v_company;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC 3 : fiche supprimée par un jeton OAuth'; END IF;

  -- 4. Tables fermées : 0 ligne
  SELECT (SELECT count(*) FROM public.billing) + (SELECT count(*) FROM public.prospection_settings)
       + (SELECT count(*) FROM public.prospect_lists) + (SELECT count(*) FROM public.user_api_keys)
    INTO v_count;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC 4 : % ligne(s) lue(s) dans des tables fermées', v_count; END IF;

  -- 5. Tables en lecture seule : modification sans effet, ajout refusé
  UPDATE public.user_profiles SET business_name = 'Piratée' WHERE id = v_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC 5 : profil modifié'; END IF;
  UPDATE public.pipeline_stages SET name = 'Piratée' WHERE user_id = v_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC 5 : étapes modifiées'; END IF;
  v_failed := false;
  BEGIN
    INSERT INTO public.prospect_lists (user_id, name) VALUES (v_a, 'Liste pirate');
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'ÉCHEC 5 : liste ajoutée par un jeton OAuth'; END IF;
  v_failed := false;
  BEGIN
    INSERT INTO public.pipeline_stages (user_id, name, color, kind, "order") VALUES (v_a, 'Pirate', '#000000', 'open', 99);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'ÉCHEC 5 : étape ajoutée par un jeton OAuth'; END IF;

  -- 6. Fonctions SECURITY DEFINER gardées : refus 42501
  v_failed := false;
  BEGIN
    PERFORM public.save_my_api_key('openai', 'sk-test-0123456789abcdef', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'ÉCHEC 6 : clé API enregistrée par un jeton OAuth'; END IF;
  v_failed := false;
  BEGIN
    PERFORM public.purge_my_inactive_prospects();
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'ÉCHEC 6 : purge lancée par un jeton OAuth'; END IF;
  v_failed := false;
  BEGIN
    PERFORM public.set_sophie_preferences('off', false, false);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'ÉCHEC 6 : préférences de Sophie modifiées par un jeton OAuth'; END IF;
  SELECT count(*) INTO v_count FROM public.suggest_search_keywords('dev');
  IF v_count <> 0 THEN RAISE EXCEPTION 'ÉCHEC 6 : suggestions de mots-clés rendues à un jeton OAuth'; END IF;

  -- 7. Fonction SECURITY INVOKER qui supprime (simplify_pipeline) : aucune étape supprimée
  SELECT count(*) INTO v_count FROM public.pipeline_stages WHERE user_id = v_a;
  BEGIN
    PERFORM public.simplify_pipeline(ARRAY[]::text[]);
  EXCEPTION WHEN OTHERS THEN NULL; -- un refus convient aussi
  END;
  IF (SELECT count(*) FROM public.pipeline_stages WHERE user_id = v_a) <> v_count THEN
    RAISE EXCEPTION 'ÉCHEC 7 : étapes supprimées par un jeton OAuth';
  END IF;

  -- 8. Ce dont le MCP a besoin : contrôle d'appel, recherche, ajout d'une fiche, relance, échange
  PERFORM public.hit_my_mcp_call();
  PERFORM * FROM public.search_prospects('Fiche', NULL, 10);
  SELECT * INTO v_result FROM public.create_prospect(NULL,
    jsonb_build_object('name', 'Fiche créée par OAuth', 'kind', 'organization', 'origin', 'mcp',
                       'website', 'http://exemple-oauth-2.fr', 'city', 'Lyon'),
    jsonb_build_object('first_name', 'Olga', 'email', 'olga@example.invalid'));
  IF NOT v_result.company_created THEN RAISE EXCEPTION 'ÉCHEC 8 : create_prospect refusé au jeton OAuth'; END IF;
  v_other := v_result.company_id;
  INSERT INTO public.reminders (user_id, company_id, title, due_at) VALUES (v_a, v_other, 'Relance OAuth', now() + interval '2 days');
  INSERT INTO public.company_interactions (user_id, company_id, type, direction, subject, occurred_at, status)
  VALUES (v_a, v_other, 'email', 'outgoing', 'Premier message', now(), 'done');
  UPDATE public.companies SET notes = 'Mise à jour OAuth' WHERE id = v_other;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'ÉCHEC 8 : fiche non modifiable par le jeton OAuth'; END IF;
  INSERT INTO public.mcp_tool_calls (user_id, tool, ok, duration_ms, client_id)
  VALUES (v_a, 'whoami', true, 1, '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d');

  -- 9. Le score voit les mêmes données qu'une session
  SELECT format('%s/%s/%s/%s/%s/%s/%s',
                (SELECT count(*) FROM public.icp_profiles), (SELECT count(*) FROM public.prospect_strategies),
                (SELECT count(*) FROM public.company_signals WHERE company_id = v_company),
                (SELECT count(*) FROM public.profession_signals),
                (SELECT count(*) FROM public.signal_types), (SELECT count(*) FROM public.professions),
                (SELECT count(*) FROM public.company_deep_analyses))
    INTO v_counts_oauth;
  SELECT row_to_json(s)::text INTO v_score_oauth FROM public.compute_company_score_v2(v_company) s;

  -- ===== Retour à une session de l'app : rien n'a changé pour elle =====
  PERFORM set_config('request.jwt.claims', v_session, true);
  IF v_counts_oauth <> v_counts_session THEN
    RAISE EXCEPTION 'ÉCHEC 9 : le score ne voit pas les mêmes données (session %, OAuth %)', v_counts_session, v_counts_oauth;
  END IF;
  IF v_score_oauth IS DISTINCT FROM v_score_session THEN
    RAISE EXCEPTION 'ÉCHEC 9 : score différent (session %, OAuth %)', v_score_session, v_score_oauth;
  END IF;

  -- 11. Une session supprime et lit normalement
  SELECT count(*) INTO v_count FROM public.prospect_lists WHERE user_id = v_a;
  IF v_count <> 1 THEN RAISE EXCEPTION 'ÉCHEC 11 : la session ne voit plus ses listes'; END IF;
  DELETE FROM public.reminders WHERE company_id = v_company;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'ÉCHEC 11 : la session ne peut plus supprimer une relance'; END IF;
  SELECT count(*) INTO v_count FROM public.suggest_search_keywords('dev');
  PERFORM public.set_sophie_preferences('off', false, false);
  UPDATE public.user_profiles SET business_name = 'Mon entreprise' WHERE id = v_a;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'ÉCHEC 11 : la session ne peut plus modifier son profil'; END IF;
END;
$$;

RESET ROLE;

-- C3. Compteurs : plus aucun droit de table pour les rôles de l'API
DO $$
BEGIN
  IF has_table_privilege('authenticated', 'public.rate_limits', 'SELECT')
     OR has_table_privilege('anon', 'public.rate_limits', 'INSERT') THEN
    RAISE EXCEPTION 'ÉCHEC C3 : droits de table restants sur rate_limits';
  END IF;
END;
$$;

SELECT 'Jetons OAuth : tous les tests passent' AS resultat;

ROLLBACK;
