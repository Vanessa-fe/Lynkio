-- =====================================================================
-- CODES D'ESSAI À USAGE UNIQUE (campagne testeuses, plan docs/plan-codes-essai.md)
-- =====================================================================
-- Un code donne un essai Pro de N jours (30 par défaut) compté depuis l'INSCRIPTION, à la place des
-- 14 jours habituels (pas en plus). Un code = un compte, un compte = un code.
--
-- Le code est saisi à l'inscription et voyage dans les métadonnées de signUp (raw_user_meta_data.trial_code),
-- comme l'accord marketing. C'est la base qui l'applique, au moment où la ligne billing naît : à cet instant
-- il n'y a pas encore de session (adresse à confirmer) et Next n'a pas de clé service_role.
--
-- Migration additive : nouvelle table, nouvelles fonctions, nouveau trigger. Rien d'existant n'est réécrit.

CREATE TABLE public.trial_codes (
  code TEXT PRIMARY KEY CHECK (code = upper(code)),
  -- Cohorte (ex. testeuses-2026-12) : sert à retrouver les testeuses pour l'offre de lancement d'un an
  campaign TEXT NOT NULL CHECK (length(campaign) BETWEEN 1 AND 60),
  trial_days INT NOT NULL DEFAULT 30 CHECK (trial_days BETWEEN 1 AND 365),
  -- Date limite d'utilisation du code (NULL : pas de limite)
  expires_at TIMESTAMPTZ,
  -- UNIQUE : un compte ne cumule pas plusieurs codes. ON DELETE SET NULL : la suppression d'un compte efface
  -- le lien, mais redeemed_at reste rempli, donc le code reste consommé (c'est redeemed_at qui fait foi)
  redeemed_by UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  redeemed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX trial_codes_campaign_idx ON public.trial_codes (campaign);

COMMENT ON TABLE public.trial_codes IS 'Codes d''essai à usage unique (lus et écrits par les fonctions SECURITY DEFINER seulement)';

-- RLS sans aucune policy : personne ne lit la table avec la clé publique (sinon on listerait les codes libres)
ALTER TABLE public.trial_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_codes FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- Forme normalisée d'un code saisi : majuscules, sans espaces (même règle que normalizeTrialCode, src/lib/trial-codes.ts)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.normalize_trial_code(p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT nullif(upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')), '')
$$;

