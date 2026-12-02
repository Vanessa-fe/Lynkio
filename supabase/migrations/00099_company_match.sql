-- Une seule règle pour reconnaître une entreprise déjà suivie (2026-12-02, étape 3 du plan MCP)
--
-- Avant : quatre règles différentes. Formulaire entreprise : site puis SIREN. Nouvelle personne : nom exact.
-- Recherche de Sophie : SIREN (sans tenir compte du pays), site, puis nom, personnes seules comprises.
-- Import CSV : SIREN et site, recalculés en mémoire.
--
-- Maintenant, une fonction SQL, appelée aussi bien par Next (écrans, futur MCP) que par les fonctions
-- Supabase (Deno). Pour chaque candidat, dans l'ordre :
--   1. même identifiant officiel dans le même pays → « registration » (certain)
--   2. même domaine de site                        → « domain » (certain)
--   3. même nom comparable                         → « name » (probable), seulement :
--      - parmi les organisations (une personne seule n'est pas une entreprise homonyme) ;
--      - si rien ne se contredit : la fiche n'a pas un autre identifiant officiel, ni un autre site,
--        ni un autre pays que le candidat.
-- Les deux premiers critères sont ceux que la base impose déjà (index uniques uq_companies_registration et
-- uq_companies_domain) : l'application et la base sont d'accord. Le nom est un indice faible (« Dupont Bâtiment »
-- peut exister à Lyon et à Lille) : dernier recours, et jamais contre un identifiant ou un site différents.
-- Ce qu'on fait d'une correspondance (refuser, réutiliser la fiche, l'ignorer) dépend de la porte d'entrée :
-- voir docs/mcp-plan.md, étape 3.
--
-- Nom comparable : minuscules, sans accents, sans ponctuation, sans formes juridiques françaises, belges et
-- courantes en francophonie (« SARL Dupont », « Dupont S.A.R.L. », « DUPONT » et « Dupont Sàrl » se valent).
--
-- Le domaine du site est calculé par website_domain_of(), qui calcule aussi la colonne générée
-- companies.website_domain : une seule définition (avant, la même expression était recopiée en TypeScript
-- et en Deno). Recalcul vérifié avant migration : 0 différence sur les fiches existantes.
--
-- Tests : supabase/tests/company_match.sql

-- ---------------------------------------------------------------------------------------------------------
-- 1. Domaine d'un site : « https://www.Dupont.fr/contact » → « dupont.fr »
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.website_domain_of(p_website text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT NULLIF(lower(regexp_replace(regexp_replace(btrim(p_website), '^(https?://)?(www\.)?', '', 'i'), '[/:?#].*$', '')), '')
$$;

COMMENT ON FUNCTION public.website_domain_of(text) IS
  'Domaine d''un site (sans protocole, www, chemin ni port). Calcule companies.website_domain.';

-- Même expression qu'avant : la colonne est recalculée à l'identique, l'index unique est reconstruit
ALTER TABLE public.companies ALTER COLUMN website_domain SET EXPRESSION AS (public.website_domain_of(website));

-- ---------------------------------------------------------------------------------------------------------
-- 2. Nom comparable : « SARL Boulangerie Lefèvre » → « boulangerie lefevre »
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.company_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT NULLIF(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    replace(replace(translate(lower(p_name),
      'àáâãäåāăąçćčďđèéêëēėęěğìíîïīįıłñńňòóôõöøōőřśšşťţùúûüūůűųýÿžźż',
      'aaaaaaaaacccddeeeeeeeegiiiiiiilnnnoooooooorsssttuuuuuuuuyyzzz'), 'œ', 'oe'), 'æ', 'ae'),
    '\.', '', 'g'),                -- S.A.R.L. → sarl
    '[^a-z0-9]+', ' ', 'g'),       -- apostrophes, tirets, &, ponctuation → espace
    -- Formes juridiques, en mots entiers (« Sasha » reste « sasha »)
    --   France : sa, sas, sasu, sarl, eurl, snc, sci, scp, scm, scop, sca, scs, sem, selarl, selas, selafa,
    --            selca, gie, gaec, earl, ei, eirl
    --   Belgique : srl, sprl, sprlu, sc, scrl, scri, scomm, commv, asbl, vzw, nv, bv, bvba, cv, cvba
    --   Ailleurs en francophonie et à l'international : inc, ltee, ltd, llc, gmbh (sàrl et sa déjà couverts)
    '\m(sa|sas|sasu|sarl|eurl|snc|sci|scp|scm|scop|sca|scs|sem|selarl|selas|selafa|selca|gie|gaec|earl|ei|eirl'
      '|srl|sprl|sprlu|sc|scrl|scri|scomm|commv|asbl|vzw|nv|bv|bvba|cv|cvba|inc|ltee|ltd|llc|gmbh)\M', ' ', 'g'),
    '\s+', ' ', 'g')), '')
