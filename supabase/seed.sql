-- =====================================================================
-- Base LOCALE seulement (supabase start / supabase db reset) : jamais appliqué à la production
-- (`supabase db push` n'exécute pas ce fichier ; ne jamais lancer `supabase db reset --linked`).
-- =====================================================================
--
-- Exécuté automatiquement après les migrations, à chaque remise à zéro de la base locale (tests d'intégration,
-- `npm run test:integration`). Rôle : couper tout lien avec la production. Trois migrations programment des
-- appels réseau vers les fonctions de la production (00013, 00062, 00102 : recherche planifiée, e-mails de Sophie) :
-- en local, ces tâches sont retirées et call_scheduled_function ne fait plus rien. Les purges nocturnes, qui ne
-- quittent pas la base, sont gardées.
--
-- Les comptes et données de test ne sont pas créés ici : scripts/integration/prepare.mjs les crée par l'API de la
-- base locale (inscription), comme le ferait l'app.

-- 1. Tâches planifiées qui appellent une fonction : retirées
SELECT cron.unschedule(jobid) FROM cron.job WHERE command ~* '(call_scheduled_function|net\.http_)';

-- 2. call_scheduled_function : mêmes contrôles d'entrée, mais aucun appel ; rend NULL au lieu d'un numéro de requête
CREATE OR REPLACE FUNCTION public.call_scheduled_function(p_function text, p_body jsonb, p_timeout_ms integer)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF p_function IS NULL OR p_function NOT IN ('prospection-run', 'sophie-email') THEN
    RAISE EXCEPTION 'Fonction planifiée inconnue : %', p_function USING ERRCODE = '22023';
  END IF;
  RAISE NOTICE 'Base locale : appel de % neutralisé (aucune requête vers la production)', p_function;
  RETURN NULL;
END;
$$;

-- 3. Contrôle : plus aucune tâche réseau, plus aucune adresse de la production dans les fonctions
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE command ~* '(call_scheduled_function|net\.http_)') THEN
    RAISE EXCEPTION 'Base locale : une tâche planifiée appelle encore une fonction';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f' AND pg_get_functiondef(p.oid) LIKE '%kifzcqxasqpcstujihqt%'
  ) THEN
    RAISE EXCEPTION 'Base locale : une fonction contient encore l''adresse de la production';
  END IF;
END;
$$;
