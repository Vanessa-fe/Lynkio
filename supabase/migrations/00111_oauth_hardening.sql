-- O1 : durcissement des jetons OAuth (plan : docs/mcp-plan.md, « O1 — Plan détaillé »).
--
-- Un jeton OAuth (émis par le serveur OAuth de Supabase à un assistant : Claude, ChatGPT…) est une session complète
-- avec en plus le claim `client_id`. L'assistant peut s'en servir directement sur l'API REST de la base, pas
-- seulement à travers /api/mcp. Règle : un jeton OAuth ne fait que ce que font les outils MCP.
--
-- Les sessions de l'app (sans `client_id`) ne changent pas : toutes les règles ajoutées ici sont RESTRICTIVES
-- (elles s'ajoutent aux règles existantes et ne s'appliquent qu'aux jetons OAuth).
--
-- Change un comportement (fonctions utilisées réécrites) : OK de Vanessa au moment de la mise en ligne.
-- Le test supabase/tests/oauth_hardening.sql échoue si une table ou une fonction SECURITY DEFINER apparaît plus tard
-- sans décision pour les jetons OAuth.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Le jeton de la requête vient-il d'un assistant connecté par OAuth ?
-- ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.is_oauth_client()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(auth.jwt() ->> 'client_id', '') <> ''
$$;

COMMENT ON FUNCTION public.is_oauth_client() IS
  'Vrai si le jeton de la requête porte un client_id (jeton OAuth d''un assistant). Voir 00111.';

GRANT EXECUTE ON FUNCTION public.is_oauth_client() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Règles restrictives par table
-- ---------------------------------------------------------------------------------------------------------------
-- `(SELECT public.is_oauth_client())` : calculé une fois par requête, pas une fois par ligne.
--
-- Ce dont les outils MCP ont besoin, y compris ce que lisent et écrivent les déclencheurs lancés par leurs écritures
-- (avancement de l'étape, engagement, score, signaux du site) : ces déclencheurs tournent avec les droits de
-- l'utilisatrice, donc sous la RLS. Un oubli en lecture fausserait le score sans erreur : le test d'intégration
-- compare le score d'une fiche créée par OAuth et par une session.
DO $$
DECLARE
  v_table TEXT;
  -- Lire, ajouter, modifier ; jamais supprimer
  v_crm TEXT[] := ARRAY['companies', 'company_contacts', 'company_interactions', 'reminders',
                        -- signaux recalculés par les déclencheurs de companies (site, technologies)
                        'company_signals'];
  -- Lire et ajouter seulement
  v_append TEXT[] := ARRAY['mcp_tool_calls',
                           -- historique du score, ajouté par score_company
                           'company_qualifications'];
  -- Lire seulement (réglages et références lus par les outils et par le calcul du score)
  v_read TEXT[] := ARRAY['pipeline_stages', 'lead_sources', 'user_profiles', 'icp_profiles', 'prospect_strategies',
                         'company_deep_analyses', 'profession_signals', 'professions', 'signal_types'];
  v_not_oauth CONSTANT TEXT := 'NOT (SELECT public.is_oauth_client())';
BEGIN
  FOREACH v_table IN ARRAY v_crm LOOP
    EXECUTE format('CREATE POLICY oauth_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)',
                   v_table, v_not_oauth);
  END LOOP;

  FOREACH v_table IN ARRAY v_append LOOP
    EXECUTE format('CREATE POLICY oauth_no_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (%s)',
                   v_table, v_not_oauth);
    EXECUTE format('CREATE POLICY oauth_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)',
                   v_table, v_not_oauth);
  END LOOP;

  FOREACH v_table IN ARRAY v_read LOOP
    EXECUTE format('CREATE POLICY oauth_no_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (%s)',
                   v_table, v_not_oauth);
    EXECUTE format('CREATE POLICY oauth_no_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (%s)',
                   v_table, v_not_oauth);
    EXECUTE format('CREATE POLICY oauth_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)',
                   v_table, v_not_oauth);
  END LOOP;

  -- Toutes les autres tables (facturation, clés API, Sophie, LinkedIn, listes, réglages, journaux…) : rien.
  FOR v_table IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND c.relname <> ALL (v_crm || v_append || v_read)
     ORDER BY c.relname
  LOOP
    EXECUTE format('CREATE POLICY oauth_denied ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
                   v_table, v_not_oauth, v_not_oauth);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Fonctions SECURITY DEFINER appelables par `authenticated` : la RLS ne les arrête pas, d'où une garde en tête.
-- ---------------------------------------------------------------------------------------------------------------
-- Corps recopiés à l'identique depuis la base en ligne (pg_get_functiondef, 4/12) ; seule la garde est ajoutée.
-- Laissées ouvertes : hit_my_mcp_call (contrôle de chaque appel du serveur MCP) et opt_out_by_token (lien
-- d'opposition des e-mails, déjà ouvert à tous avec son jeton).

CREATE OR REPLACE FUNCTION public.save_my_api_key(p_provider text, p_key text, p_model text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  current_user_id UUID := auth.uid();
  clean_key TEXT := btrim(p_key);
  clean_model TEXT := NULLIF(btrim(p_model), '');
  existing_secret UUID;
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_provider NOT IN ('openai', 'anthropic', 'gemini', 'hunter') THEN
    RAISE EXCEPTION 'Unknown provider' USING ERRCODE = '22023';
  END IF;
  IF clean_key IS NULL OR char_length(clean_key) NOT BETWEEN 16 AND 400 OR clean_key ~ '\s' THEN
    RAISE EXCEPTION 'Invalid key' USING ERRCODE = '22023';
  END IF;

  SELECT secret_id INTO existing_secret
    FROM public.user_api_keys
   WHERE user_id = current_user_id AND provider = p_provider;

  IF existing_secret IS NULL THEN
    INSERT INTO public.user_api_keys (user_id, provider, secret_id, key_hint, model)
    VALUES (
      current_user_id,
      p_provider,
      vault.create_secret(clean_key, NULL, 'Clé personnelle ' || p_provider),
      right(clean_key, 4),
      clean_model
    );
  ELSE
    PERFORM vault.update_secret(existing_secret, clean_key);
    UPDATE public.user_api_keys
       SET key_hint = right(clean_key, 4), model = clean_model, updated_at = now()
     WHERE user_id = current_user_id AND provider = p_provider;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_my_api_key(p_provider text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.user_api_keys WHERE user_id = auth.uid() AND provider = p_provider;
END;
$function$;

CREATE OR REPLACE FUNCTION public.purge_my_inactive_prospects()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN public.purge_user_inactive_prospects(auth.uid(), 'manual');
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_sophie_preferences(p_frequency text, p_digest boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF uid IS NULL OR p_frequency IS NULL OR p_frequency NOT IN ('off','daily','weekly') OR p_digest IS NULL THEN
    RAISE EXCEPTION 'Préférences invalides';
  END IF;
  INSERT INTO public.sophie_preferences AS p(user_id,frequency,alerts_since,digest_from)
  VALUES(uid,p_frequency,CASE WHEN p_frequency <> 'off' THEN now() END,CASE WHEN p_digest THEN now() END)
  ON CONFLICT(user_id) DO UPDATE SET frequency = EXCLUDED.frequency,
    alerts_since = CASE WHEN EXCLUDED.frequency <> 'off' THEN coalesce(p.alerts_since,now()) END,
    alerts_through = CASE WHEN EXCLUDED.frequency <> 'off' THEN p.alerts_through END,
    digest_from = CASE WHEN p_digest THEN coalesce(p.digest_from,now()) END;
  UPDATE public.sophie_notifications SET read_at = now() WHERE user_id = uid AND read_at IS NULL
    AND ((kind = 'signal' AND p_frequency = 'off') OR (kind = 'digest' AND NOT p_digest));
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_sophie_preferences(p_frequency text, p_digest boolean, p_email boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF uid IS NULL OR p_frequency IS NULL OR p_frequency NOT IN ('off','daily','weekly') OR p_digest IS NULL OR p_email IS NULL THEN
    RAISE EXCEPTION 'Préférences invalides';
  END IF;
  INSERT INTO public.sophie_preferences AS p(user_id,frequency,alerts_since,digest_from,by_email)
  VALUES(uid,p_frequency,CASE WHEN p_frequency <> 'off' THEN now() END,CASE WHEN p_digest THEN now() END,p_email)
  ON CONFLICT(user_id) DO UPDATE SET frequency = EXCLUDED.frequency,
    alerts_since = CASE WHEN EXCLUDED.frequency <> 'off' THEN coalesce(p.alerts_since,now()) END,
    alerts_through = CASE WHEN EXCLUDED.frequency <> 'off' THEN p.alerts_through END,
    digest_from = CASE WHEN p_digest THEN coalesce(p.digest_from,now()) END,
    by_email = EXCLUDED.by_email;
  UPDATE public.sophie_notifications SET read_at = now() WHERE user_id = uid AND read_at IS NULL
    AND ((kind = 'signal' AND p_frequency = 'off') OR (kind = 'digest' AND NOT p_digest));
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_my_data_access(p_action text, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('export_companies', 'export_waalaxy', 'export_account') THEN
    RAISE EXCEPTION 'Action not allowed' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.data_access_log (user_id, action, details)
  VALUES (auth.uid(), p_action, COALESCE(p_details, '{}'::jsonb));
END;
$function$;

CREATE OR REPLACE FUNCTION public.hit_my_rate_limit(p_action text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_action !~ '^[a-z_]{1,40}$' OR p_max < 1 OR p_window_seconds NOT BETWEEN 1 AND 86400 THEN
    RAISE EXCEPTION 'Invalid rate limit' USING ERRCODE = '22023';
  END IF;
  RETURN public.hit_rate_limit('user:' || auth.uid() || ':' || p_action, p_max, p_window_seconds);
END;
$function$;

CREATE OR REPLACE FUNCTION public.brevo_contact(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  account RECORD;
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF (SELECT auth.uid()) IS DISTINCT FROM p_user_id AND coalesce((SELECT auth.role()), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accès refusé';
  END IF;

  SELECT
    u.email,
    u.created_at,
    coalesce((u.raw_user_meta_data->>'marketing_opt_in')::boolean, false) AS opt_in,
    p.first_name,
    p.business_name,
    pr.label AS profession,
    b.trial_ends_at,
    b.status,
    b.plan,
    EXISTS (SELECT 1 FROM public.pipeline_runs r WHERE r.user_id = u.id AND r.status = 'succeeded') AS searched
  INTO account
  FROM auth.users u
  LEFT JOIN public.user_profiles p ON p.id = u.id
  LEFT JOIN public.professions pr ON pr.key = p.profession_key
  LEFT JOIN public.billing b ON b.user_id = u.id
  WHERE u.id = p_user_id;

  IF account.email IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'email', account.email,
    'opt_in', account.opt_in,
    'attributes', jsonb_build_object(
      'PRENOM', coalesce(account.first_name, ''),
      'ENTREPRISE', coalesce(account.business_name, ''),
      'METIER', coalesce(account.profession, ''),
      'DATE_INSCRIPTION', to_char(account.created_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD'),
      'FIN_ESSAI', to_char(account.trial_ends_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD'),
      'STATUT', CASE
        WHEN account.status = 'active' AND account.plan IS NOT NULL THEN 'abonne'
        WHEN account.status = 'trialing' AND account.plan IS NOT NULL THEN 'abonne_essai'
        WHEN account.status IN ('past_due', 'unpaid') THEN 'paiement_echoue'
        WHEN account.status = 'canceled' THEN 'resilie'
        WHEN account.trial_ends_at > now() THEN 'essai'
        ELSE 'essai_termine'
      END,
      'OFFRE', CASE
        WHEN account.status IN ('active', 'trialing', 'past_due') THEN coalesce(account.plan, '')
        ELSE ''
      END,
      'A_LANCE_RECHERCHE', account.searched
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_support_request(p_name text, p_email text, p_topic text, p_message text, p_ip text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  uid UUID := (SELECT auth.uid());
  clean_email TEXT := lower(trim(p_email));
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Adresse e-mail invalide' USING ERRCODE = '22023';
  END IF;

  IF NOT public.hit_rate_limit('support:all', 40, 3600)
    OR NOT public.hit_rate_limit('support:email:' || clean_email, 3, 3600)
    OR (p_ip IS NOT NULL AND NOT public.hit_rate_limit('support:ip:' || left(p_ip, 64), 3, 3600))
    OR (uid IS NOT NULL AND NOT public.hit_rate_limit('support:user:' || uid, 5, 3600))
  THEN
    RETURN false;
  END IF;

  INSERT INTO public.support_requests (user_id, name, email, topic, message)
  VALUES (uid, trim(p_name), clean_email, p_topic, trim(p_message));

  IF random() < 0.05 THEN
    DELETE FROM public.support_requests WHERE created_at < now() - INTERVAL '12 months';
  END IF;

  RETURN true;
END;
$function$;

-- Fonction SQL (pas plpgsql) : au lieu d'une erreur, aucune suggestion pour un jeton OAuth. Elle lit les mots-clés
-- utilisés par plusieurs comptes ; ce n'est pas un outil du MCP.
CREATE OR REPLACE FUNCTION public.suggest_search_keywords(p_query text)
 RETURNS TABLE(keyword text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH query AS (
    SELECT replace(replace(replace(
             lower(translate(btrim(left(p_query, 60)), 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucaaaeeeeiioouuuc')),
             '\', '\\'), '%', '\%'), '_', '\_') AS value
  ),
  candidates AS (
    SELECT DISTINCT unnest(suggested_keywords) AS keyword, 1000 AS score
      FROM public.professions
     WHERE is_active
    UNION ALL
    SELECT min(used.keyword), count(DISTINCT used.user_id)
      FROM (
        SELECT profile.user_id, btrim(keyword) AS keyword
          FROM public.icp_profiles profile,
               jsonb_array_elements_text(COALESCE(profile.criteria -> 'search_keywords', '[]'::jsonb)) AS keyword
      ) used
     GROUP BY lower(used.keyword)
    HAVING count(DISTINCT used.user_id) >= 2
  ),
  matches AS (
    SELECT DISTINCT ON (lower(candidates.keyword))
           candidates.keyword,
           candidates.score,
           lower(translate(candidates.keyword, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucaaaeeeeiioouuuc')) AS normalized
      FROM candidates, query
     WHERE char_length(query.value) >= 2
       AND lower(translate(candidates.keyword, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucaaaeeeeiioouuuc'))
           LIKE '%' || query.value || '%'
     ORDER BY lower(candidates.keyword), candidates.score DESC
  )
  SELECT matches.keyword
    FROM matches, query
   WHERE NOT (SELECT public.is_oauth_client())
   ORDER BY (matches.normalized LIKE query.value || '%') DESC, matches.score DESC, matches.keyword
   LIMIT 8;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Compteurs : déjà fermés par la RLS (aucune règle) ; on retire aussi les droits de table (défense en profondeur).
--    Seules les fonctions SECURITY DEFINER (hit_rate_limit, hit_my_mcp_call…) y écrivent.
-- ---------------------------------------------------------------------------------------------------------------
REVOKE ALL ON TABLE public.rate_limits FROM anon, authenticated;
