-- Traçabilité des écritures et lien de l'annonce : les colonnes (2026-12-03, étape 5 du plan MCP)
--
-- - companies.source_url : lien de l'annonce ou de la page où l'entreprise a été repérée, affiché sur la fiche
--   (« Voir l'annonce »). Seulement http/https (jamais javascript:, mailto:…), 2 000 caractères au plus. La
--   validation de l'app (src/lib/source-url.ts) ajoute https:// à un lien saisi sans ; la base refuse le reste.
-- - created_via sur company_interactions et reminders : la porte d'entrée qui a créé l'échange ou la relance,
--   « app » (écrans, Sophie après confirmation) ou « mcp » (assistant IA de l'utilisatrice). Écrit par les
--   services (src/lib/services/interactions.ts, reminders.ts) ; tout le reste, et tout l'existant, vaut « app ».
--
-- Migration : additive (trois colonnes nouvelles avec leurs contrôles ; aucune ligne existante modifiée, aucune
-- contrainte ni fonction existante touchée). À appliquer AVANT la mise en ligne du code qui écrit created_via.
-- Suite (change un comportement, à la mise en ligne) : 00104_traceability_origin.sql
-- Tests : supabase/tests/traceability.sql

ALTER TABLE public.companies
  ADD COLUMN source_url text
  CONSTRAINT companies_source_url_check CHECK (source_url ~* '^https?://\S+$' AND char_length(source_url) <= 2000);

COMMENT ON COLUMN public.companies.source_url IS
  'Lien de l''annonce ou de la page où l''entreprise a été repérée (http/https, 2 000 caractères au plus).';

ALTER TABLE public.company_interactions
  ADD COLUMN created_via text NOT NULL DEFAULT 'app'
  CONSTRAINT company_interactions_created_via_check CHECK (created_via IN ('app', 'mcp'));

COMMENT ON COLUMN public.company_interactions.created_via IS
  'Porte d''entrée qui a créé l''échange : app (écrans, Sophie) ou mcp (assistant IA de l''utilisatrice).';

ALTER TABLE public.reminders
  ADD COLUMN created_via text NOT NULL DEFAULT 'app'
  CONSTRAINT reminders_created_via_check CHECK (created_via IN ('app', 'mcp'));

COMMENT ON COLUMN public.reminders.created_via IS
  'Porte d''entrée qui a créé la relance : app (écrans, Sophie) ou mcp (assistant IA de l''utilisatrice).';
