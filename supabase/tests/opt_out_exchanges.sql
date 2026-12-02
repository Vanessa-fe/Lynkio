-- =====================================================================
-- Tests : opposition RGPD et échanges sortants (migration 00098, trigger refuse_exchange_after_opt_out)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK) : un compte fictif est créé, testé puis
-- effacé avec la transaction. Rien ne reste en base, même en cas d'échec.
--
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/opt_out_exchanges.sql
-- Réussite : la dernière ligne affiche « Opposition : tous les tests passent ».
-- Échec : une erreur « ÉCHEC … » nomme le test, et la transaction est annulée.

BEGIN;

-- Compte fictif (le déclencheur d'inscription crée son profil et ses étapes)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-0000000000c0', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'opt-out-test@example.invalid', '{}'::jsonb, now(), now());

INSERT INTO public.companies (id, user_id, name)
VALUES ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c0', 'Test opposition');

-- Opposée il y a 10 jours ; l'autre personne n'est pas opposée
INSERT INTO public.company_contacts (id, user_id, company_id, first_name, opted_out_at) VALUES
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-0000000000c1', 'Opposée', now() - interval '10 days'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-0000000000c1', 'Joignable', NULL);

-- Historique d'avant l'opposition : un e-mail envoyé et un brouillon WhatsApp jamais envoyé
INSERT INTO public.company_interactions (id, user_id, company_id, contact_id, type, direction, status, subject, occurred_at) VALUES
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-0000000000c1',
   '00000000-0000-4000-8000-0000000000c2', 'email', 'outgoing', 'done', 'Premier contact', now() - interval '20 days'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-0000000000c1',
   '00000000-0000-4000-8000-0000000000c2', 'whatsapp', 'outgoing', 'draft', NULL, now() - interval '15 days');

-- ---------------------------------------------------------------------
-- Connecté en tant que ce compte (les droits du site, RLS comprise)
-- ---------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c0","role":"authenticated"}', true);

DO $$
DECLARE
  v_user CONSTANT uuid := '00000000-0000-4000-8000-0000000000c0';
  v_company CONSTANT uuid := '00000000-0000-4000-8000-0000000000c1';
  v_opposed CONSTANT uuid := '00000000-0000-4000-8000-0000000000c2';
  v_reachable CONSTANT uuid := '00000000-0000-4000-8000-0000000000c3';
  v_message text;
  v_type text;
BEGIN
  -- 1. Refusé, pour chaque type de prise de contact : sortant, daté d'aujourd'hui, vers la personne opposée
  FOREACH v_type IN ARRAY ARRAY['email', 'linkedin_message', 'whatsapp', 'call', 'meeting'] LOOP
    BEGIN
      INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at)
      VALUES (v_user, v_company, v_opposed, v_type, 'outgoing', 'done', now());
      RAISE EXCEPTION 'ÉCHEC 1 : % sortant accepté après l''opposition', v_type;
    EXCEPTION WHEN SQLSTATE 'FLOPT' THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message <> 'Cette personne ne souhaite plus être contactée' THEN
        RAISE EXCEPTION 'ÉCHEC 1 : message inattendu « % »', v_message;
      END IF;
    END;
  END LOOP;

  -- 2. Refusé aussi : un brouillon préparé après l'opposition
  BEGIN
    INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at)
    VALUES (v_user, v_company, v_opposed, 'email', 'outgoing', 'draft', now());
    RAISE EXCEPTION 'ÉCHEC 2 : brouillon sortant accepté après l''opposition';
  EXCEPTION WHEN SQLSTATE 'FLOPT' THEN NULL;
  END;

  -- 3. Accepté : sortant daté d'avant l'opposition (historique, par exemple un import)
  INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at)
  VALUES (v_user, v_company, v_opposed, 'call', 'outgoing', 'done', now() - interval '12 days');

  -- 4. Accepté : entrant (la personne a le droit d'écrire)
  INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at)
  VALUES (v_user, v_company, v_opposed, 'email', 'incoming', 'done', now());

  -- 5. Acceptés : une note et un événement de suivi ne contactent personne, même marqués « sortant »
  INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, content, occurred_at)
  VALUES (v_user, v_company, v_opposed, 'note', 'outgoing', 'done', 'Note interne', now());
  INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, subject, occurred_at)
  VALUES (v_user, v_company, v_opposed, 'system_event', 'outgoing', 'done', 'Événement', now());

  -- 6. Accepté : sortant vers une personne non opposée
  INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at)
  VALUES (v_user, v_company, v_reachable, 'email', 'outgoing', 'done', now());

  -- 7. Accepté : sortant sans personne (échange avec l'entreprise)
  INSERT INTO public.company_interactions (user_id, company_id, type, direction, status, occurred_at)
  VALUES (v_user, v_company, 'email', 'outgoing', 'done', now());

  -- 8. Accepté : corriger le texte d'anciennes lignes (e-mail envoyé, brouillon)
  UPDATE public.company_interactions SET subject = 'Premier contact (corrigé)' WHERE id = '00000000-0000-4000-8000-0000000000d1';
  IF NOT FOUND THEN RAISE EXCEPTION 'ÉCHEC 8 : correction de l''ancien e-mail impossible'; END IF;
  UPDATE public.company_interactions SET content = 'Texte retouché' WHERE id = '00000000-0000-4000-8000-0000000000d2';
  IF NOT FOUND THEN RAISE EXCEPTION 'ÉCHEC 8 : correction de l''ancien brouillon impossible'; END IF;

  -- 9. Refusé : l'ancien brouillon noté comme envoyé maintenant (« C'est envoyé »)
  BEGIN
    UPDATE public.company_interactions SET status = 'done', occurred_at = now() WHERE id = '00000000-0000-4000-8000-0000000000d2';
    RAISE EXCEPTION 'ÉCHEC 9 : brouillon envoyé après l''opposition';
  EXCEPTION WHEN SQLSTATE 'FLOPT' THEN NULL;
  END;

  -- 10. Refusé : déplacer un ancien échange après l'opposition
  BEGIN
    UPDATE public.company_interactions SET occurred_at = now() WHERE id = '00000000-0000-4000-8000-0000000000d1';
    RAISE EXCEPTION 'ÉCHEC 10 : ancien échange déplacé après l''opposition';
  EXCEPTION WHEN SQLSTATE 'FLOPT' THEN NULL;
  END;

  -- 11. Refusé : rattacher à la personne opposée un échange récent d'une autre personne
  BEGIN
    UPDATE public.company_interactions SET contact_id = v_opposed
     WHERE contact_id = v_reachable AND type = 'email' AND direction = 'outgoing';
    RAISE EXCEPTION 'ÉCHEC 11 : échange récent rattaché à la personne opposée';
  EXCEPTION WHEN SQLSTATE 'FLOPT' THEN NULL;
  END;

  -- 12. Refusé : un envoi groupé qui contient un seul échange interdit échoue en entier (l'import reprend ligne par ligne)
  BEGIN
    INSERT INTO public.company_interactions (user_id, company_id, contact_id, type, direction, status, occurred_at) VALUES
      (v_user, v_company, v_reachable, 'linkedin_message', 'outgoing', 'done', now()),
      (v_user, v_company, v_opposed, 'linkedin_message', 'outgoing', 'done', now());
    RAISE EXCEPTION 'ÉCHEC 12 : lot accepté malgré un échange interdit';
  EXCEPTION WHEN SQLSTATE 'FLOPT' THEN NULL;
  END;
END;
$$;

SELECT 'Opposition : tous les tests passent' AS resultat;

ROLLBACK;
