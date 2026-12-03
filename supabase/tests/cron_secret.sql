-- =====================================================================
-- Tests : secret partagé entre pg_cron et les fonctions planifiées (migration 00102)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK) : la requête préparée par
-- call_scheduled_function est annulée avec le reste, rien n'est envoyé.
-- Lancer (depuis la racine du dépôt lié au projet Supabase) :
--   supabase db query --linked -f supabase/tests/cron_secret.sql
-- Réussite : la dernière ligne affiche « Secret des tâches planifiées : tous les tests passent ».

BEGIN;

DO $$
DECLARE
  v_secret text;
  v_request bigint;
  v_headers jsonb;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_function_secret';
  IF v_secret IS NULL OR length(v_secret) < 64 THEN
    RAISE EXCEPTION 'ÉCHEC 0 : secret absent de Vault ou trop court';
  END IF;

  -- S1. Bon secret : accepté
  IF NOT public.is_valid_cron_secret(v_secret) THEN RAISE EXCEPTION 'ÉCHEC S1 : bon secret refusé'; END IF;

  -- S2. Secret faux, vide ou absent : refusé
  IF public.is_valid_cron_secret(v_secret || 'x') THEN RAISE EXCEPTION 'ÉCHEC S2 : secret faux accepté'; END IF;
  IF public.is_valid_cron_secret(upper(v_secret)) AND upper(v_secret) <> v_secret THEN
    RAISE EXCEPTION 'ÉCHEC S2 : secret en majuscules accepté';
  END IF;
  IF public.is_valid_cron_secret('') THEN RAISE EXCEPTION 'ÉCHEC S2 : secret vide accepté'; END IF;
  IF public.is_valid_cron_secret(NULL) THEN RAISE EXCEPTION 'ÉCHEC S2 : secret absent accepté'; END IF;

  -- S3. Droits : la vérification pour service_role seulement ; l'appel planifié pour aucun rôle de l'API
  IF has_function_privilege('anon', 'public.is_valid_cron_secret(text)', 'execute')
     OR has_function_privilege('authenticated', 'public.is_valid_cron_secret(text)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC S3 : un rôle de l''application peut vérifier un secret';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.is_valid_cron_secret(text)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC S3 : les fonctions (service_role) ne peuvent pas vérifier le secret';
  END IF;
  IF has_function_privilege('anon', 'public.call_scheduled_function(text, jsonb, integer)', 'execute')
     OR has_function_privilege('authenticated', 'public.call_scheduled_function(text, jsonb, integer)', 'execute')
     OR has_function_privilege('service_role', 'public.call_scheduled_function(text, jsonb, integer)', 'execute') THEN
    RAISE EXCEPTION 'ÉCHEC S3 : un rôle de l''API peut déclencher une fonction planifiée';
  END IF;

  -- Le secret ne part que vers les deux fonctions planifiées
  BEGIN
    PERFORM public.call_scheduled_function('sophie-chat', '{}'::jsonb, 1000);
    RAISE EXCEPTION 'ÉCHEC liste : appel d''une autre fonction accepté';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  -- La requête préparée porte le secret, vers la bonne adresse (annulée à la fin, jamais envoyée)
  v_request := public.call_scheduled_function('sophie-email', '{}'::jsonb, 30000);
  SELECT headers INTO v_headers FROM net.http_request_queue WHERE id = v_request;
  IF v_headers->>'x-cron-secret' IS DISTINCT FROM v_secret THEN
    RAISE EXCEPTION 'ÉCHEC appel : en-tête x-cron-secret absent ou faux';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM net.http_request_queue WHERE id = v_request AND url LIKE '%/functions/v1/sophie-email') THEN
    RAISE EXCEPTION 'ÉCHEC appel : mauvaise adresse';
  END IF;

  -- Les deux tâches passent par call_scheduled_function, horaires inchangés
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sophie-prospection' AND schedule = '0 * * * *'
                   AND command LIKE '%call_scheduled_function(''prospection-run''%')
     OR NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sophie-emails' AND schedule = '15 * * * *'
                   AND command LIKE '%call_scheduled_function(''sophie-email''%') THEN
    RAISE EXCEPTION 'ÉCHEC tâches : une tâche pg_cron appelle encore sa fonction sans le secret';
  END IF;
END;
$$;

SELECT 'Secret des tâches planifiées : tous les tests passent' AS resultat;

ROLLBACK;
