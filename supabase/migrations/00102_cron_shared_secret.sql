-- Secret partagé entre pg_cron et les fonctions planifiées (2026-12-02, étape 4 bis du plan MCP)
--
-- Avant : les tâches « sophie-prospection » (00013) et « sophie-emails » (00062) appelaient prospection-run
-- (mode « scheduled ») et sophie-email sans rien prouver. Ces fonctions sont déployées sans vérification de
-- jeton (verify_jwt = false) : n'importe qui pouvait les déclencher. Effet limité (elles ne traitent que le
-- travail arrivé à échéance, réservé de façon atomique), mais risque d'appels répétés (quota, coût).
--
-- Maintenant : un secret, généré ici par la base et gardé SEULEMENT dans Vault. Personne ne le voit, il n'est
-- pas dans le dépôt, et une seule copie ne peut pas se désynchroniser. pg_cron l'envoie dans l'en-tête
-- x-cron-secret (call_scheduled_function) ; les fonctions le font vérifier par la base (is_valid_cron_secret,
-- voir supabase/functions/_shared/cron-auth.ts) et refusent sinon (401).
--
-- Migration : change un comportement (commandes des deux tâches pg_cron). À appliquer AVANT de redéployer
-- les deux fonctions : les versions en ligne ignorent l'en-tête, rien ne casse entre les deux.
-- Tests : supabase/tests/cron_secret.sql
-- Lancer maintenant (test réel) : la même ligne que la tâche, par exemple
--   SELECT public.call_scheduled_function('sophie-email', '{}'::jsonb, 30000);
-- Changer le secret : vault.update_secret sur « cron_function_secret », rien d'autre à modifier.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Le secret (créé une seule fois)
-- ---------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cron_function_secret') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'cron_function_secret',
      'Secret partagé : pg_cron → fonctions planifiées (prospection-run, sophie-email)'
    );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Vérification, pour les fonctions (service_role seulement)
-- ---------------------------------------------------------------------------------------------------------
-- Compare les empreintes SHA-256 plutôt que les secrets : la durée de la comparaison ne dit rien du secret.
CREATE OR REPLACE FUNCTION public.is_valid_cron_secret(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(p_secret, '') <> ''
     AND EXISTS (
       SELECT 1
         FROM vault.decrypted_secrets s
        WHERE s.name = 'cron_function_secret'
          AND extensions.digest(s.decrypted_secret, 'sha256') = extensions.digest(p_secret, 'sha256')
     );
$$;

COMMENT ON FUNCTION public.is_valid_cron_secret(text) IS
  'Vrai si le secret reçu est celui des tâches planifiées (Vault : cron_function_secret).';

REVOKE EXECUTE ON FUNCTION public.is_valid_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_valid_cron_secret(text) TO service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Appel d'une fonction planifiée : seul endroit qui connaît l'adresse et ajoute le secret
-- ---------------------------------------------------------------------------------------------------------
-- Liste fermée : le secret ne part que vers ces deux fonctions. Exécutée par pg_cron (propriétaire des
-- tâches) ; aucun rôle de l'API ne peut l'appeler.
CREATE OR REPLACE FUNCTION public.call_scheduled_function(p_function text, p_body jsonb, p_timeout_ms integer)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_secret text;
BEGIN
  IF p_function IS NULL OR p_function NOT IN ('prospection-run', 'sophie-email') THEN
    RAISE EXCEPTION 'Fonction planifiée inconnue : %', p_function USING ERRCODE = '22023';
  END IF;

  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_function_secret';
  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Secret des fonctions planifiées introuvable (Vault : cron_function_secret)' USING ERRCODE = 'P0002';
  END IF;

  RETURN net.http_post(
    url := 'https://kifzcqxasqpcstujihqt.supabase.co/functions/v1/' || p_function,
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    timeout_milliseconds := p_timeout_ms
  );
END;
$$;

COMMENT ON FUNCTION public.call_scheduled_function(text, jsonb, integer) IS
  'Appelle une fonction planifiée avec le secret partagé (tâches pg_cron, ou « lancer maintenant » en SQL).';

REVOKE EXECUTE ON FUNCTION public.call_scheduled_function(text, jsonb, integer) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 4. Les deux tâches passent par call_scheduled_function (horaires et délais inchangés)
-- ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_job bigint;
BEGIN
  SELECT jobid INTO v_job FROM cron.job WHERE jobname = 'sophie-prospection';
  IF v_job IS NOT NULL THEN
    PERFORM cron.alter_job(
      job_id := v_job,
      command := $cmd$SELECT public.call_scheduled_function('prospection-run', '{"mode": "scheduled"}'::jsonb, 10000)$cmd$
    );
  END IF;

  SELECT jobid INTO v_job FROM cron.job WHERE jobname = 'sophie-emails';
  IF v_job IS NOT NULL THEN
    PERFORM cron.alter_job(
      job_id := v_job,
      command := $cmd$SELECT public.call_scheduled_function('sophie-email', '{}'::jsonb, 30000)$cmd$
    );
  END IF;
END;
$$;
