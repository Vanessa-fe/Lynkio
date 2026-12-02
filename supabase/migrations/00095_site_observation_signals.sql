-- Signaux du site, propres à chaque métier (2026-12-02), lus sur la page d'accueil sans IA
-- (règles dans supabase/functions/_shared/site-observations.ts) :
--   outdated_website          site non adapté au mobile (pas de balise viewport)     dev web, graphiste
--   missing_meta_description  pas de description pour Google                          rédacteur, dev web
--   no_site_video             aucune vidéo sur le site                                photo/vidéo, marketing
--   stock_photos              photos de banques d'images                              photo/vidéo, graphiste
--   no_social_links           aucun réseau social sur le site                         marketing
--
-- Les constats sont gardés sur la fiche (companies.website_observations) par « Analyser le site » et
-- par la veille ; un déclencheur les transforme en signaux et retire ceux qui ne sont plus vrais.

-- 1. Types de signaux --------------------------------------------------------------------------
INSERT INTO signal_types (key, label, description, default_ttl_days, is_active, category, nature, reliability, retention_days, availability)
VALUES
  ('outdated_website', 'Site non adapté au mobile', 'Sa page d’accueil n’est pas prévue pour le téléphone : un site à refaire.', 60, true, 'website', 'observed', 'medium', 180, 'available'),
  ('missing_meta_description', 'Pas de description pour Google', 'Sa page d’accueil n’a pas de description : Google affiche un extrait au hasard.', 60, true, 'website', 'observed', 'medium', 180, 'available'),
  ('no_site_video', 'Aucune vidéo sur le site', 'Ni vidéo ni chaîne vidéo sur sa page d’accueil.', 60, true, 'website', 'observed', 'medium', 180, 'available'),
  ('stock_photos', 'Photos de banques d’images', 'Sa page d’accueil utilise des photos achetées (Shutterstock, iStock…), pas les siennes.', 60, true, 'website', 'observed', 'medium', 180, 'available'),
  ('no_social_links', 'Aucun réseau social sur le site', 'Sa page d’accueil ne renvoie vers aucun réseau social.', 60, true, 'website', 'observed', 'medium', 180, 'available')
ON CONFLICT (key) DO UPDATE
   SET label = EXCLUDED.label, description = EXCLUDED.description, default_ttl_days = EXCLUDED.default_ttl_days,
       is_active = true, category = EXCLUDED.category, nature = EXCLUDED.nature, reliability = EXCLUDED.reliability,
       retention_days = EXCLUDED.retention_days, availability = 'available';

-- 2. Points par défaut : seulement pour les métiers concernés ----------------------------------
DELETE FROM profession_signals
 WHERE signal_type IN ('outdated_website', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links');

INSERT INTO profession_signals (profession_key, signal_type, default_weight)
SELECT v.profession_key, v.signal_type, v.default_weight
  FROM (VALUES
    ('web_developer', 'outdated_website', 20),
    ('designer', 'outdated_website', 20),
    ('copywriter_seo', 'missing_meta_description', 15),
    ('video_photo', 'no_site_video', 10),
    ('video_photo', 'stock_photos', 15),
    ('designer', 'stock_photos', 10),
    ('marketing_communication', 'no_social_links', 15)
  ) AS v(profession_key, signal_type, default_weight)
  JOIN professions p ON p.key = v.profession_key
ON CONFLICT (profession_key, signal_type) DO UPDATE SET default_weight = EXCLUDED.default_weight;

-- 3. Constats gardés sur la fiche ----------------------------------------------------------------
ALTER TABLE companies ADD COLUMN IF NOT EXISTS website_observations JSONB;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS website_observed_at TIMESTAMPTZ;
COMMENT ON COLUMN companies.website_observations IS
  'Constats sur la page d''accueil ({ url, observedAt, readable, signals: [{ type, detail }] }), voir _shared/site-observations.ts';
COMMENT ON COLUMN companies.website_observed_at IS 'Date du dernier constat sur la page d''accueil';

-- Le site change : les anciens constats ne valent plus
CREATE OR REPLACE FUNCTION public.clear_website_observations() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.website IS DISTINCT FROM OLD.website AND NEW.website_observations IS NOT DISTINCT FROM OLD.website_observations THEN
    NEW.website_observations := NULL;
    NEW.website_observed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clear_website_observations ON public.companies;
CREATE TRIGGER clear_website_observations BEFORE UPDATE OF website ON public.companies
FOR EACH ROW EXECUTE FUNCTION public.clear_website_observations();

-- Constats → signaux (ajout, mise à jour, retrait)
CREATE OR REPLACE FUNCTION public.sync_website_observation_signals() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_type TEXT;
  v_item JSONB;
  v_at TIMESTAMPTZ := COALESCE((NEW.website_observations->>'observedAt')::timestamptz, NEW.website_observed_at, now());
BEGIN
  FOREACH v_type IN ARRAY ARRAY['outdated_website', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links'] LOOP
    SELECT item INTO v_item
      FROM jsonb_array_elements(COALESCE(NEW.website_observations->'signals', '[]'::jsonb)) AS item
     WHERE item->>'type' = v_type
     LIMIT 1;

    IF v_item IS NOT NULL AND NEW.website_observations->>'url' IS NOT NULL THEN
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

DROP TRIGGER IF EXISTS sync_website_observation_signals ON public.companies;
CREATE TRIGGER sync_website_observation_signals AFTER UPDATE ON public.companies
FOR EACH ROW WHEN (OLD.website_observations IS DISTINCT FROM NEW.website_observations)
EXECUTE FUNCTION public.sync_website_observation_signals();
