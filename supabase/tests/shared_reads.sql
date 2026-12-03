-- =====================================================================
-- Tests : lectures partagées (migrations 00105 : fuseau du compte, reminders_open, search_prospects ;
-- 00106 : days_until)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK).
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/shared_reads.sql
-- Réussite : la dernière ligne affiche « Lectures partagées : tous les tests passent ».

BEGIN;

-- Trois comptes : A à Paris (fuseau par défaut), B (un autre compte), M à Montréal
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'lecture-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000f0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'lecture-b@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000a0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'lecture-m@example.invalid', '{}'::jsonb, now(), now());

-- Profils (créés par handle_new_user, sinon ici)
INSERT INTO public.user_profiles (id) VALUES
  ('00000000-0000-4000-8000-0000000000e0'), ('00000000-0000-4000-8000-0000000000f0'), ('00000000-0000-4000-8000-0000000000a0')
ON CONFLICT (id) DO NOTHING;
UPDATE public.user_profiles SET timezone = 'America/Montreal' WHERE id = '00000000-0000-4000-8000-0000000000a0';

-- ---------------------------------------------------------------------------------------------------------
-- Fuseau du compte
-- ---------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT (public.is_valid_timezone('Europe/Paris') AND public.is_valid_timezone('America/Montreal')
          AND public.is_valid_timezone('Indian/Reunion') AND public.is_valid_timezone('UTC')
          AND public.is_valid_timezone('America/Argentina/Buenos_Aires')) THEN
    RAISE EXCEPTION 'ÉCHEC fuseau : un fuseau reconnu est refusé';
  END IF;
  IF public.is_valid_timezone('Mars/Olympus') OR public.is_valid_timezone('UTC+3') OR public.is_valid_timezone('EST5EDT')
     OR public.is_valid_timezone('') OR public.is_valid_timezone(NULL) OR public.is_valid_timezone('Europe/Paris; drop') THEN
    RAISE EXCEPTION 'ÉCHEC fuseau : un fuseau inconnu est accepté';
  END IF;
  IF (SELECT timezone FROM public.user_profiles WHERE id = '00000000-0000-4000-8000-0000000000e0') <> 'Europe/Paris' THEN
    RAISE EXCEPTION 'ÉCHEC fuseau : le défaut n''est pas Europe/Paris';
  END IF;
  BEGIN
    UPDATE public.user_profiles SET timezone = 'Mars/Olympus' WHERE id = '00000000-0000-4000-8000-0000000000e0';
    RAISE EXCEPTION 'ÉCHEC fuseau : profil enregistré avec un fuseau inconnu';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Données de A (et de B, M)
-- ---------------------------------------------------------------------------------------------------------
INSERT INTO public.pipeline_stages (id, user_id, name, color, kind, "order") VALUES
  ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-0000000000e0', 'Test en cours', '#999999', 'open', 90),
  ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-0000000000e0', 'Test signé', '#999999', 'won', 91);

