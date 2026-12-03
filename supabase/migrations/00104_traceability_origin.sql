-- Traçabilité des écritures et lien de l'annonce : provenance « mcp » (2026-12-03, étape 5 du plan MCP)
--
-- - companies.origin accepte « mcp » : fiche ajoutée par l'assistant IA de l'utilisatrice (serveur MCP), à côté
--   de « manual » (ajoutée par elle dans l'app), « import » et « detector » (trouvée par Sophie). La valeur est
--   décidée par les services (manualOrigin, src/lib/services/types.ts), jamais par l'appelant.
-- - create_prospect (00101) écrit aussi source_url pour une fiche créée avec la personne (lien de l'annonce donné
--   par l'assistant). Le reste de la fonction est inchangé.
--
-- Migration : change un comportement (contrainte modifiée, fonction utilisée réécrite). À appliquer au moment de
-- la mise en ligne du code de l'étape 5, après 00103 (colonne source_url).
-- Tests : supabase/tests/traceability.sql

-- ---------------------------------------------------------------------------------------------------------
-- 1. Provenance « mcp »
-- ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.companies
  DROP CONSTRAINT companies_origin_check,
  ADD CONSTRAINT companies_origin_check CHECK (origin IN ('manual', 'import', 'detector', 'mcp'));

-- ---------------------------------------------------------------------------------------------------------
-- 2. create_prospect : source_url en plus dans les colonnes autorisées de la fiche créée
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_prospect(p_company_id uuid, p_new_company jsonb, p_contact jsonb)
RETURNS TABLE (company_id uuid, contact_id uuid, company_created boolean)
LANGUAGE plpgsql
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_user uuid := auth.uid();
  v_company uuid := p_company_id;
  v_created boolean := false;
  v_contact uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Vous devez être connecté' USING ERRCODE = '42501';
  END IF;
  IF (p_company_id IS NULL) = (p_new_company IS NULL) THEN
    RAISE EXCEPTION 'Indiquez une fiche existante ou une fiche à créer' USING ERRCODE = '22023';
  END IF;

  IF v_company IS NULL THEN
    INSERT INTO public.companies (user_id, origin, kind, name, size_category, stage_id, source_id, source_url,
                                  next_action, estimated_amount, engaged_at)
    SELECT v_user, COALESCE(n.origin, 'manual'), COALESCE(n.kind, 'organization'), n.name, n.size_category,
           n.stage_id, n.source_id, n.source_url, n.next_action, n.estimated_amount, n.engaged_at
      FROM jsonb_populate_record(NULL::public.companies, p_new_company) n
    RETURNING id INTO v_company;
    v_created := true;
  END IF;

  INSERT INTO public.company_contacts (user_id, company_id, first_name, last_name, role, is_decision_maker,
                                       email, email_source, email_confidence, phone, linkedin_url, notes,
                                       data_source)
  SELECT v_user, v_company, c.first_name, c.last_name, c.role, COALESCE(c.is_decision_maker, false),
         c.email, c.email_source, c.email_confidence, c.phone, c.linkedin_url, c.notes,
         COALESCE(c.data_source, 'manual')
    FROM jsonb_populate_record(NULL::public.company_contacts, p_contact) c
  RETURNING id INTO v_contact;

  RETURN QUERY SELECT v_company, v_contact, v_created;
END;
$$;

COMMENT ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) IS
  'Ajoute une personne à une fiche existante ou à une fiche créée ici, en une seule transaction (tout ou rien).';

-- CREATE OR REPLACE garde les droits ; rappelés ici pour qu'ils ne dépendent pas de l'ordre des migrations
REVOKE EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) TO authenticated;
