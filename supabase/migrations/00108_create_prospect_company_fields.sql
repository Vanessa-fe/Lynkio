-- Ajout d'une personne : la fiche créée avec elle accepte aussi son site, son SIREN, sa ville, son code postal, son
-- activité et des notes (2026-12-04, étape 9B du plan MCP)
--
-- Un assistant (outil MCP create_prospect) ajoute souvent une personne ET une entreprise nouvelle dont il connaît
-- le site ou le SIREN (« ajoute cette mission »). Ces champs étaient ignorés par create_prospect : ils sont
-- maintenant écrits dans la même transaction (tout ou rien, comme avant). Un site ou un SIREN déjà suivi est
-- refusé par les index uniques (uq_companies_domain, uq_companies_registration, code 23505) et rien n'est créé.
--
-- Migration : change un comportement (fonction create_prospect réécrite, utilisée par « Nouvelle personne »).
-- L'app n'envoie pas ces champs : ils restent vides et son résultat ne change pas (tests 1 à 7 inchangés).
-- Appliquée au moment de la mise en ligne de l'étape 9B, avec le feu vert de Vanessa.
-- Tests : supabase/tests/create_prospect.sql (8 à 10 ajoutés)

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
                                  next_action, estimated_amount, engaged_at,
                                  website, registration_id, city, postal_code, sector, notes)
    SELECT v_user, COALESCE(n.origin, 'manual'), COALESCE(n.kind, 'organization'), n.name, n.size_category,
           n.stage_id, n.source_id, n.source_url, n.next_action, n.estimated_amount, n.engaged_at,
           n.website, n.registration_id, n.city, n.postal_code, n.sector, n.notes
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
  'Ajoute une personne à une fiche existante ou à une fiche créée ici (site, SIREN, ville, activité, notes compris), en une seule transaction (tout ou rien).';

-- CREATE OR REPLACE garde les droits ; rappelés ici pour qu'ils ne dépendent pas de l'ordre des migrations
REVOKE EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) TO authenticated;
