-- =====================================================================
-- Testeurs ajoutés seuls à la liste Brevo de leur campagne (plan docs/plan-brevo-testeurs.md)
-- =====================================================================
--
-- Chaque campagne de codes d'essai peut avoir sa liste Brevo (brevo_list_id). À la synchronisation de la
-- fiche, brevo_contact renvoie cette liste (list_ids) et le nom de la campagne (attribut CAMPAGNE) : la
-- personne arrive dans « Inscrits Filonea » ET dans la liste de sa campagne, sans action manuelle.
-- La liste est rangée en base, pas dans le code : une nouvelle campagne n'a besoin d'aucune mise en ligne.
--
-- Mise en ligne : créer d'abord l'attribut texte CAMPAGNE dans Brevo (sinon Brevo refuse la fiche entière).

ALTER TABLE public.trial_campaigns
  ADD COLUMN brevo_list_id INT CHECK (brevo_list_id > 0);

COMMENT ON COLUMN public.trial_campaigns.brevo_list_id IS
  'Liste Brevo où ajouter les personnes inscrites avec un code de cette campagne (NULL : aucune)';

-- Liste « Tester » (n° 6 dans Brevo, créée par Vanessa le 16/12/2026)
UPDATE public.trial_campaigns SET brevo_list_id = 6 WHERE name = 'testeuses-2026-12';

-- Même fonction que 00111, avec la campagne en plus (garde OAuth et contrôle d'accès inchangés)
CREATE OR REPLACE FUNCTION public.brevo_contact(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  account RECORD;
BEGIN
  IF public.is_oauth_client() THEN
    RAISE EXCEPTION 'Not allowed for connected assistants' USING ERRCODE = '42501';
  END IF;
  IF (SELECT auth.uid()) IS DISTINCT FROM p_user_id AND coalesce((SELECT auth.role()), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accès refusé';
  END IF;

  SELECT
    u.email,
    u.created_at,
    coalesce((u.raw_user_meta_data->>'marketing_opt_in')::boolean, false) AS opt_in,
    p.first_name,
    p.business_name,
    pr.label AS profession,
    b.trial_ends_at,
    b.status,
    b.plan,
    EXISTS (SELECT 1 FROM public.pipeline_runs r WHERE r.user_id = u.id AND r.status = 'succeeded') AS searched,
    -- Un compte ne consomme qu'un code (redeemed_by est UNIQUE)
    tc.campaign,
    camp.brevo_list_id
  INTO account
  FROM auth.users u
  LEFT JOIN public.user_profiles p ON p.id = u.id
  LEFT JOIN public.professions pr ON pr.key = p.profession_key
  LEFT JOIN public.billing b ON b.user_id = u.id
  LEFT JOIN public.trial_codes tc ON tc.redeemed_by = u.id
  LEFT JOIN public.trial_campaigns camp ON camp.name = tc.campaign
  WHERE u.id = p_user_id;

  IF account.email IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'email', account.email,
    'opt_in', account.opt_in,
    -- Listes en plus de « Inscrits Filonea » (ajoutée par l'application)
    'list_ids', CASE WHEN account.brevo_list_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(account.brevo_list_id) END,
    'attributes', jsonb_build_object(
      'PRENOM', coalesce(account.first_name, ''),
      'ENTREPRISE', coalesce(account.business_name, ''),
      'METIER', coalesce(account.profession, ''),
      'DATE_INSCRIPTION', to_char(account.created_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD'),
      'FIN_ESSAI', to_char(account.trial_ends_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD'),
      'STATUT', CASE
        WHEN account.status = 'active' AND account.plan IS NOT NULL THEN 'abonne'
        WHEN account.status = 'trialing' AND account.plan IS NOT NULL THEN 'abonne_essai'
        WHEN account.status IN ('past_due', 'unpaid') THEN 'paiement_echoue'
        WHEN account.status = 'canceled' THEN 'resilie'
        WHEN account.trial_ends_at > now() THEN 'essai'
        ELSE 'essai_termine'
      END,
      'OFFRE', CASE
        WHEN account.status IN ('active', 'trialing', 'past_due') THEN coalesce(account.plan, '')
        ELSE ''
      END,
      'A_LANCE_RECHERCHE', account.searched,
      'CAMPAGNE', coalesce(account.campaign, '')
    )
  );
END;
$function$;