-- ---------------------------------------------------------------------
-- Applique un code à un compte (interne). Renvoie la raison : ok, invalid, already_used, too_late.
-- ---------------------------------------------------------------------
CREATE FUNCTION public.apply_trial_code(p_user_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_signed_up_at TIMESTAMPTZ;
  v_code TEXT := public.normalize_trial_code(p_code);
  v_days INT;
BEGIN
  IF v_code IS NULL THEN
    RETURN 'invalid';
  END IF;

  IF EXISTS (SELECT 1 FROM public.trial_codes WHERE redeemed_by = p_user_id) THEN
    RETURN 'already_used';
  END IF;

  SELECT created_at INTO v_signed_up_at FROM auth.users WHERE id = p_user_id;
  IF v_signed_up_at IS NULL THEN
    RETURN 'invalid';
  END IF;

  -- Les jours comptent depuis l'inscription : si le code n'apporte plus rien, il n'est pas consommé
  SELECT trial_days INTO v_days FROM public.trial_codes WHERE code = v_code;
  IF v_days IS NOT NULL AND v_signed_up_at + make_interval(days => v_days) <= now() THEN
    RETURN 'too_late';
  END IF;

  -- Le WHERE rend la prise du code atomique : deux inscriptions simultanées, une seule ligne mise à jour
  UPDATE public.trial_codes
  SET redeemed_by = p_user_id, redeemed_at = now()
  WHERE code = v_code
    AND redeemed_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
  RETURNING trial_days INTO v_days;

  IF NOT FOUND THEN
    RETURN 'invalid';
  END IF;

  -- Inscription + N jours, jamais plus court que l'essai actuel
  UPDATE public.billing
  SET trial_ends_at = greatest(trial_ends_at, v_signed_up_at + make_interval(days => v_days)),
      updated_at = now()
  WHERE user_id = p_user_id;

  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.apply_trial_code(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- À la naissance de la ligne billing (inscription) : code saisi dans le formulaire
-- ---------------------------------------------------------------------
CREATE FUNCTION public.apply_signup_trial_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code TEXT;
BEGIN
  SELECT raw_user_meta_data->>'trial_code' INTO v_code FROM auth.users WHERE id = NEW.user_id;
  IF v_code IS NOT NULL THEN
    -- Un code refusé n'empêche jamais l'inscription : la personne garde ses 14 jours
    PERFORM public.apply_trial_code(NEW.user_id, v_code);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_signup_trial_code() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER billing_apply_signup_trial_code
  AFTER INSERT ON public.billing
  FOR EACH ROW EXECUTE FUNCTION public.apply_signup_trial_code();

-- ---------------------------------------------------------------------
-- Avant l'inscription : le code est-il utilisable ? Sert seulement au message du formulaire ;
-- la vraie règle reste dans apply_trial_code. Appelable sans être connecté (compromis : voir le plan,
-- 8 caractères sur 31 rendent la devinette inutile).
-- ---------------------------------------------------------------------
CREATE FUNCTION public.trial_code_available(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trial_codes
    WHERE code = public.normalize_trial_code(p_code)
      AND redeemed_at IS NULL
      AND (expires_at IS NULL OR expires_at > now())
  )
$$;

REVOKE ALL ON FUNCTION public.trial_code_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trial_code_available(TEXT) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- Rattrapage (page Abonnement) : la personne connectée applique un code à son propre compte.
-- Renvoie { reason, trial_ends_at } ; reason : ok, invalid, already_used, too_late, subscribed, exempt.
-- ---------------------------------------------------------------------
CREATE FUNCTION public.redeem_trial_code(p_code TEXT)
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

REVOKE ALL ON FUNCTION public.redeem_trial_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_trial_code(TEXT) TO authenticated;

-- ---------------------------------------------------------------------
-- Génération (éditeur SQL de Supabase, service_role) :
--   select * from generate_trial_codes('testeuses-2026-12', 50, 30, '2027-01-31');
-- Format FILO-XXXX-XXXX, alphabet sans caractères ambigus (ni 0/O, ni 1/I/L) : 31 symboles.
-- ---------------------------------------------------------------------
CREATE FUNCTION public.generate_trial_codes(
  p_campaign TEXT,
  p_count INT,
  p_trial_days INT DEFAULT 30,
  p_expires_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (code TEXT, campaign TEXT, trial_days INT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  c_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes BYTEA;
  v_raw TEXT;
  v_created INT := 0;
BEGIN
  IF p_count NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'p_count doit être entre 1 et 1000';
  END IF;

  WHILE v_created < p_count LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_raw := '';
    FOR i IN 0..7 LOOP
      -- 256 n'est pas un multiple de 31 : léger biais sans importance pour un code d'essai
      v_raw := v_raw || substr(c_alphabet, get_byte(v_bytes, i) % 31 + 1, 1);
    END LOOP;
    INSERT INTO public.trial_codes AS t (code, campaign, trial_days, expires_at)
    VALUES ('FILO-' || substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4), p_campaign, p_trial_days, p_expires_at)
    ON CONFLICT (code) DO NOTHING;
    IF FOUND THEN
      v_created := v_created + 1;
    END IF;
  END LOOP;

  RETURN QUERY
    SELECT t.code, t.campaign, t.trial_days, t.expires_at
    FROM public.trial_codes t
    WHERE t.campaign = p_campaign AND t.redeemed_at IS NULL
    ORDER BY t.created_at DESC, t.code
    LIMIT p_count;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_trial_codes(TEXT, INT, INT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_trial_codes(TEXT, INT, INT, TIMESTAMPTZ) TO service_role;
