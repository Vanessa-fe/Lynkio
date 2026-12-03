-- =====================================================================
-- Tests : traçabilité des écritures et lien de l'annonce (migrations 00103 et 00104)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/traceability.sql
-- Réussite : la dernière ligne affiche « Traçabilité : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000d0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'trace-test@example.invalid', '{}'::jsonb, now(), now());

INSERT INTO public.companies (id, user_id, kind, name) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d0', 'organization', 'Fiche de trace');

DO $$
DECLARE
  v_user CONSTANT uuid := '00000000-0000-4000-8000-0000000000d0';
  v_company CONSTANT uuid := '00000000-0000-4000-8000-0000000000d1';
  v_via text;
BEGIN
  -- T1/T3. Lien de l'annonce : http(s) accepté, NULL accepté ; javascript:, mailto:, sans protocole, espace ou
  -- plus de 2 000 caractères refusés par la base
  UPDATE public.companies SET source_url = 'https://exemple.fr/offres/42?ref=a' WHERE id = v_company;
  UPDATE public.companies SET source_url = 'HTTP://exemple.fr' WHERE id = v_company;
  UPDATE public.companies SET source_url = NULL WHERE id = v_company;
  BEGIN
    UPDATE public.companies SET source_url = 'javascript:alert(1)' WHERE id = v_company;
    RAISE EXCEPTION 'ÉCHEC T3 : lien javascript: accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.companies SET source_url = 'exemple.fr/offre' WHERE id = v_company;
    RAISE EXCEPTION 'ÉCHEC T3 : lien sans protocole accepté par la base';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.companies SET source_url = 'https://exemple.fr/une offre' WHERE id = v_company;
    RAISE EXCEPTION 'ÉCHEC T3 : lien avec espace accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.companies SET source_url = 'https://exemple.fr/' || repeat('a', 2000) WHERE id = v_company;
    RAISE EXCEPTION 'ÉCHEC T3 : lien de plus de 2 000 caractères accepté';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- created_via : « app » par défaut, « mcp » accepté, autre valeur refusée (échanges et relances)
  INSERT INTO public.company_interactions (user_id, company_id, type, status, subject)
  VALUES (v_user, v_company, 'note', 'done', 'Sans porte d''entrée') RETURNING created_via INTO v_via;
  IF v_via <> 'app' THEN RAISE EXCEPTION 'ÉCHEC created_via : échange sans valeur ≠ app (%)', v_via; END IF;
  INSERT INTO public.company_interactions (user_id, company_id, type, status, subject, created_via)
  VALUES (v_user, v_company, 'note', 'done', 'Par un assistant', 'mcp');
  BEGIN
    INSERT INTO public.company_interactions (user_id, company_id, type, status, subject, created_via)
    VALUES (v_user, v_company, 'note', 'done', 'Inconnue', 'autre');
    RAISE EXCEPTION 'ÉCHEC created_via : valeur inconnue acceptée (échange)';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO public.reminders (user_id, company_id, title, due_at)
  VALUES (v_user, v_company, 'Relance sans porte d''entrée', now() + interval '1 day') RETURNING created_via INTO v_via;
  IF v_via <> 'app' THEN RAISE EXCEPTION 'ÉCHEC created_via : relance sans valeur ≠ app (%)', v_via; END IF;
  INSERT INTO public.reminders (user_id, company_id, title, due_at, created_via)
  VALUES (v_user, v_company, 'Relance par un assistant', now() + interval '1 day', 'mcp');
  BEGIN
    INSERT INTO public.reminders (user_id, company_id, title, due_at, created_via)
    VALUES (v_user, v_company, 'Inconnue', now() + interval '1 day', 'autre');
    RAISE EXCEPTION 'ÉCHEC created_via : valeur inconnue acceptée (relance)';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- T13. Provenance : « mcp » acceptée, valeur inconnue refusée
  INSERT INTO public.companies (user_id, kind, name, origin) VALUES (v_user, 'organization', 'Fiche par assistant', 'mcp');
  BEGIN
    INSERT INTO public.companies (user_id, kind, name, origin) VALUES (v_user, 'organization', 'Fiche inconnue', 'autre');
    RAISE EXCEPTION 'ÉCHEC T13 : provenance inconnue acceptée';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;

-- T12. create_prospect écrit source_url et la provenance dans la même transaction ; une colonne non autorisée
-- reste ignorée
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d0","role":"authenticated"}', true);

DO $$
DECLARE
  v_result record;
  v_company record;
  v_source text;
BEGIN
  SELECT * INTO v_result FROM public.create_prospect(NULL,
    jsonb_build_object('name', 'Fiche avec annonce', 'origin', 'mcp', 'source_url', 'https://exemple.fr/annonce', 'score', 99),
    jsonb_build_object('first_name', 'Ada', 'data_source', 'mcp'));
  SELECT origin, source_url, score INTO v_company FROM public.companies WHERE id = v_result.company_id;
  IF v_company.origin <> 'mcp' OR v_company.source_url IS DISTINCT FROM 'https://exemple.fr/annonce' THEN
    RAISE EXCEPTION 'ÉCHEC T12 : provenance ou lien non écrits (%)', v_company;
  END IF;
  IF v_company.score = 99 THEN RAISE EXCEPTION 'ÉCHEC T12 : une colonne non autorisée (score) a été écrite'; END IF;
  SELECT data_source INTO v_source FROM public.company_contacts WHERE id = v_result.contact_id;
  IF v_source <> 'mcp' THEN RAISE EXCEPTION 'ÉCHEC T12 : source de la personne ≠ mcp (%)', v_source; END IF;

  -- Lien refusé par la base : rien n'est créé (tout ou rien)
  BEGIN
    PERFORM public.create_prospect(NULL, jsonb_build_object('name', 'Fiche au lien refusé', 'source_url', 'javascript:alert(1)'),
      jsonb_build_object('first_name', 'Bob'));
    RAISE EXCEPTION 'ÉCHEC T12 : lien javascript: accepté par create_prospect';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.companies WHERE name = 'Fiche au lien refusé') THEN
    RAISE EXCEPTION 'ÉCHEC T12 : une fiche est restée alors que l''ajout a été refusé';
  END IF;
END;
$$;

RESET ROLE;

SELECT 'Traçabilité : tous les tests passent' AS resultat;

ROLLBACK;
