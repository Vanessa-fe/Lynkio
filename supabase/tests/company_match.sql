-- =====================================================================
-- Tests : règle unique des doublons (migration 00099 : website_domain_of, company_name_key, match_companies)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK) : deux comptes fictifs sont créés, testés
-- puis effacés avec la transaction. Rien ne reste en base, même en cas d'échec.
--
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/company_match.sql
-- Réussite : la dernière ligne affiche « Doublons : tous les tests passent ».
-- Échec : une erreur « ÉCHEC … » nomme le test, et la transaction est annulée.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Nom comparable et domaine (fonctions pures)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_case record;
  v_got text;
BEGIN
  FOR v_case IN
    SELECT * FROM (VALUES
      ('Dupont SARL', 'dupont'),
      ('SARL Dupont', 'dupont'),
      ('DUPONT S.A.R.L.', 'dupont'),
      ('Dupont Sàrl', 'dupont'),
      ('Dupont SAS', 'dupont'),
      ('Dupont S.A.S.U.', 'dupont'),
      ('Dupont EURL', 'dupont'),
      ('Boulangerie Lefèvre SAS', 'boulangerie lefevre'),
      -- Belgique
      ('Atelier Dupont SRL', 'atelier dupont'),
      ('Dupont SPRL', 'dupont'),
      ('Dupont BV', 'dupont'),
      ('Dupont BVBA', 'dupont'),
      ('Dupont NV', 'dupont'),
      ('Dupont ASBL', 'dupont'),
      ('Dupont SComm', 'dupont'),
      ('Dupont Comm.V', 'dupont'),
      -- Accents, ligatures, ponctuation, espaces
      ('Café Œnologie', 'cafe oenologie'),
      ('L’Atelier  de Jean-Pierre', 'l atelier de jean pierre'),
      ('Dupont & Fils', 'dupont fils'),
      ('  Studio   Lumière ', 'studio lumiere'),
      -- Une forme juridique n'est retirée qu'en mot entier
      ('Sasha Design', 'sasha design'),
      ('Nvidia', 'nvidia'),
      ('Sarlat Immobilier', 'sarlat immobilier')
    ) AS t(input, expected)
  LOOP
    v_got := public.company_name_key(v_case.input);
    IF v_got IS DISTINCT FROM v_case.expected THEN
      RAISE EXCEPTION 'ÉCHEC nom comparable : « % » donne « % », attendu « % »', v_case.input, v_got, v_case.expected;
    END IF;
  END LOOP;

  -- Rien ne reste : pas de rapprochement par le nom
  IF public.company_name_key('SARL') IS NOT NULL OR public.company_name_key('') IS NOT NULL
     OR public.company_name_key(NULL) IS NOT NULL OR public.company_name_key(' — ') IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC nom comparable : un nom vide ou réduit à une forme juridique doit donner NULL';
  END IF;

  FOR v_case IN
    SELECT * FROM (VALUES
      ('https://www.Dupont.fr/contact', 'dupont.fr'),
      ('dupont.fr', 'dupont.fr'),
      (' HTTP://WWW.dupont.fr:8080/', 'dupont.fr'),
      ('https://boutique.dupont.fr?ref=x', 'boutique.dupont.fr')
    ) AS t(input, expected)
  LOOP
    v_got := public.website_domain_of(v_case.input);
    IF v_got IS DISTINCT FROM v_case.expected THEN
      RAISE EXCEPTION 'ÉCHEC domaine : « % » donne « % », attendu « % »', v_case.input, v_got, v_case.expected;
    END IF;
  END LOOP;
  IF public.website_domain_of('') IS NOT NULL OR public.website_domain_of(NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC domaine : un site vide doit donner NULL';
  END IF;

  -- La colonne générée companies.website_domain est calculée par la même fonction
  IF NOT EXISTS (
    SELECT 1 FROM pg_attrdef d
      JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid = 'public.companies'::regclass AND a.attname = 'website_domain'
       AND pg_get_expr(d.adbin, d.adrelid) LIKE '%website_domain_of%'
  ) THEN
    RAISE EXCEPTION 'ÉCHEC domaine : companies.website_domain n''utilise pas website_domain_of()';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- 2. Deux comptes fictifs et leurs fiches
-- ---------------------------------------------------------------------
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'match-test-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000f0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'match-test-b@example.invalid', '{}'::jsonb, now(), now());

INSERT INTO public.companies (id, user_id, kind, name, country, registration_id, website) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Dupont Bâtiment SARL', 'FR', '123456789', 'https://dupont-batiment.fr'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Acme', 'FR', NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Martin Conseil', 'FR', '987654321', NULL),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Studio Lumière', 'FR', NULL, 'studio-lumiere.fr'),
  ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-0000000000e0', 'individual', 'Jean Martin', 'FR', NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Atelier Belge SRL', 'BE', '0123456749', NULL),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f0', 'organization', 'Concurrent SAS', 'FR', '555555555', 'concurrent.fr');

-- ---------------------------------------------------------------------
-- 3. Rapprochements, avec les droits du site (compte A)
-- ---------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e0","role":"authenticated"}', true);

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000e0';
  v_b CONSTANT uuid := '00000000-0000-4000-8000-0000000000f0';
  v_got jsonb;
  v_expected jsonb;
