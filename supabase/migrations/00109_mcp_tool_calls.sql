-- Journal des appels d'outils du serveur MCP (2026-12-04, étape 10 du plan MCP)
--
-- Une ligne par appel d'outil d'un assistant : qui, quand, quel outil, réussite ou non, code d'erreur, durée,
-- application cliente. JAMAIS les arguments (ni noms, ni contenus, ni e-mails). Sert à suivre l'usage, à repérer
-- les erreurs des assistants, et à compter les appels du mois (index compte + date).
--
-- Droits : chaque compte lit ses propres lignes (future page « Assistants connectés ») et ajoute les siennes (le
-- serveur MCP écrit avec le jeton de l'utilisatrice, jamais avec service_role) ; personne ne modifie ni ne
-- supprime une ligne. Purge : lignes de plus de 90 jours, chaque nuit à 3 h 35 UTC (4 h 35 à Paris en hiver,
-- 5 h 35 en été), après les purges existantes.
--
-- Migration : additive (une table, ses droits, un index, une fonction de purge, une tâche planifiée qui ne touche
-- que cette table).
-- Tests : supabase/tests/mcp_tool_calls.sql

CREATE TABLE public.mcp_tool_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Nom de l'outil (« unknown » pour un outil qui n'existe pas : le nom demandé n'est pas recopié)
  tool text NOT NULL CHECK (tool ~ '^[a-z_]{1,64}$'),
  ok boolean NOT NULL,
  -- invalid_input, not_found, duplicate, opted_out, rate_limited, account_inactive, unknown_tool, unexpected…
  error_code text CHECK (error_code ~ '^[a-z_]{1,40}$'),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 0 AND 600000),
  -- Application de l'assistant (« filonea-session » pour un jeton de session, identifiant OAuth ensuite)
  client_id text CHECK (char_length(client_id) <= 200),
  CONSTRAINT mcp_tool_calls_error_when_failed CHECK (ok = (error_code IS NULL))
);

COMMENT ON TABLE public.mcp_tool_calls IS
  'Journal des appels d''outils MCP (sans les arguments) : outil, réussite, code d''erreur, durée, application. Purgé à 90 jours.';

-- Compter les appels d'un compte sur une période (mois en cours, dernier appel)
CREATE INDEX mcp_tool_calls_user_created ON public.mcp_tool_calls (user_id, created_at DESC);

ALTER TABLE public.mcp_tool_calls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own MCP calls" ON public.mcp_tool_calls
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Users log their own MCP calls" ON public.mcp_tool_calls
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
-- Ni modification ni suppression : aucune règle, et aucun droit

REVOKE ALL ON public.mcp_tool_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.mcp_tool_calls TO authenticated;

CREATE FUNCTION public.purge_old_mcp_tool_calls()
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH removed AS (
    DELETE FROM public.mcp_tool_calls WHERE created_at < now() - INTERVAL '90 days' RETURNING 1
  )
  SELECT count(*)::integer FROM removed;
$$;

COMMENT ON FUNCTION public.purge_old_mcp_tool_calls() IS 'Supprime les appels MCP de plus de 90 jours (tâche pg_cron nocturne).';

REVOKE EXECUTE ON FUNCTION public.purge_old_mcp_tool_calls() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('mcp-tool-calls-retention', '35 3 * * *', $$ SELECT public.purge_old_mcp_tool_calls(); $$);
