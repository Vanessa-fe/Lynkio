-- Reprise d'un commerce (2026-11-30) : rachat d'un fonds publié au BODACC (« Ventes et cessions »).
--   - signal business_takeover, repéré par la veille des entreprises suivies et par une nouvelle
--     source à cocher « Commerces tout juste repris » (recent_takeovers) ;
--   - 15 points par défaut pour tous les métiers (même rang que création, dirigeant, établissement) ;
--   - curseur de la nouvelle source dans prospection_settings.

INSERT INTO signal_types (key, label, description, default_ttl_days, is_active, category, nature, reliability, retention_days, availability)
VALUES (
  'business_takeover',
  'Reprise d’un commerce',
  'Fonds racheté, publié au BODACC : le nouveau propriétaire remet souvent tout à son image.',
  180, true, 'creation', 'observed', 'high', 365, 'available'
)
ON CONFLICT (key) DO UPDATE
   SET label = EXCLUDED.label, description = EXCLUDED.description, default_ttl_days = EXCLUDED.default_ttl_days,
       is_active = true, category = EXCLUDED.category, nature = EXCLUDED.nature, reliability = EXCLUDED.reliability,
       retention_days = EXCLUDED.retention_days, availability = 'available';

INSERT INTO profession_signals (profession_key, signal_type, default_weight)
SELECT key, 'business_takeover', 15 FROM professions
ON CONFLICT (profession_key, signal_type) DO UPDATE SET default_weight = EXCLUDED.default_weight;

ALTER TABLE prospection_settings DROP CONSTRAINT IF EXISTS prospection_settings_sources_check;
ALTER TABLE prospection_settings
  ADD CONSTRAINT prospection_settings_sources_check
  CHECK (sources <@ ARRAY['job_postings', 'recent_creations', 'recent_takeovers']::text[]);

ALTER TABLE prospection_settings ADD COLUMN IF NOT EXISTS bodacc_takeovers_cursor DATE;
COMMENT ON COLUMN prospection_settings.bodacc_takeovers_cursor IS
  'Date de parution de la reprise de commerce (BODACC) la plus récente déjà lue par la source recent_takeovers';
