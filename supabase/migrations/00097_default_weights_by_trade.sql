-- Points par défaut ajustés par métier (2026-12-02)
--
-- Chaque métier compte maintenant les signaux qui créent vraiment un besoin pour lui, au lieu de
-- laisser à 0 des signaux pertinents :
--   - dev web : site non sécurisé, projet numérique, changement de logiciel ;
--   - assistante administrative : l'équipe et l'activité qui grandissent créent de la paperasse ;
--   - marketing, photo/vidéo, graphiste : ouvertures, lancements, développement annoncé ;
--   - « Autre » : quelques signaux d'activité modestes.
-- Les réglages faits à la main et les recommandations de Sophie restent prioritaires.

INSERT INTO profession_signals (profession_key, signal_type, default_weight)
SELECT v.profession_key, v.signal_type, v.default_weight
  FROM (VALUES
    -- Développeur web
    ('web_developer', 'website_http_observed', 10),
    ('web_developer', 'digital_transformation', 10),
    ('web_developer', 'software_change', 10),
    ('web_developer', 'missing_meta_description', 5),
    ('web_developer', 'project_announced', 5),
    ('web_developer', 'expansion', 5),
    -- Graphiste
    ('designer', 'new_establishment', 10),
    ('designer', 'event_or_campaign', 5),
    -- Rédacteur / SEO
    ('copywriter_seo', 'expansion', 5),
    ('copywriter_seo', 'new_establishment', 5),
    -- Marketing / communication
    ('marketing_communication', 'new_establishment', 10),
    ('marketing_communication', 'expansion', 10),
    ('marketing_communication', 'rebranding', 10),
    ('marketing_communication', 'no_site_video', 5),
    -- Photo / vidéo
    ('video_photo', 'product_launch', 10),
    ('video_photo', 'rebranding', 5),
    -- Assistante administrative
    ('admin_assistant', 'headcount_growth', 15),
    ('admin_assistant', 'revenue_growth', 15),
    ('admin_assistant', 'expansion', 10),
    ('admin_assistant', 'reorganisation', 10),
    -- Autre métier
    ('other', 'project_announced', 5),
    ('other', 'expansion', 5)
  ) AS v(profession_key, signal_type, default_weight)
  JOIN professions p ON p.key = v.profession_key
ON CONFLICT (profession_key, signal_type) DO UPDATE SET default_weight = EXCLUDED.default_weight;

-- Les points par défaut ont changé : on recalcule les entreprises qui ont des signaux
DO $$
DECLARE
  v_company_id UUID;
BEGIN
  FOR v_company_id IN
    SELECT DISTINCT c.id FROM companies c
      JOIN icp_profiles i ON i.user_id = c.user_id AND i.is_active
     WHERE EXISTS (SELECT 1 FROM company_signals s WHERE s.company_id = c.id)
  LOOP
    PERFORM score_company(v_company_id);
  END LOOP;
END;
$$;
