-- =====================================================================
-- Base LOCALE : exécuté par le CLI Supabase AVANT les migrations (supabase start, supabase db reset --local).
-- Jamais envoyé à la production (`supabase db push` ne le fait qu'avec --include-roles, à ne pas utiliser).
-- =====================================================================
--
-- Les images Supabase récentes ne donnent plus aux rôles de l'API (anon, authenticated, service_role) les droits
-- de lecture et d'écriture sur les nouvelles tables du schéma public. Le projet en ligne, créé avant ce changement,
-- garde l'ancien réglage par défaut, et les migrations de Filonea comptent dessus (la sécurité par ligne fait le
-- tri). Pour que la base locale se comporte comme la production, mêmes droits par défaut que ceux lus en ligne le
-- 4/12/2026 (pg_default_acl du rôle postgres, schéma public) : tables, séquences, fonctions.

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
