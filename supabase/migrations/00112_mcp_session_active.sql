-- Étape O2 : déconnexion immédiate d'un assistant. `/api/mcp` vérifie la signature du jeton sans appel réseau
-- (étape 7) : après « Déconnecter » (Paramètres > Assistants connectés), l'assistant gardait l'accès jusqu'à
-- l'expiration de son jeton (≈ 1 h). hit_my_mcp_call(), déjà appelée à chaque appel d'outil, rend en plus
-- `session_active` : la session du jeton (claim `session_id`) existe encore dans auth.sessions. Next refuse l'appel
-- (401) si elle n'existe plus. Lecture par clé primaire dans le même aller-retour : pas de temps ajouté.
--
-- Change un comportement (réécriture d'une fonction utilisée) mais compatible dans les deux sens : l'ancien code
-- Next ignore le nouveau champ ; le nouveau traite un champ absent comme « session active ».
-- L'appel reste compté même si la session est fermée (comme un compte sans accès, 00110) : sans effet.
-- Corps identique à 00110 hormis `session_active`.

CREATE OR REPLACE FUNCTION public.hit_my_mcp_call()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_minute_window TIMESTAMPTZ := to_timestamp(floor(extract(epoch FROM now()) / 60) * 60);
  v_day_window TIMESTAMPTZ := to_timestamp(floor(extract(epoch FROM now()) / 86400) * 86400);
  v_minute_hits INTEGER;
  v_day_hits INTEGER;
  v_billing JSONB;
  v_session_id TEXT := auth.jwt() ->> 'session_id';
  v_session_active BOOLEAN;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.rate_limits (bucket, window_start, hits)
  VALUES ('user:' || v_user || ':mcp_minute', v_minute_window, 1)
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = public.rate_limits.hits + 1
  RETURNING hits INTO v_minute_hits;

  INSERT INTO public.rate_limits (bucket, window_start, hits)
  VALUES ('user:' || v_user || ':mcp_day', v_day_window, 1)
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = public.rate_limits.hits + 1
  RETURNING hits INTO v_day_hits;

  -- Ménage des vieux compteurs, de temps en temps (comme hit_rate_limit)
  IF random() < 0.05 THEN
    DELETE FROM public.rate_limits WHERE window_start < now() - INTERVAL '2 days';
  END IF;

  -- Sa propre ligne seulement ; null s'il n'y en a pas (l'app laisse alors entrer, getAccess)
  SELECT jsonb_build_object('exempt', b.exempt, 'plan', b.plan, 'status', b.status, 'trial_ends_at', b.trial_ends_at)
  INTO v_billing
  FROM public.billing b
  WHERE b.user_id = v_user;

  -- La session du jeton existe-t-elle encore ? Elle disparaît quand l'assistant est déconnecté (revokeGrant) ou
  -- quand la personne se déconnecte de l'app. Jeton sans session lisible : considéré comme fermé.
  -- (IF plutôt que AND : Postgres ne garantit pas l'ordre d'évaluation, le cast échouerait sur un texte invalide)
  v_session_active := false;
  IF v_session_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_session_active := EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = v_session_id::uuid AND s.user_id = v_user);
  END IF;

  RETURN jsonb_build_object(
    'billing', v_billing,
    'minute_hits', v_minute_hits,
    'day_hits', v_day_hits,
    'session_active', v_session_active
  );
END;
$$;

COMMENT ON FUNCTION public.hit_my_mcp_call() IS
  'Compte un appel d''outil MCP (minute, jour), rend l''abonnement de l''utilisatrice connectée et si la session du jeton existe encore : un seul aller-retour';

REVOKE ALL ON FUNCTION public.hit_my_mcp_call() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hit_my_mcp_call() TO authenticated;