$$;

COMMENT ON FUNCTION public.company_name_key(text) IS
  'Nom d''entreprise comparable : minuscules, sans accents, ponctuation ni formes juridiques (FR, BE…). NULL si rien ne reste.';

-- ---------------------------------------------------------------------------------------------------------
-- 3. Entreprises déjà suivies, pour une liste de candidats
-- ---------------------------------------------------------------------------------------------------------
-- p_candidates : tableau JSON d'objets { name, website, registration_id, country, exclude_id }, tous facultatifs.
--   registration_id : déjà normalisé côté TypeScript (normalizeRegistrationId : SIREN, BCE…) ; ici, seuls
--   espaces et ponctuation sont retirés. country : code ISO (FR par défaut pour l'identifiant officiel ;
--   inconnu = pas de contrainte de pays sur le nom). exclude_id : la fiche elle-même, en modification.
-- Renvoie au plus une ligne par candidat (index à partir de 0, comme un tableau JavaScript).
--
-- SECURITY INVOKER (par défaut) : avec les droits de la personne connectée, la RLS ne laisse voir que ses
-- fiches, quel que soit p_user_id. Avec service_role (recherche de Sophie), p_user_id filtre le compte.
CREATE OR REPLACE FUNCTION public.match_companies(p_user_id uuid, p_candidates jsonb)
RETURNS TABLE (candidate_index integer, company_id uuid, company_name text, matched_by text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH candidates AS (
    SELECT (c.ordinality - 1)::integer AS idx,
           NULLIF(upper(regexp_replace(c.value ->> 'registration_id', '[^[:alnum:]]', '', 'g')), '') AS reg,
           NULLIF(upper(btrim(c.value ->> 'country')), '') AS country,
           public.website_domain_of(c.value ->> 'website') AS domain,
           public.company_name_key(c.value ->> 'name') AS name_key,
           NULLIF(c.value ->> 'exclude_id', '')::uuid AS exclude_id
      FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(p_candidates) = 'array' THEN p_candidates ELSE '[]'::jsonb END
           ) WITH ORDINALITY AS c(value, ordinality)
  ),
  mine AS (
    SELECT co.id, co.name, co.kind, co.country, co.registration_id, co.website_domain, co.created_at,
           public.company_name_key(co.name) AS name_key
      FROM public.companies co
     WHERE co.user_id = p_user_id
  ),
  matches AS (
    SELECT ca.idx, m.id, m.name, 'registration' AS matched_by, 1 AS rank, m.created_at
      FROM candidates ca
      JOIN mine m ON m.registration_id = ca.reg AND m.country = COALESCE(ca.country, 'FR')
     WHERE ca.reg IS NOT NULL AND m.id IS DISTINCT FROM ca.exclude_id
    UNION ALL
    SELECT ca.idx, m.id, m.name, 'domain', 2, m.created_at
      FROM candidates ca
      JOIN mine m ON m.website_domain = ca.domain
     WHERE ca.domain IS NOT NULL AND m.id IS DISTINCT FROM ca.exclude_id
    UNION ALL
    SELECT ca.idx, m.id, m.name, 'name', 3, m.created_at
      FROM candidates ca
      JOIN mine m ON m.name_key = ca.name_key
     WHERE ca.name_key IS NOT NULL
       AND m.id IS DISTINCT FROM ca.exclude_id
       AND m.kind = 'organization'
       -- Rien ne se contredit (égaux, ils auraient été reconnus aux critères 1 et 2)
       AND (m.registration_id IS NULL OR ca.reg IS NULL)
       AND (m.website_domain IS NULL OR ca.domain IS NULL)
       AND (ca.country IS NULL OR m.country = ca.country)
  )
  SELECT DISTINCT ON (idx) idx, id, name, matched_by
    FROM matches
   ORDER BY idx, rank, created_at
$$;

COMMENT ON FUNCTION public.match_companies(uuid, jsonb) IS
  'Règle unique des doublons : identifiant officiel, puis site, puis nom comparable sans contradiction. Une ligne au plus par candidat.';

REVOKE EXECUTE ON FUNCTION public.match_companies(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_companies(uuid, jsonb) TO authenticated, service_role;