BEGIN
  SELECT COALESCE(jsonb_object_agg(candidate_index::text, matched_by || ':' || right(company_id::text, 2)), '{}'::jsonb)
    INTO v_got
    FROM public.match_companies(v_a, jsonb_build_array(
      jsonb_build_object('registration_id', '123 456 789'),                                   -- 0
      jsonb_build_object('website', 'https://www.dupont-batiment.fr/contact'),                -- 1
      jsonb_build_object('name', 'ACME SAS'),                                                 -- 2
      jsonb_build_object('name', 'Acme', 'registration_id', '111222333'),                     -- 3
      jsonb_build_object('name', 'Martin Conseil', 'registration_id', '111222333'),           -- 4
      jsonb_build_object('name', 'Studio Lumiere', 'website', 'autre-site.fr'),               -- 5
      jsonb_build_object('name', 'Jean Martin'),                                              -- 6
      jsonb_build_object('registration_id', '555555555'),                                     -- 7
      jsonb_build_object('name', 'Dupont Bâtiment', 'website', 'dupont-batiment.fr'),         -- 8
      jsonb_build_object('registration_id', '0123456749', 'country', 'BE'),                   -- 9
      jsonb_build_object('registration_id', '0123456749'),                                    -- 10
      jsonb_build_object('name', 'Atelier Belge', 'country', 'FR'),                           -- 11
      jsonb_build_object('name', 'Atelier Belge'),                                            -- 12
      jsonb_build_object('name', 'Acme', 'exclude_id', '00000000-0000-4000-8000-0000000000e2'), -- 13
      '{}'::jsonb,                                                                            -- 14
      jsonb_build_object('name', 'SARL'),                                                     -- 15
      jsonb_build_object('name', 'Studio Lumiere', 'registration_id', '444555666')            -- 16
    ));

  v_expected := jsonb_build_object(
    '0', 'registration:e1',  -- même SIREN, saisi avec des espaces
    '1', 'domain:e1',        -- même site, écrit autrement
    '2', 'name:e2',          -- même nom, forme juridique en plus
    '3', 'name:e2',          -- la fiche n'a pas de SIREN : pas de contradiction
    -- 4 : SIREN différents → aucun rapprochement par le nom
    -- 5 : sites différents → aucun rapprochement par le nom
    -- 6 : une personne seule n'est pas une entreprise homonyme
    -- 7 : la fiche d'un autre compte reste invisible
    '8', 'domain:e1',        -- le site l'emporte sur le nom
    '9', 'registration:e6',  -- numéro belge, dans le bon pays
    -- 10 : même numéro, mais pays par défaut (FR) → pas la fiche belge
    -- 11 : pays différents → aucun rapprochement par le nom
    '12', 'name:e6',         -- pays inconnu : le nom suffit
    -- 13 : la fiche elle-même est exclue (modification)
    -- 14 : candidat vide ; 15 : nom réduit à une forme juridique
    '16', 'name:e4'          -- la fiche a un site, le candidat non : pas de contradiction
  );

  IF v_got <> v_expected THEN
    RAISE EXCEPTION 'ÉCHEC rapprochements : obtenu %, attendu %', v_got, v_expected;
  END IF;

  -- Isolation : demander les fiches de B depuis le compte A ne renvoie rien (RLS)
  IF EXISTS (SELECT 1 FROM public.match_companies(v_b, jsonb_build_array(jsonb_build_object('registration_id', '555555555')))) THEN
    RAISE EXCEPTION 'ÉCHEC isolation : A voit une fiche de B';
  END IF;

  -- Entrée invalide : pas de tableau → aucun résultat, aucune erreur
  IF EXISTS (SELECT 1 FROM public.match_companies(v_a, '{"name":"Acme"}'::jsonb))
     OR EXISTS (SELECT 1 FROM public.match_companies(v_a, NULL)) THEN
    RAISE EXCEPTION 'ÉCHEC entrée : un objet ou NULL doit donner zéro résultat';
  END IF;

  -- La colonne recalculée garde son index unique : même site écrit autrement → refusé
  BEGIN
    INSERT INTO public.companies (user_id, name, website) VALUES (v_a, 'Doublon', 'HTTP://WWW.Dupont-Batiment.fr/accueil');
    RAISE EXCEPTION 'ÉCHEC index : doublon de site accepté';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END;
$$;

-- ---------------------------------------------------------------------
-- 4. Sans RLS (comme la recherche de Sophie, en service_role) : p_user_id filtre le compte
-- ---------------------------------------------------------------------
RESET ROLE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.match_companies('00000000-0000-4000-8000-0000000000e0',
               jsonb_build_array(jsonb_build_object('registration_id', '555555555')))) THEN
    RAISE EXCEPTION 'ÉCHEC service : la fiche de B est reconnue pour A';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.match_companies('00000000-0000-4000-8000-0000000000f0',
                   jsonb_build_array(jsonb_build_object('registration_id', '555555555')))) THEN
    RAISE EXCEPTION 'ÉCHEC service : la fiche de B n''est pas reconnue pour B';
  END IF;
END;
$$;

-- Le rôle anonyme ne peut pas appeler la fonction
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.match_companies(uuid, jsonb)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC droits : anon peut appeler match_companies';
  END IF;
END;
$$;

SELECT 'Doublons : tous les tests passent' AS resultat;

ROLLBACK;
