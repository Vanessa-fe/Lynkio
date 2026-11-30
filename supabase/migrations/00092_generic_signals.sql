-- Signaux génériques et crédibles pour tous les freelances (2026-11-30)
--
-- 1. Libellés et descriptions réécrits : un constat court, sans promesse (« elle a besoin de tout »).
-- 2. Trois signaux officiels et gratuits, repérés par la veille des entreprises suivies :
--      manager_change     changement de dirigeant publié au BODACC
--      headquarters_move  transfert de siège publié au BODACC
--      branch_opened      établissement ouvert il y a moins de six mois (registre officiel)
-- 3. Points par défaut cohérents pour chaque métier : les faits officiels d'abord, la levée de fonds
--    (rare pour une TPE) à 5 points. Les signaux techniques restent propres au développement web.
-- 4. companies.events_checked_at : date de la dernière vérification par la veille.

-- 1. Libellés -----------------------------------------------------------------------------------
UPDATE signal_types AS st
   SET label = v.label, description = v.description
  FROM (VALUES
    ('recently_created', 'Création récente', 'Immatriculée il y a moins d’un an : tout reste à mettre en place.'),
    ('tech_stack_match', 'Technologie que vous maîtrisez', 'Son site utilise une technologie que vous avez choisie.'),
    ('website_http_observed', 'Site non sécurisé (HTTP)', 'Sa page d’accueil répond sans HTTPS.'),
    ('funding_round', 'Levée de fonds', 'Financement annoncé publiquement.'),
    ('new_establishment', 'Ouverture annoncée', 'Nouveau lieu, boutique ou agence annoncé publiquement.'),
    ('product_launch', 'Lancement d’une offre', 'Nouveau produit ou nouveau service annoncé.'),
    ('rebranding', 'Nouvelle identité', 'Changement de nom, de logo ou d’identité visuelle annoncé.'),
    ('project_announced', 'Nouveau projet', 'Chantier, partenariat ou appel d’offres remporté, annoncé publiquement.'),
    ('expansion', 'Développement annoncé', 'Nouveaux marchés, export ou recrutements annoncés.'),
    ('event_or_campaign', 'Événement ou campagne', 'Salon, événement ou campagne de communication annoncés.'),
    ('reorganisation', 'Rachat ou réorganisation', 'Fusion, rachat ou réorganisation annoncés.'),
    ('digital_transformation', 'Projet numérique annoncé', 'Modernisation d’outils ou d’applications annoncée.'),
    ('software_change', 'Changement de logiciel', 'Nouveau logiciel métier, ERP ou CRM annoncé.')
  ) AS v(key, label, description)
 WHERE st.key = v.key;

-- 2. Nouveaux signaux officiels ------------------------------------------------------------------
INSERT INTO signal_types (key, label, description, default_ttl_days, is_active, category, nature, reliability, retention_days, availability)
VALUES
  ('manager_change', 'Nouveau dirigeant', 'Changement de dirigeant publié au BODACC : il revoit souvent ses prestataires.', 180, true, 'news', 'observed', 'high', 365, 'available'),
  ('headquarters_move', 'Siège transféré', 'Nouvelle adresse publiée au BODACC : documents, site et communication à mettre à jour.', 180, true, 'news', 'observed', 'high', 365, 'available'),
  ('branch_opened', 'Nouvel établissement', 'Établissement ouvert il y a moins de six mois (registre officiel).', 180, true, 'news', 'observed', 'high', 365, 'available')
ON CONFLICT (key) DO UPDATE
   SET label = EXCLUDED.label, description = EXCLUDED.description, default_ttl_days = EXCLUDED.default_ttl_days,
       is_active = true, category = EXCLUDED.category, nature = EXCLUDED.nature, reliability = EXCLUDED.reliability,
       retention_days = EXCLUDED.retention_days, availability = 'available';

-- 3. Points par défaut par métier -------------------------------------------------------------
-- Socle commun à tous les métiers, puis quelques ajouts propres à chacun. Les autres signaux
-- détectables passent à 0 (inactifs par défaut, activables à la main ou par Sophie).
WITH base(signal_type, default_weight) AS (
  VALUES
    ('recently_created', 15),
    ('manager_change', 15),
    ('branch_opened', 15),
    ('headquarters_move', 10),
    ('funding_round', 5)
),
extra(profession_key, signal_type, default_weight) AS (
  VALUES
    ('web_developer', 'tech_stack_match', 10),
    ('designer', 'rebranding', 15),
    ('designer', 'product_launch', 10),
    ('marketing_communication', 'product_launch', 10),
    ('marketing_communication', 'event_or_campaign', 10),
    ('video_photo', 'event_or_campaign', 10),
    ('video_photo', 'new_establishment', 10),
    ('copywriter_seo', 'product_launch', 10)
),
wanted AS (
  SELECT p.key AS profession_key, b.signal_type, b.default_weight FROM professions p CROSS JOIN base b
  UNION ALL
  SELECT profession_key, signal_type, default_weight FROM extra
)
INSERT INTO profession_signals (profession_key, signal_type, default_weight)
SELECT profession_key, signal_type, default_weight FROM wanted
ON CONFLICT (profession_key, signal_type) DO UPDATE SET default_weight = EXCLUDED.default_weight;

-- Signaux détectables qui ne sont ni dans le socle ni dans les ajouts du métier : 0 point
UPDATE profession_signals ps
   SET default_weight = 0
  FROM signal_types st
 WHERE st.key = ps.signal_type
   AND st.availability = 'available'
   AND ps.default_weight <> 0
   AND ps.signal_type NOT IN ('recently_created', 'manager_change', 'branch_opened', 'headquarters_move', 'funding_round')
   AND (ps.profession_key, ps.signal_type) NOT IN (
     ('web_developer', 'tech_stack_match'),
     ('designer', 'rebranding'), ('designer', 'product_launch'),
     ('marketing_communication', 'product_launch'), ('marketing_communication', 'event_or_campaign'),
     ('video_photo', 'event_or_campaign'), ('video_photo', 'new_establishment'),
     ('copywriter_seo', 'product_launch')
   );

-- 4. Veille des entreprises suivies ------------------------------------------------------------
ALTER TABLE companies ADD COLUMN IF NOT EXISTS events_checked_at TIMESTAMPTZ;
COMMENT ON COLUMN companies.events_checked_at IS
  'Dernière vérification des annonces officielles (BODACC, registre) par la veille de prospection-run ; NULL = jamais';
CREATE INDEX IF NOT EXISTS companies_events_checked_idx ON companies (user_id, events_checked_at NULLS FIRST);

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
