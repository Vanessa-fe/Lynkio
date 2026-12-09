-- =====================================================================
-- CAMPAGNES DE CODES D'ESSAI : plafond de codes par campagne (demande de Vanessa du 9/12)
-- =====================================================================
-- Une campagne (ex. testeuses-2026-12) déclare une fois pour toutes son nombre maximum de codes, leur durée et
-- leur date limite. La base refuse tout code au-delà du plafond, quelle que soit la façon de l'insérer
-- (script, éditeur SQL) : la règle vit ici, pas dans le script (scripts/generer-codes-essai.mjs).
-- generate_trial_codes(campagne) complète jusqu'au plafond et renvoie tous les codes : relancée, elle ne crée
-- rien de plus et redonne les mêmes codes.

CREATE TABLE public.trial_campaigns (
  name TEXT PRIMARY KEY CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  max_codes INT NOT NULL CHECK (max_codes BETWEEN 1 AND 1000),
  trial_days INT NOT NULL DEFAULT 30 CHECK (trial_days BETWEEN 1 AND 365),
  -- Date limite d'utilisation des codes (NULL : pas de limite)
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.trial_campaigns IS 'Campagnes de codes d''essai : plafond, durée et date limite (service_role seulement)';

ALTER TABLE public.trial_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_campaigns FROM anon, authenticated;
-- Règle de 00111 : chaque table de public a une décision pour les jetons OAuth
CREATE POLICY oauth_denied ON public.trial_campaigns AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.is_oauth_client()))
  WITH CHECK (NOT (SELECT public.is_oauth_client()));

-- Campagne des 50 testeuses : 30 jours depuis l'inscription, codes utilisables jusqu'au 31 janvier 2027 inclus
INSERT INTO public.trial_campaigns (name, max_codes, trial_days, expires_at)
VALUES ('testeuses-2026-12', 50, 30, '2027-02-01 00:00:00 Europe/Paris');

-- Codes déjà créés à la main avant cette migration : leur campagne est déclarée avec ce qu'elle contient
INSERT INTO public.trial_campaigns (name, max_codes, trial_days, expires_at)
SELECT campaign, greatest(count(*), 1)::int, max(trial_days), max(expires_at)
FROM public.trial_codes
GROUP BY campaign
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.trial_codes
  ADD CONSTRAINT trial_codes_campaign_fkey FOREIGN KEY (campaign) REFERENCES public.trial_campaigns(name);

-- ---------------------------------------------------------------------
-- Plafond : vérifié à chaque insertion. La ligne de la campagne est verrouillée (FOR UPDATE) : deux générations
-- lancées en même temps passent l'une après l'autre, elles ne peuvent pas dépasser le plafond à elles deux.
-- ---------------------------------------------------------------------
CREATE FUNCTION public.enforce_trial_campaign_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_max INT;
  v_count INT;
BEGIN
  SELECT max_codes INTO v_max FROM public.trial_campaigns WHERE name = NEW.campaign FOR UPDATE;
  IF v_max IS NULL THEN
    RAISE EXCEPTION 'Campagne inconnue : %', NEW.campaign USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT count(*) INTO v_count FROM public.trial_codes WHERE campaign = NEW.campaign;
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'Plafond atteint : la campagne % a déjà ses % codes', NEW.campaign, v_max
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_trial_campaign_cap() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trial_codes_campaign_cap
  BEFORE INSERT ON public.trial_codes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trial_campaign_cap();

-- ---------------------------------------------------------------------
-- Génération : complète la campagne jusqu'à son plafond, puis renvoie tous ses codes.
-- Remplace la version de 00113 (nombre, durée et date donnés à chaque appel), jamais utilisée en production.
--   select * from generate_trial_codes('testeuses-2026-12');
-- ---------------------------------------------------------------------
DROP FUNCTION public.generate_trial_codes(TEXT, INT, INT, TIMESTAMPTZ);

CREATE FUNCTION public.generate_trial_codes(p_campaign TEXT)
RETURNS TABLE (code TEXT, redeemed BOOLEAN, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  -- Alphabet sans caractères ambigus (ni 0/O, ni 1/I/L), même liste dans src/lib/trial-codes.ts
  c_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_campaign public.trial_campaigns%ROWTYPE;
  v_missing INT;
  v_bytes BYTEA;
  v_raw TEXT;
BEGIN
  -- Verrou de la campagne : deux générations simultanées ne se marchent pas dessus
  SELECT * INTO v_campaign FROM public.trial_campaigns WHERE name = p_campaign FOR UPDATE;
  IF v_campaign.name IS NULL THEN
    RAISE EXCEPTION 'Campagne inconnue : % (à déclarer dans trial_campaigns)', p_campaign;
  END IF;

  v_missing := v_campaign.max_codes - (SELECT count(*) FROM public.trial_codes t WHERE t.campaign = p_campaign);

  WHILE v_missing > 0 LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_raw := '';
    FOR i IN 0..7 LOOP
      -- 256 n'est pas un multiple de 31 : léger biais sans importance pour un code d'essai
      v_raw := v_raw || substr(c_alphabet, get_byte(v_bytes, i) % 31 + 1, 1);
    END LOOP;
    INSERT INTO public.trial_codes (code, campaign, trial_days, expires_at)
    VALUES ('FILO-' || substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4), p_campaign, v_campaign.trial_days, v_campaign.expires_at)
    ON CONFLICT (code) DO NOTHING;
    IF FOUND THEN
      v_missing := v_missing - 1;
    END IF;
  END LOOP;

  RETURN QUERY
    SELECT t.code, t.redeemed_at IS NOT NULL, t.created_at
    FROM public.trial_codes t
    WHERE t.campaign = p_campaign
    ORDER BY t.created_at, t.code;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_trial_codes(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_trial_codes(TEXT) TO service_role;
