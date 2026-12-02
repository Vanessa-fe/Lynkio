-- Ajout d'une personne (et de sa fiche) en une seule transaction (2026-12-02, étape 4.3 A du plan MCP)
--
-- Avant : la fiche était créée, puis la personne ; si la personne échouait (e-mail déjà pris, coupure réseau,
-- fonction Netlify interrompue), le code supprimait la fiche après coup. Une suppression qui échoue à son tour
-- laissait une fiche vide : un état « à moitié écrit ». Même chose pour « Rattacher à une entreprise » créée
-- à partir de son nom.
--
-- Maintenant, les écritures liées se font dans une seule fonction, donc une seule transaction : tout est
-- enregistré, ou rien. Les décisions métier restent dans le service TypeScript (src/lib/services/prospects.ts :
-- étape par défaut, source, démarche, entreprise reconnue par la règle des doublons, téléphone au format E.164) ;
-- ces fonctions ne font qu'écrire, avec les droits de la personne connectée (SECURITY INVOKER, RLS).
--
-- Migration : additive (deux fonctions nouvelles, aucune fonction existante modifiée).
-- Tests : supabase/tests/create_prospect.sql

-- ---------------------------------------------------------------------------------------------------------
-- 1. Personne + fiche (existante ou nouvelle)
-- ---------------------------------------------------------------------------------------------------------
-- p_company_id : fiche existante de la personne connectée (la clé étrangère composite refuse celle d'un autre
--   compte, code 23503) ; OU p_new_company : la fiche à créer (colonnes autorisées ci-dessous, le reste est
--   ignoré ; user_id est toujours celui de la personne connectée).
-- p_contact : la personne (colonnes autorisées ci-dessous). E-mail déjà pris : 23505, et rien n'est créé.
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
    INSERT INTO public.companies (user_id, origin, kind, name, size_category, stage_id, source_id,
                                  next_action, estimated_amount, engaged_at)
    SELECT v_user, COALESCE(n.origin, 'manual'), COALESCE(n.kind, 'organization'), n.name, n.size_category,
           n.stage_id, n.source_id, n.next_action, n.estimated_amount, n.engaged_at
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

REVOKE EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prospect(uuid, jsonb, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Rattacher une personne seule à une entreprise créée à partir de son nom
-- ---------------------------------------------------------------------------------------------------------
-- Crée l'entreprise puis appelle attach_individual_to_company (inchangée) dans la même transaction : si le
-- rattachement échoue (personne introuvable…), l'entreprise créée disparaît avec le reste.
CREATE OR REPLACE FUNCTION public.attach_individual_to_new_company(p_individual_id uuid, p_new_company jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_company uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Vous devez être connecté' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.companies (user_id, origin, kind, name, stage_id)
  SELECT v_user, COALESCE(n.origin, 'manual'), 'organization', n.name, n.stage_id
    FROM jsonb_populate_record(NULL::public.companies, p_new_company) n
  RETURNING id INTO v_company;

  PERFORM public.attach_individual_to_company(p_individual_id, v_company);
  RETURN v_company;
END;
$$;

COMMENT ON FUNCTION public.attach_individual_to_new_company(uuid, jsonb) IS
  'Crée l''entreprise et y rattache la personne seule, en une seule transaction (tout ou rien).';

REVOKE EXECUTE ON FUNCTION public.attach_individual_to_new_company(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_individual_to_new_company(uuid, jsonb) TO authenticated;
