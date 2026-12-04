-- rls_auto_enable est la fonction de l'événement ensure_rls (RLS activée sur chaque nouvelle table) :
-- personne n'a à l'appeler par l'API. Alerte du conseiller de sécurité Supabase.
--
-- La fonction est créée par la plateforme Supabase dans le projet en ligne ; une base locale neuve (supabase start,
-- tests d'intégration) ne l'a pas. Rendue tolérante le 4/12/2026 : même effet en ligne (déjà appliquée, jamais
-- rejouée), sans erreur en local.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END;
$$;
