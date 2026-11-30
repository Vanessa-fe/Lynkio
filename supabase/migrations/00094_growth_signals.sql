-- Signaux de croissance (2026-11-30), repérés par la veille des entreprises suivies, sans IA :
--   headcount_growth     effectif en hausse : tranche de salariés du registre supérieure à celle notée
--   revenue_growth       chiffre d'affaires en hausse : comptes plus récents, au moins +20 %
--   public_contract_won  marché public remporté : avis d'attribution du BOAMP (SIRET et nom du titulaire)
-- Le BOAMP devient une source de signal reconnue (company_signals.source = 'boamp').

-- 1. Types de signaux --------------------------------------------------------------------------
INSERT INTO signal_types (key, label, description, default_ttl_days, is_active, category, nature, reliability, retention_days, availability)
VALUES
  ('headcount_growth', 'Effectif en hausse', 'Le registre indique une tranche de salariés plus haute : l’équipe grandit.', 365, true, 'news', 'observed', 'high', 730, 'available'),
  ('revenue_growth', 'Chiffre d’affaires en hausse', 'Comptes publiés en hausse d’au moins 20 % : plus d’activité, plus de budget.', 365, true, 'news', 'observed', 'high', 730, 'available'),
  ('public_contract_won', 'Marché public remporté', 'Attribution publiée au BOAMP : du travail à livrer, parfois besoin de renfort.', 180, true, 'tender', 'observed', 'high', 365, 'available')
ON CONFLICT (key) DO UPDATE
   SET label = EXCLUDED.label, description = EXCLUDED.description, default_ttl_days = EXCLUDED.default_ttl_days,
       is_active = true, category = EXCLUDED.category, nature = EXCLUDED.nature, reliability = EXCLUDED.reliability,
       retention_days = EXCLUDED.retention_days, availability = 'available';

-- 2. 10 points par défaut pour tous les métiers ----------------------------------------------
INSERT INTO profession_signals (profession_key, signal_type, default_weight)
SELECT p.key, s.signal_type, 10
  FROM professions p
 CROSS JOIN (VALUES ('headcount_growth'), ('revenue_growth'), ('public_contract_won')) AS s(signal_type)
ON CONFLICT (profession_key, signal_type) DO UPDATE SET default_weight = EXCLUDED.default_weight;

-- 3. Source « boamp » -----------------------------------------------------------------------
ALTER TABLE company_signals DROP CONSTRAINT IF EXISTS company_signals_source_check;
ALTER TABLE company_signals
  ADD CONSTRAINT company_signals_source_check
  CHECK (source IN ('bodacc', 'boamp', 'site', 'registry', 'france_travail', 'linkedin', 'ai_research', 'manual', 'unknown'));

CREATE OR REPLACE FUNCTION public.signal_source_from_evidence(p_evidence JSONB, p_type TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_evidence->>'source' IN ('bodacc', 'boamp', 'site', 'registry', 'france_travail', 'linkedin', 'ai_research', 'manual')
      THEN p_evidence->>'source'
    WHEN p_evidence->>'source' IN ('recherche-entreprises', 'recherche_entreprises') THEN 'registry'
    WHEN p_type = 'linkedin_post_request' THEN 'linkedin'
    WHEN p_type = 'tech_stack_match' THEN 'site'
    ELSE 'unknown'
  END;
$$;
