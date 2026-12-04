-- =====================================================================
-- Tests : session du jeton encore ouverte, hit_my_mcp_call → session_active (migration 00112, étape O2)
-- =====================================================================
--
-- Tout se passe dans une transaction ANNULÉE à la fin (ROLLBACK). Lancé par npm run test:integration (base
-- locale) ; à la main :
--   docker exec -i <conteneur supabase_db_…> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/mcp_session_active.sql
-- Réussite : la dernière ligne affiche « Session MCP : tous les tests passent ».

BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'session-a@example.invalid', '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'session-b@example.invalid', '{}'::jsonb, now(), now());
INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-00000000a5a1', '00000000-0000-4000-8000-0000000000f1', now(), now()),
  ('00000000-0000-4000-8000-00000000a5b1', '00000000-0000-4000-8000-0000000000f2', now(), now());

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_active boolean;
BEGIN
  -- S1. Session du jeton ouverte : active
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated","session_id":"00000000-0000-4000-8000-00000000a5a1"}', true);
  v_active := (public.hit_my_mcp_call()->>'session_active')::boolean;
  IF v_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'S1 : session ouverte vue fermée (%)', v_active; END IF;

  -- S2. Session d'un autre compte dans le jeton de A : fermée
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated","session_id":"00000000-0000-4000-8000-00000000a5b1"}', true);
  v_active := (public.hit_my_mcp_call()->>'session_active')::boolean;
  IF v_active IS DISTINCT FROM false THEN RAISE EXCEPTION 'S2 : session d''un autre compte acceptée'; END IF;

  -- S3. Pas de session_id : fermée
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
  v_active := (public.hit_my_mcp_call()->>'session_active')::boolean;
  IF v_active IS DISTINCT FROM false THEN RAISE EXCEPTION 'S3 : jeton sans session accepté'; END IF;

  -- S4. session_id illisible : fermée, sans erreur
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated","session_id":"pas-un-uuid''; select 1"}', true);
  v_active := (public.hit_my_mcp_call()->>'session_active')::boolean;
  IF v_active IS DISTINCT FROM false THEN RAISE EXCEPTION 'S4 : session illisible acceptée'; END IF;
END $$;

-- S5. Session supprimée (déconnexion de l'assistant ou de l'app) : fermée
RESET ROLE;
DELETE FROM auth.sessions WHERE id = '00000000-0000-4000-8000-00000000a5a1';
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated","session_id":"00000000-0000-4000-8000-00000000a5a1"}', true);
  v_result := public.hit_my_mcp_call();
  IF (v_result->>'session_active')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'S5 : session supprimée vue ouverte'; END IF;
  -- Le reste de la réponse est inchangé (00110)
  IF NOT (v_result ? 'billing' AND v_result ? 'minute_hits' AND v_result ? 'day_hits') THEN
    RAISE EXCEPTION 'S5 : champs de 00110 manquants (%)', v_result;
  END IF;
END $$;

RESET ROLE;
SELECT 'Session MCP : tous les tests passent' AS resultat;
ROLLBACK;
