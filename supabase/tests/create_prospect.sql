-- =====================================================================
-- Tests : ajout d'une personne en une seule transaction (migration 00101 : create_prospect,
-- attach_individual_to_new_company)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/create_prospect.sql
-- Réussite : la dernière ligne affiche « Ajout de personne : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000b0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'prospect-test-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000c0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'prospect-test-b@example.invalid', '{}'::jsonb, now(), now());

INSERT INTO public.companies (id, user_id, kind, name) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b0', 'organization', 'Fiche existante A'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000b0', 'individual', 'Paula Seule'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c0', 'organization', 'Fiche de B');

INSERT INTO public.company_contacts (user_id, company_id, first_name, email) VALUES
  ('00000000-0000-4000-8000-0000000000b0', '00000000-0000-4000-8000-0000000000b1', 'Déjà', 'deja@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b0', '00000000-0000-4000-8000-0000000000b2', 'Paula', NULL);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000b0';
  v_result record;
  v_count integer;
  v_company record;
  v_new uuid;
BEGIN
  -- 1. Nouvelle fiche + personne : les deux, et seulement les colonnes autorisées
  SELECT * INTO v_result FROM public.create_prospect(NULL,
    jsonb_build_object('name', 'Nouvelle Fiche', 'kind', 'organization', 'origin', 'manual',
                       'engaged_at', now(), 'user_id', '00000000-0000-4000-8000-0000000000c0', 'score', 99),
    jsonb_build_object('first_name', 'Nina', 'last_name', 'Nouvelle', 'email', 'nina@example.invalid',
                       'phone', '+33612345678', 'data_source', 'manual', 'user_id', '00000000-0000-4000-8000-0000000000c0'));
  IF NOT v_result.company_created THEN RAISE EXCEPTION 'ÉCHEC 1 : fiche non signalée comme créée'; END IF;
  SELECT user_id, name, engaged_at IS NOT NULL AS engaged, score INTO v_company FROM public.companies WHERE id = v_result.company_id;
  IF v_company.user_id <> v_a OR v_company.name <> 'Nouvelle Fiche' OR NOT v_company.engaged THEN
    RAISE EXCEPTION 'ÉCHEC 1 : fiche mal créée (%)', v_company;
  END IF;
  IF v_company.score = 99 THEN RAISE EXCEPTION 'ÉCHEC 1 : une colonne non autorisée (score) a été écrite'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.company_contacts WHERE id = v_result.contact_id AND company_id = v_result.company_id AND user_id = v_a) THEN
    RAISE EXCEPTION 'ÉCHEC 1 : personne absente ou dans le mauvais compte';
  END IF;

  -- 2. Fiche existante : la personne y est ajoutée, aucune fiche créée
  SELECT * INTO v_result FROM public.create_prospect('00000000-0000-4000-8000-0000000000b1', NULL,
    jsonb_build_object('first_name', 'Eric', 'is_decision_maker', true));
  IF v_result.company_created OR v_result.company_id <> '00000000-0000-4000-8000-0000000000b1' THEN
    RAISE EXCEPTION 'ÉCHEC 2 : fiche existante mal utilisée';
  END IF;

  -- 3. E-mail déjà pris avec une NOUVELLE fiche : erreur 23505 et RIEN n'est créé (tout ou rien)
  SELECT count(*) INTO v_count FROM public.companies WHERE user_id = v_a;
  BEGIN
    PERFORM public.create_prospect(NULL, jsonb_build_object('name', 'Fiche Fantôme'),
      jsonb_build_object('first_name', 'Doublon', 'email', 'DEJA@example.invalid'));
    RAISE EXCEPTION 'ÉCHEC 3 : e-mail déjà pris accepté';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM public.companies WHERE user_id = v_a) <> v_count
     OR EXISTS (SELECT 1 FROM public.companies WHERE name = 'Fiche Fantôme') THEN
    RAISE EXCEPTION 'ÉCHEC 3 : une fiche est restée alors que la personne a été refusée';
  END IF;

  -- 4. Fiche d'un autre compte : refusée (clé étrangère, 23503), rien de créé
  BEGIN
    PERFORM public.create_prospect('00000000-0000-4000-8000-0000000000c1', NULL, jsonb_build_object('first_name', 'Intrus'));
    RAISE EXCEPTION 'ÉCHEC 4 : personne ajoutée à la fiche d''un autre compte';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  -- 5. Ni fiche ni fiche à créer, ou les deux : refusé
  BEGIN
    PERFORM public.create_prospect(NULL, NULL, jsonb_build_object('first_name', 'X'));
    RAISE EXCEPTION 'ÉCHEC 5 : appel sans fiche accepté';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  BEGIN
    PERFORM public.create_prospect('00000000-0000-4000-8000-0000000000b1', jsonb_build_object('name', 'Y'), jsonb_build_object('first_name', 'X'));
    RAISE EXCEPTION 'ÉCHEC 5 : appel avec les deux accepté';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  -- 6. Rattacher Paula (personne seule) à une entreprise créée : contact déplacé, fiche seule supprimée
  v_new := public.attach_individual_to_new_company('00000000-0000-4000-8000-0000000000b2',
    jsonb_build_object('name', 'Entreprise de Paula', 'user_id', '00000000-0000-4000-8000-0000000000c0'));
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_new AND user_id = v_a AND kind = 'organization') THEN
    RAISE EXCEPTION 'ÉCHEC 6 : entreprise non créée dans le bon compte';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.company_contacts WHERE company_id = v_new AND first_name = 'Paula')
     OR EXISTS (SELECT 1 FROM public.companies WHERE id = '00000000-0000-4000-8000-0000000000b2') THEN
    RAISE EXCEPTION 'ÉCHEC 6 : personne non déplacée ou fiche seule restée';
  END IF;

  -- 7. Rattachement impossible (personne introuvable) : l'entreprise créée disparaît avec le reste
  SELECT count(*) INTO v_count FROM public.companies WHERE user_id = v_a;
  BEGIN
    PERFORM public.attach_individual_to_new_company('00000000-0000-4000-8000-0000000000b1',
      jsonb_build_object('name', 'Entreprise Orpheline'));
    RAISE EXCEPTION 'ÉCHEC 7 : rattachement d''une fiche qui n''est pas une personne seule accepté';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
  IF (SELECT count(*) FROM public.companies WHERE user_id = v_a) <> v_count
     OR EXISTS (SELECT 1 FROM public.companies WHERE name = 'Entreprise Orpheline') THEN
    RAISE EXCEPTION 'ÉCHEC 7 : l''entreprise créée est restée alors que le rattachement a échoué';
  END IF;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.create_prospect(uuid, jsonb, jsonb)', 'execute')
     OR has_function_privilege('anon', 'public.attach_individual_to_new_company(uuid, jsonb)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC droits : le rôle anonyme peut appeler ces fonctions';
  END IF;
END;
$$;

SELECT 'Ajout de personne : tous les tests passent' AS resultat;

ROLLBACK;
