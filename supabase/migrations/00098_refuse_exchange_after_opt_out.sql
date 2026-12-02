-- Opposition RGPD : un échange sortant vers une personne opposée est refusé par la base (2026-12-02)
--
-- La règle existait à plusieurs endroits du code (clic « Envoyé », WhatsApp, séquences LinkedIn) mais manquait
-- au formulaire complet des échanges. Elle vit maintenant dans la base : toutes les portes d'entrée (écrans,
-- Sophie, imports, futur serveur MCP, fonctions serveur) la respectent, sans copie à tenir à jour.
--
-- Refusé : un échange SORTANT lié à une personne opposée, daté de son opposition ou après.
--   - Types concernés : e-mail, message LinkedIn, WhatsApp, appel, rendez-vous (des prises de contact).
--     Une note et un événement de suivi (system_event) ne contactent personne : jamais refusés.
--   - Un échange daté d'avant l'opposition reste de l'historique ; un échange entrant est toujours accepté
--     (la personne a le droit d'écrire).
--   - En modification, le contrôle ne joue que si l'échange devient « effectué » (brouillon envoyé), ou si sa
--     date, la personne ou le sens changent : corriger le texte d'une ancienne ligne reste possible.
--     (Changer le type d'une note en e-mail change aussi son sens : le cas est couvert.)
--
-- Code d'erreur FLOPT : reconnu par src/lib/db-errors.ts, qui affiche « Cette personne ne souhaite plus être
-- contactée ». PostgREST le renvoie en 400.
-- Mesure avant migration (2/12) : 0 échange sortant enregistré après une opposition.
-- Tests : supabase/tests/opt_out_exchanges.sql

CREATE OR REPLACE FUNCTION public.refuse_exchange_after_opt_out()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_opted_out_at timestamptz;
BEGIN
  IF NEW.contact_id IS NULL
     OR NEW.direction IS DISTINCT FROM 'outgoing'
     OR NEW.type NOT IN ('email', 'linkedin_message', 'whatsapp', 'call', 'meeting') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NOT (NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done')
     AND NEW.occurred_at IS NOT DISTINCT FROM OLD.occurred_at
     AND NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id
     AND NEW.direction IS NOT DISTINCT FROM OLD.direction THEN
    RETURN NEW;
  END IF;

  -- Droits de l'appelant : la personne appartient au même compte (clé étrangère composite)
  SELECT opted_out_at INTO v_opted_out_at
    FROM public.company_contacts
   WHERE id = NEW.contact_id;

  IF v_opted_out_at IS NOT NULL AND NEW.occurred_at >= v_opted_out_at THEN
    RAISE EXCEPTION 'Cette personne ne souhaite plus être contactée' USING ERRCODE = 'FLOPT';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.refuse_exchange_after_opt_out() IS
  'Opposition RGPD : refuse un échange sortant (e-mail, LinkedIn, WhatsApp, appel, rendez-vous) vers une personne opposée, daté de son opposition ou après (code FLOPT).';

DROP TRIGGER IF EXISTS refuse_exchange_after_opt_out_trigger ON public.company_interactions;
CREATE TRIGGER refuse_exchange_after_opt_out_trigger
  BEFORE INSERT OR UPDATE ON public.company_interactions
  FOR EACH ROW EXECUTE FUNCTION public.refuse_exchange_after_opt_out();
