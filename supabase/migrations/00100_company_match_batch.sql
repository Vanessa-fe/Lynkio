-- Règle unique des doublons, étendue aux lignes d'un même fichier (2026-12-02, étape 3.4 du plan MCP)
--
-- L'import CSV doit reconnaître une entreprise déjà suivie (une fiche), mais aussi une entreprise répétée plus
-- haut dans le même fichier, qui n'existe pas encore en base. Plutôt qu'une seconde version de la règle en
-- TypeScript pour les lignes du fichier, la règle elle-même compare maintenant chaque candidat à deux sortes de
-- références : les fiches du compte, et les candidats qui le précèdent dans le lot.
--
-- - company_match_candidates() : lecture des candidats (une seule définition du SIREN, du pays, du domaine et du
--   nom comparable).
-- - match_company_refs() : le cœur de la règle (critères de la migration 00099, inchangés). Pour chaque candidat,
--   toutes ses références, chacune avec son meilleur critère, classées par préférence (1 = la meilleure) :
--   critère le plus sûr d'abord, une fiche avant une ligne du fichier, puis la plus ancienne.
-- - match_companies() : réécrite au-dessus du cœur, résultats identiques (la meilleure fiche par candidat, jamais
--   une ligne du lot). Vérifié : supabase/tests/company_match.sql passe sans modification.
--
-- Ce que l'import fait d'une ligne du fichier rapprochée (rejoindre la fiche qu'elle a créée, ou la fiche
-- existante qu'elle a rejointe) dépend de son parcours : décidé en TypeScript, pas ici.
--
-- Migration : deux fonctions nouvelles (additif) et match_companies réécrite sans changement de résultat.
-- Tests : supabase/tests/company_match.sql et supabase/tests/company_match_batch.sql

-- ---------------------------------------------------------------------------------------------------------
-- 1. Lecture des candidats
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.company_match_candidates(p_candidates jsonb)
RETURNS TABLE (idx integer, reg text, country text, domain text, name_key text, exclude_id uuid)
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT (c.ordinality - 1)::integer,
         NULLIF(upper(regexp_replace(c.value ->> 'registration_id', '[^[:alnum:]]', '', 'g')), ''),
         NULLIF(upper(btrim(c.value ->> 'country')), ''),
         public.website_domain_of(c.value ->> 'website'),
         public.company_name_key(c.value ->> 'name'),
         NULLIF(c.value ->> 'exclude_id', '')::uuid
    FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(p_candidates) = 'array' THEN p_candidates ELSE '[]'::jsonb END
         ) WITH ORDINALITY AS c(value, ordinality)
$$;

COMMENT ON FUNCTION public.company_match_candidates(jsonb) IS
  'Candidats de la règle des doublons : identifiant officiel, pays, domaine et nom comparables, fiche à exclure.';

-- ---------------------------------------------------------------------------------------------------------
-- 2. Cœur de la règle : fiches du compte et candidats précédents du lot
-- ---------------------------------------------------------------------------------------------------------
-- SECURITY INVOKER (par défaut) : avec les droits de la personne connectée, la RLS ne laisse voir que ses
-- fiches ; avec service_role, p_user_id filtre le compte.
CREATE OR REPLACE FUNCTION public.match_company_refs(p_user_id uuid, p_candidates jsonb)
RETURNS TABLE (
  candidate_index integer,
  preference integer,
  matched_by text,
  company_id uuid,      -- fiche du compte…
  company_name text,
  earlier_index integer -- …ou candidat plus haut dans le lot
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH candidates AS MATERIALIZED (
    SELECT * FROM public.company_match_candidates(p_candidates)
  ),
  refs AS MATERIALIZED (
    SELECT co.id AS company_id, co.name AS company_name, NULL::integer AS ref_idx, co.created_at,
           co.kind, co.country, co.registration_id AS reg, co.website_domain AS domain,
           public.company_name_key(co.name) AS name_key
      FROM public.companies co
     WHERE co.user_id = p_user_id
    UNION ALL
    SELECT NULL, NULL, c.idx, NULL, 'organization', c.country, c.reg, c.domain, c.name_key
      FROM candidates c
  ),
  matches AS (
    -- 1. même identifiant officiel dans le même pays (FR par défaut)
    SELECT ca.idx, ca.exclude_id, r.company_id, r.company_name, r.ref_idx, r.created_at, 1 AS rank
      FROM candidates ca
      JOIN refs r ON r.reg = ca.reg AND COALESCE(r.country, 'FR') = COALESCE(ca.country, 'FR')
     WHERE ca.reg IS NOT NULL
    UNION ALL
    -- 2. même domaine de site
    SELECT ca.idx, ca.exclude_id, r.company_id, r.company_name, r.ref_idx, r.created_at, 2
      FROM candidates ca
      JOIN refs r ON r.domain = ca.domain
     WHERE ca.domain IS NOT NULL
    UNION ALL
    -- 3. même nom comparable, organisations seulement, sans contradiction
    SELECT ca.idx, ca.exclude_id, r.company_id, r.company_name, r.ref_idx, r.created_at, 3
      FROM candidates ca
      JOIN refs r ON r.name_key = ca.name_key
     WHERE ca.name_key IS NOT NULL
       AND r.kind = 'organization'
       AND (r.reg IS NULL OR ca.reg IS NULL)
       AND (r.domain IS NULL OR ca.domain IS NULL)
       AND (ca.country IS NULL OR r.country IS NULL OR r.country = ca.country)
  ),
  best AS (
    -- Une seule ligne par référence : son critère le plus sûr. Un candidat ne se compare qu'aux candidats
    -- qui le précèdent, jamais à lui-même ni à la fiche exclue.
    SELECT DISTINCT ON (m.idx, COALESCE(m.company_id::text, 'ligne ' || m.ref_idx)) m.*
      FROM matches m
     WHERE (m.ref_idx IS NULL OR m.ref_idx < m.idx)
       -- (une ligne du lot n'a pas de fiche : NULL IS DISTINCT FROM NULL serait faux)
       AND (m.company_id IS NULL OR m.company_id IS DISTINCT FROM m.exclude_id)
     ORDER BY m.idx, COALESCE(m.company_id::text, 'ligne ' || m.ref_idx), m.rank
  )
  SELECT b.idx,
         (row_number() OVER (PARTITION BY b.idx ORDER BY b.rank, b.ref_idx IS NOT NULL, b.created_at, b.ref_idx))::integer,
         (ARRAY['registration', 'domain', 'name'])[b.rank],
         b.company_id,
         b.company_name,
         b.ref_idx
    FROM best b
$$;

COMMENT ON FUNCTION public.match_company_refs(uuid, jsonb) IS
  'Cœur de la règle des doublons : pour chaque candidat, les fiches du compte et les candidats précédents qui lui correspondent, par préférence.';

REVOKE EXECUTE ON FUNCTION public.match_company_refs(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_company_refs(uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 3. match_companies, au-dessus du cœur (mêmes résultats qu'en 00099 ; ses droits sont conservés)
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_companies(p_user_id uuid, p_candidates jsonb)
RETURNS TABLE (candidate_index integer, company_id uuid, company_name text, matched_by text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT ON (r.candidate_index) r.candidate_index, r.company_id, r.company_name, r.matched_by
    FROM public.match_company_refs(p_user_id, p_candidates) r
   WHERE r.company_id IS NOT NULL
   ORDER BY r.candidate_index, r.preference
$$;
