-- Contrôle d'un appel d'outil MCP en UN seul aller-retour (avant : abonnement, PUIS les deux compteurs).
-- Compte un appel dans les compteurs de la minute et du jour de l'utilisatrice connectée, et rend son abonnement
-- avec le nombre d'appels de chaque fenêtre. La décision (accès, limites de l'offre) reste côté serveur Next
-- (getAccess et PLAN_LIMITS), pour ne pas recopier la règle d'accès de l'app en SQL.
--
-- Additive : hit_my_rate_limit reste en place (autres usages). Mêmes seaux que l'étape 10
-- (« user:<id>:mcp_minute », « user:<id>:mcp_day ») : les compteurs continuent d'un code à l'autre.
--
-- Compromis : un compte sans accès fait aussi monter ses compteurs (avant, il était refusé avant). Sans effet :
-- ses appels sont refusés de toute façon, et les compteurs s'effacent après deux jours.

CREATE FUNCTION public.hit_my_mcp_call()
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

  RETURN jsonb_build_object('billing', v_billing, 'minute_hits', v_minute_hits, 'day_hits', v_day_hits);
END;
$$;

COMMENT ON FUNCTION public.hit_my_mcp_call() IS
  'Compte un appel d''outil MCP (minute, jour) et rend l''abonnement de l''utilisatrice connectée : un seul aller-retour';

REVOKE ALL ON FUNCTION public.hit_my_mcp_call() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hit_my_mcp_call() TO authenticated;
