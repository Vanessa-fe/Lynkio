-- Signaux du site : seulement ceux du métier de la personne (2026-12-02)
--
-- 00095 créait les cinq signaux pour tout le monde (0 point hors métier). Mais la fiche les montrait
-- quand même, et en tirait un angle d'approche : un dev web voyait « Aucun réseau social sur le site ».
-- Les constats restent tous gardés sur la fiche (website_observations) ; seuls ceux du métier
-- deviennent des signaux. Même liste que TRADE_SIGNALS (supabase/functions/_shared/signal-capabilities.ts).

CREATE OR REPLACE FUNCTION public.site_signal_allowed(p_type TEXT, p_profession TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(p_profession = ANY (CASE p_type
    WHEN 'outdated_website' THEN ARRAY['web_developer', 'designer']
    WHEN 'missing_meta_description' THEN ARRAY['copywriter_seo', 'web_developer']
    WHEN 'no_site_video' THEN ARRAY['video_photo', 'marketing_communication']
    WHEN 'stock_photos' THEN ARRAY['video_photo', 'designer']
    WHEN 'no_social_links' THEN ARRAY['marketing_communication']
    ELSE ARRAY[]::TEXT[]
  END), false);
$$;

-- Métier de la personne : celui du client idéal actif, sinon celui du profil
CREATE OR REPLACE FUNCTION public.user_profession(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT i.profession_key FROM public.icp_profiles i
      WHERE i.user_id = p_user_id AND i.is_active ORDER BY i.created_at LIMIT 1),
    (SELECT u.profession_key FROM public.user_profiles u WHERE u.id = p_user_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.sync_website_observation_signals() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_type TEXT;
  v_item JSONB;
  v_at TIMESTAMPTZ := COALESCE((NEW.website_observations->>'observedAt')::timestamptz, NEW.website_observed_at, now());
  v_profession TEXT := public.user_profession(NEW.user_id);
BEGIN
  FOREACH v_type IN ARRAY ARRAY['outdated_website', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links'] LOOP
    SELECT item INTO v_item
      FROM jsonb_array_elements(COALESCE(NEW.website_observations->'signals', '[]'::jsonb)) AS item
     WHERE item->>'type' = v_type
     LIMIT 1;

    IF v_item IS NOT NULL AND NEW.website_observations->>'url' IS NOT NULL
       AND public.site_signal_allowed(v_type, v_profession) THEN
      INSERT INTO public.company_signals
        (company_id, user_id, signal_type, dedupe_key, source_url, detected_at, expires_at, evidence)
      VALUES (NEW.id, NEW.user_id, v_type, 'homepage', NEW.website_observations->>'url', v_at, v_at + interval '60 days',
        jsonb_build_object('source', 'site') || COALESCE(v_item->'detail', '{}'::jsonb))
      ON CONFLICT (company_id, signal_type, dedupe_key) DO UPDATE SET
        source_url = EXCLUDED.source_url, detected_at = EXCLUDED.detected_at,
        expires_at = EXCLUDED.expires_at, evidence = EXCLUDED.evidence;
    ELSE
      DELETE FROM public.company_signals
       WHERE company_id = NEW.id AND signal_type = v_type AND dedupe_key = 'homepage';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Signaux déjà créés hors métier : retirés
DELETE FROM public.company_signals s
 WHERE s.dedupe_key = 'homepage'
   AND s.signal_type IN ('outdated_website', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links')
   AND NOT public.site_signal_allowed(s.signal_type, public.user_profession(s.user_id));
