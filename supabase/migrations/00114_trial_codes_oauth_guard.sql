-- =====================================================================
-- CODES D'ESSAI : garde des jetons OAuth (complète 00113, règle de 00111)
-- =====================================================================
-- Règle de 00111 : chaque table de public a une décision pour les jetons OAuth (assistants connectés par le
-- serveur MCP), et chaque fonction SECURITY DEFINER appelable par authenticated refuse ces jetons en tête.
-- 00113 l'avait oublié (test oauth_hardening.sql, cas C1 et C2, en échec sur la PR #256) : un assistant connecté
-- aurait pu utiliser un code d'essai à la place de la personne. Corps identiques à 00113, seule la garde change.

CREATE POLICY oauth_denied ON public.trial_codes AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.is_oauth_client()))
  WITH CHECK (NOT (SELECT public.is_oauth_client()));

CREATE OR REPLACE FUNCTION public.trial_code_available(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT public.is_oauth_client() AND EXISTS (
    SELECT 1 FROM public.trial_codes
    WHERE code = public.normalize_trial_code(p_code)
      AND redeemed_at IS NULL
      AND (expires_at IS NULL OR expires_at > now())
  )
$$;

CREATE OR REPLACE FUNCTION public.redeem_trial_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_billing public.billing%ROWTYPE;
  v_reason TEXT;
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Non connecté' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_billing FROM public.billing WHERE user_id = v_user;
  IF v_billing.exempt THEN
    RETURN jsonb_build_object('reason', 'exempt');
  END IF;
  -- Mêmes états que SUBSCRIBED (src/lib/billing.ts)
  IF v_billing.status IN ('active', 'trialing', 'past_due') THEN
    RETURN jsonb_build_object('reason', 'subscribed');
  END IF;

  v_reason := public.apply_trial_code(v_user, p_code);
  RETURN jsonb_build_object(
    'reason', v_reason,
    'trial_ends_at', (SELECT trial_ends_at FROM public.billing WHERE user_id = v_user)
  );
END;
$$;
