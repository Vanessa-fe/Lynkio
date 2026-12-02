-- =====================================================================
-- Tests : règle des doublons sur un lot entier (migration 00100 : match_company_refs, match_companies)
-- =====================================================================
--
-- Complète supabase/tests/company_match.sql (critères, noms, domaines, droits), qui doit continuer à passer
-- sans modification : match_companies est réécrite au-dessus de match_company_refs, à résultats identiques.
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/company_match_batch.sql
-- Réussite : la dernière ligne affiche « Doublons (lot) : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000a0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'batch-test-a@example.invalid', '{}'::jsonb, now(), now());

INSERT INTO public.companies (id, user_id, kind, name, country, registration_id, website) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a0', 'organization', 'Dupont Bâtiment SARL', 'FR', '123456789', 'https://dupont-batiment.fr'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a0', 'organization', 'Acme', 'FR', NULL, NULL),
  ('00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-0000000000a0', 'organization', 'Theta Holding', 'FR', NULL, 'theta.fr');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a0","role":"authenticated"}', true);

DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000a0';
  v_candidates jsonb := jsonb_build_array(
    jsonb_build_object('name', 'Epsilon'),                                                   -- 0
    jsonb_build_object('name', 'Epsilon SARL'),                                              -- 1
    jsonb_build_object('name', 'Epsilon'),                                                   -- 2
    jsonb_build_object('name', 'Zeta', 'registration_id', '900000077'),                      -- 3
    jsonb_build_object('name', 'Zêta', 'registration_id', '900 000 077'),                    -- 4
    jsonb_build_object('name', 'Delta', 'registration_id', '111111111'),                     -- 5
    jsonb_build_object('name', 'Delta', 'registration_id', '222222222'),                     -- 6
    jsonb_build_object('name', 'Theta Group', 'registration_id', '900000099', 'website', 'theta.fr'), -- 7
    jsonb_build_object('name', 'Theta Group'),                                               -- 8
    jsonb_build_object('name', 'ACME'),                                                      -- 9
    jsonb_build_object('name', 'Acme SAS', 'registration_id', '333333333'),                  -- 10
    jsonb_build_object('name', 'Dupont Batiment', 'website', 'https://dupont-batiment.fr')   -- 11
  );
  v_got jsonb;
  v_expected jsonb;
BEGIN
  -- Toutes les références, dans l'ordre de préférence : « préférence:critère:cible »
  -- (cible : deux derniers caractères de la fiche, ou L + index du candidat plus haut)
  SELECT COALESCE(jsonb_object_agg(candidate_index::text, refs), '{}'::jsonb) INTO v_got
    FROM (
      SELECT candidate_index,
             jsonb_agg(preference || ':' || matched_by || ':' ||
                       COALESCE(right(company_id::text, 2), 'L' || earlier_index) ORDER BY preference) AS refs
        FROM public.match_company_refs(v_a, v_candidates)
       GROUP BY candidate_index
    ) t;

  v_expected := jsonb_build_object(
    -- 0 : premier du lot, aucune fiche
    '1', jsonb_build_array('1:name:L0'),                 -- même nom que la ligne 0, forme juridique en plus
    '2', jsonb_build_array('1:name:L0', '2:name:L1'),    -- deux lignes plus haut : la plus ancienne d'abord
    -- 3 : aucune fiche, aucune ligne avant
    '4', jsonb_build_array('1:registration:L3'),         -- même SIREN (espaces) : le critère le plus sûr de la paire
    -- 5 : rien ; 6 : SIREN différent de la ligne 5 → pas de rapprochement par le nom
    '7', jsonb_build_array('1:domain:a7'),               -- même site que la fiche Theta Holding
    '8', jsonb_build_array('1:name:L7'),                 -- même nom que la ligne 7 (qui, elle, a rejoint Theta Holding)
    '9', jsonb_build_array('1:name:a2'),                 -- fiche Acme (sans SIREN)
    '10', jsonb_build_array('1:name:a2', '2:name:L9'),   -- à critère égal, une fiche passe avant une ligne
    '11', jsonb_build_array('1:domain:a1')               -- même site ; le nom ne compte pas (sites présents des deux côtés)
  );

  IF v_got <> v_expected THEN
    RAISE EXCEPTION 'ÉCHEC références du lot : obtenu %, attendu %', v_got, v_expected;
  END IF;

  -- match_companies : la meilleure FICHE seulement, jamais une ligne du lot
  SELECT COALESCE(jsonb_object_agg(candidate_index::text, matched_by || ':' || right(company_id::text, 2)), '{}'::jsonb)
    INTO v_got
    FROM public.match_companies(v_a, v_candidates);
  v_expected := jsonb_build_object('7', 'domain:a7', '9', 'name:a2', '10', 'name:a2', '11', 'domain:a1');
  IF v_got <> v_expected THEN
    RAISE EXCEPTION 'ÉCHEC match_companies : obtenu %, attendu %', v_got, v_expected;
  END IF;

  -- Piège NULL : sans fiche à exclure, les lignes du lot restent des références
  IF NOT EXISTS (
    SELECT 1 FROM public.match_company_refs(v_a, jsonb_build_array(
      jsonb_build_object('name', 'Omega'), jsonb_build_object('name', 'Omega', 'exclude_id', NULL)))
     WHERE candidate_index = 1 AND earlier_index = 0
  ) THEN
    RAISE EXCEPTION 'ÉCHEC exclusion : une ligne du lot a été écartée alors qu''aucune fiche n''était à exclure';
  END IF;

  -- Fiche exclue (modification) : la fiche disparaît, pas les lignes du lot
  IF EXISTS (
    SELECT 1 FROM public.match_company_refs(v_a, jsonb_build_array(
      jsonb_build_object('name', 'Acme', 'exclude_id', '00000000-0000-4000-8000-0000000000a2')))
  ) THEN
    RAISE EXCEPTION 'ÉCHEC exclusion : la fiche exclue est revenue';
  END IF;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.match_company_refs(uuid, jsonb)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC droits : anon peut appeler match_company_refs';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.match_companies(uuid, jsonb)', 'execute')
     OR has_function_privilege('anon', 'public.match_companies(uuid, jsonb)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC droits : les droits de match_companies ont changé';
  END IF;
END;
$$;

SELECT 'Doublons (lot) : tous les tests passent' AS resultat;

ROLLBACK;