INSERT INTO public.companies (id, user_id, kind, name, website, registration_id, stage_id, engaged_at, last_interaction_at) VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Atelier Dupont SARL', 'https://www.exemple.fr', NULL, '00000000-0000-4000-8000-0000000000e8', now(), now() - interval '2 days'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Atelier Dupont et Fils', NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Les Éclaireurs Pâtissiers', NULL, '842360216', NULL, NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Studio Lumière', NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Garage Martin', NULL, NULL, '00000000-0000-4000-8000-0000000000e8', now(), NULL),
  ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Boulangerie Martin', NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Client Signé', NULL, NULL, '00000000-0000-4000-8000-0000000000e9', now(), NULL),
  ('00000000-0000-4000-8000-0000000000ea', '00000000-0000-4000-8000-0000000000e0', 'organization', 'Fiche sans étape', NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f0', 'organization', 'Atelier Dupont SARL', NULL, NULL, NULL, NULL, NULL);

-- 55 fiches de plus pour A (limite à 50)
INSERT INTO public.companies (user_id, kind, name)
SELECT '00000000-0000-4000-8000-0000000000e0', 'organization', 'Fiche du lot ' || n FROM generate_series(1, 55) n;

INSERT INTO public.company_contacts (user_id, company_id, first_name, last_name, email) VALUES
  ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-4000-8000-0000000000e4', 'Jeanne', 'Dupont', 'jeanne@lumiere-studio.fr');

-- Relances de A (Paris), autour d'aujourd'hui à l'heure de Paris
DO $$
DECLARE
  v_a CONSTANT uuid := '00000000-0000-4000-8000-0000000000e0';
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  INSERT INTO public.reminders (id, user_id, company_id, title, due_at, completed_at) VALUES
    ('00000000-0000-4000-8000-0000000000b1', v_a, '00000000-0000-4000-8000-0000000000e1', 'V1 aujourd''hui', (v_today + time '10:00') AT TIME ZONE 'Europe/Paris', NULL),
    ('00000000-0000-4000-8000-0000000000b2', v_a, '00000000-0000-4000-8000-0000000000e1', 'V2 hier', (v_today - 1 + time '10:00') AT TIME ZONE 'Europe/Paris', NULL),
    ('00000000-0000-4000-8000-0000000000b3', v_a, '00000000-0000-4000-8000-0000000000e1', 'V3 demain', (v_today + 1 + time '10:00') AT TIME ZONE 'Europe/Paris', NULL),
    ('00000000-0000-4000-8000-0000000000b4', v_a, NULL, 'V4 ce soir 23 h 30', (v_today + time '23:30') AT TIME ZONE 'Europe/Paris', NULL),
    ('00000000-0000-4000-8000-0000000000b5', v_a, NULL, 'V4 demain 0 h 30', (v_today + 1 + time '00:30') AT TIME ZONE 'Europe/Paris', NULL),
    ('00000000-0000-4000-8000-0000000000b6', v_a, NULL, 'V5 été', timestamptz '2026-07-01 23:30:00+02', NULL),
    ('00000000-0000-4000-8000-0000000000b7', v_a, NULL, 'V6 terminée', now(), now()),
    ('00000000-0000-4000-8000-0000000000b9', v_a, NULL, 'J1 dans 7 jours', (v_today + 7 + time '10:00') AT TIME ZONE 'Europe/Paris', NULL);
END;
$$;

-- Relances de M (Montréal) et de B
DO $$
DECLARE
  v_mtl_today date := (now() AT TIME ZONE 'America/Montreal')::date;
BEGIN
  INSERT INTO public.reminders (id, user_id, title, due_at) VALUES
    -- Ce soir 23 h 30 à Montréal = demain 5 h 30 à Paris
    ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a0', 'V9 ce soir à Montréal', (v_mtl_today + time '23:30') AT TIME ZONE 'America/Montreal'),
    ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000a0', 'V9 demain à Montréal', (v_mtl_today + 1 + time '08:00') AT TIME ZONE 'America/Montreal'),
    -- Même instant que c1, chez A (Paris)
    ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000e0', 'V9 même instant à Paris', (v_mtl_today + time '23:30') AT TIME ZONE 'America/Montreal'),
    ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000f0', 'Relance de B', now());
END;
$$;

SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Relances ouvertes, vues par A (Paris)
-- ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e0","role":"authenticated"}', true);

DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  v record;
BEGIN
  SELECT * INTO v FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b1';
  IF v.due_on <> v_today OR NOT v.is_due OR v.is_overdue OR v.company_name <> 'Atelier Dupont SARL' THEN
    RAISE EXCEPTION 'ÉCHEC V1 : relance d''aujourd''hui mal lue (%)', v;
  END IF;
  SELECT * INTO v FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b2';
  IF NOT v.is_due OR NOT v.is_overdue THEN RAISE EXCEPTION 'ÉCHEC V2 : relance d''hier ni due ni en retard (%)', v; END IF;
  SELECT * INTO v FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b3';
  IF v.is_due OR v.due_on <> v_today + 1 THEN RAISE EXCEPTION 'ÉCHEC V3 : relance de demain déjà due (%)', v; END IF;

  -- V4 : autour de minuit, à l'heure de Paris (et non UTC)
  IF (SELECT due_on FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b4') <> v_today
     OR NOT (SELECT is_due FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b4') THEN
    RAISE EXCEPTION 'ÉCHEC V4 : 23 h 30 à Paris ne compte pas pour aujourd''hui';
  END IF;
  IF (SELECT due_on FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b5') <> v_today + 1
     OR (SELECT is_due FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b5') THEN
    RAISE EXCEPTION 'ÉCHEC V4 : 0 h 30 demain à Paris compte pour aujourd''hui';
  END IF;

  -- V5 : heure d'été (UTC+2)
  IF (SELECT due_on FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b6') <> date '2026-07-01' THEN
    RAISE EXCEPTION 'ÉCHEC V5 : 1er juillet 23 h 30 à Paris lu comme un autre jour';
  END IF;

  -- V6 : terminée, absente ; V7 : sans fiche, présente
  IF EXISTS (SELECT 1 FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b7') THEN
    RAISE EXCEPTION 'ÉCHEC V6 : relance terminée dans la vue';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b4' AND company_id IS NULL AND company_name IS NULL) THEN
    RAISE EXCEPTION 'ÉCHEC V7 : relance sans fiche absente';
  END IF;

  -- J1 (00106) : jours restants, dans le fuseau du compte ; « du jour » et « en retard » s'en déduisent
  IF (SELECT array_agg(days_until ORDER BY title) FROM public.reminders_open
       WHERE id IN ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2',
                    '00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b4',
                    '00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000b9'))
     IS DISTINCT FROM ARRAY[7, 0, -1, 1, 0, 1] THEN
    RAISE EXCEPTION 'ÉCHEC J1 : jours restants (J1 dans 7 jours, V1, V2, V3, V4 ce soir, V4 demain 0 h 30) : %',
      (SELECT array_agg(title || '=' || days_until ORDER BY title) FROM public.reminders_open);
  END IF;
  IF EXISTS (SELECT 1 FROM public.reminders_open
              WHERE days_until <> due_on - v_today OR is_due <> (days_until <= 0) OR is_overdue <> (days_until < 0)) THEN
    RAISE EXCEPTION 'ÉCHEC J1 : days_until, is_due et is_overdue ne disent pas la même chose';
  END IF;

  -- V8 : A ne voit ni les relances de B ni celles de M
  IF EXISTS (SELECT 1 FROM public.reminders_open WHERE user_id <> '00000000-0000-4000-8000-0000000000e0') THEN
    RAISE EXCEPTION 'ÉCHEC V8 : A voit les relances d''un autre compte';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- V9 : Montréal. Même instant (ce soir 23 h 30 à Montréal) : aujourd'hui pour M, demain pour A
-- ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a0","role":"authenticated"}', true);

DO $$
DECLARE
  v_mtl_today date := (now() AT TIME ZONE 'America/Montreal')::date;
  v record;
BEGIN
  SELECT * INTO v FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000c1';
  IF v.timezone <> 'America/Montreal' OR v.due_on <> v_mtl_today OR NOT v.is_due OR v.is_overdue THEN
    RAISE EXCEPTION 'ÉCHEC V9 : relance de ce soir à Montréal pas due pour M (%)', v;
  END IF;
  SELECT * INTO v FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000c2';
  IF v.is_due OR v.due_on <> v_mtl_today + 1 THEN RAISE EXCEPTION 'ÉCHEC V9 : relance de demain à Montréal déjà due pour M (%)', v; END IF;
  IF (SELECT days_until FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000c1') <> 0
     OR (SELECT days_until FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000c2') <> 1 THEN
    RAISE EXCEPTION 'ÉCHEC J1 : jours restants à Montréal (0 ce soir, 1 demain)';
  END IF;
  IF (SELECT count(*) FROM public.reminders_open) <> 2 THEN RAISE EXCEPTION 'ÉCHEC V9 : M voit d''autres relances que les siennes'; END IF;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e0","role":"authenticated"}', true);

DO $$
DECLARE
  v_mtl_today date := (now() AT TIME ZONE 'America/Montreal')::date;
BEGIN
  IF (SELECT due_on FROM public.reminders_open WHERE id = '00000000-0000-4000-8000-0000000000b8') <> v_mtl_today + 1 THEN
    RAISE EXCEPTION 'ÉCHEC V9 : à Paris, ce soir 23 h 30 à Montréal devrait tomber le lendemain';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Recherche de prospects, par A
-- ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  v record;
  v_names text[];
BEGIN
  -- S1 / S10 : accents, ponctuation, forme juridique ; nom identique avant « commence par »
  SELECT array_agg(name ORDER BY ordinality) INTO v_names FROM public.search_prospects('ATELIER-DUPONT') WITH ORDINALITY;
  IF v_names[1] <> 'Atelier Dupont SARL' OR v_names[2] <> 'Atelier Dupont et Fils' THEN
    RAISE EXCEPTION 'ÉCHEC S1/S10 : classement « atelier dupont » (%)', v_names;
  END IF;
  SELECT * INTO v FROM public.search_prospects('atelier dupont') LIMIT 1;
  IF v.matched_on <> 'name' OR v.stage_kind <> 'open' OR v.next_reminder_on <> v_today - 1 THEN
    RAISE EXCEPTION 'ÉCHEC S1 : fiche, étape ou prochaine relance (%)', v;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_prospects('eclaireurs') WHERE name = 'Les Éclaireurs Pâtissiers') THEN
    RAISE EXCEPTION 'ÉCHEC S1 : « eclaireurs » ne retrouve pas « Les Éclaireurs Pâtissiers »';
  END IF;

  -- S2 : par une personne, après les noms de fiche
  SELECT array_agg(name ORDER BY ordinality) INTO v_names FROM public.search_prospects('dupont') WITH ORDINALITY;
  IF v_names[array_length(v_names, 1)] <> 'Studio Lumière' THEN
    RAISE EXCEPTION 'ÉCHEC S2 : la fiche trouvée par sa personne doit venir après les noms (%)', v_names;
  END IF;
  SELECT * INTO v FROM public.search_prospects('dupont') WHERE name = 'Studio Lumière';
  IF v.matched_on <> 'contact' OR v.matched_contact <> 'Jeanne Dupont' THEN
    RAISE EXCEPTION 'ÉCHEC S2 : personne reconnue (%)', v;
  END IF;

  -- S3 : site, e-mail
  SELECT * INTO v FROM public.search_prospects('exemple.fr');
  IF v.name <> 'Atelier Dupont SARL' OR v.matched_on <> 'website' THEN RAISE EXCEPTION 'ÉCHEC S3 : site (%)', v; END IF;
  SELECT * INTO v FROM public.search_prospects('lumiere-studio.fr');
  IF v.name <> 'Studio Lumière' OR v.matched_on <> 'contact' THEN RAISE EXCEPTION 'ÉCHEC S3 : e-mail (%)', v; END IF;

  -- S4 : SIREN avec espaces
  SELECT * INTO v FROM public.search_prospects('842 360 216');
  IF v.name <> 'Les Éclaireurs Pâtissiers' OR v.matched_on <> 'registration' THEN RAISE EXCEPTION 'ÉCHEC S4 : SIREN (%)', v; END IF;

  -- S5 : jokers et formes juridiques seules : rien, jamais toute la base
  IF EXISTS (SELECT 1 FROM public.search_prospects('%')) OR EXISTS (SELECT 1 FROM public.search_prospects('_'))
     OR EXISTS (SELECT 1 FROM public.search_prospects('SAS')) OR EXISTS (SELECT 1 FROM public.search_prospects('a')) THEN
    RAISE EXCEPTION 'ÉCHEC S5 : un texte sans contenu utile renvoie des fiches';
  END IF;

  -- S6 : natures d'étape
  SELECT array_agg(name) INTO v_names FROM public.search_prospects('', ARRAY['won']);
  IF v_names IS DISTINCT FROM ARRAY['Client Signé'] THEN RAISE EXCEPTION 'ÉCHEC S6 : filtre « won » (%)', v_names; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.search_prospects('fiche sans etape')) THEN
    RAISE EXCEPTION 'ÉCHEC S6 : sans filtre, une fiche sans étape doit être trouvée';
  END IF;
  IF EXISTS (SELECT 1 FROM public.search_prospects('fiche sans etape', ARRAY['open'])) THEN
    RAISE EXCEPTION 'ÉCHEC S6 : avec un filtre, une fiche sans étape ne doit pas être trouvée';
  END IF;

  -- S7 : limite par défaut 10, ramenée entre 1 et 50
  IF (SELECT count(*) FROM public.search_prospects('')) <> 10
     OR (SELECT count(*) FROM public.search_prospects('', NULL, 0)) <> 1
     OR (SELECT count(*) FROM public.search_prospects('', NULL, -5)) <> 1
     OR (SELECT count(*) FROM public.search_prospects('', NULL, 500)) <> 50 THEN
    RAISE EXCEPTION 'ÉCHEC S7 : limite non respectée';
  END IF;

  -- S8 : texte vide : la liste, fiches en démarche d'abord, la plus récemment active en tête
  SELECT * INTO v FROM public.search_prospects(NULL);
  IF v.name <> 'Atelier Dupont SARL' OR v.engaged_at IS NULL OR v.matched_on IS NOT NULL THEN
    RAISE EXCEPTION 'ÉCHEC S8 : liste (%)', v;
  END IF;

  -- S10 : à rang égal, la fiche en démarche avant la découverte
  SELECT array_agg(name ORDER BY ordinality) INTO v_names FROM public.search_prospects('martin') WITH ORDINALITY;
  IF v_names IS DISTINCT FROM ARRAY['Garage Martin', 'Boulangerie Martin'] THEN
    RAISE EXCEPTION 'ÉCHEC S10 : en démarche avant découverte (%)', v_names;
  END IF;
END;
$$;

-- S9 : B ne retrouve que sa propre fiche
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f0","role":"authenticated"}', true);

DO $$
BEGIN
  IF (SELECT array_agg(company_id) FROM public.search_prospects('atelier dupont'))
       IS DISTINCT FROM ARRAY['00000000-0000-4000-8000-0000000000f1'::uuid] THEN
    RAISE EXCEPTION 'ÉCHEC S9 : B retrouve les fiches de A';
  END IF;
  IF (SELECT count(*) FROM public.reminders_open) <> 1 THEN RAISE EXCEPTION 'ÉCHEC V8 : B voit les relances d''un autre compte'; END IF;
END;
$$;

RESET ROLE;

-- V8 / S9 : aucun droit pour un visiteur non connecté
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.reminders_open', 'select')
     OR has_function_privilege('anon', 'public.search_prospects(text, text[], integer)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC droits : un visiteur non connecté peut lire les relances ou chercher des fiches';
  END IF;
  IF has_table_privilege('authenticated', 'public.reminders_open', 'insert')
     OR has_table_privilege('authenticated', 'public.reminders_open', 'delete') THEN
    RAISE EXCEPTION 'ÉCHEC droits : la vue des relances est modifiable';
  END IF;
END;
$$;

SELECT 'Lectures partagées : tous les tests passent' AS resultat;

ROLLBACK;
