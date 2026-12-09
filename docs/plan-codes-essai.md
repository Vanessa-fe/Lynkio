# Plan : codes d'essai à usage unique (campagne testeuses)

Statut : **à valider par Vanessa** (9/12/2026). Rien n'est codé avant son OK.

## Besoin

- Offrir **1 mois d'essai Pro** à 50 testeuses, avec **un code par personne**, utilisable **une seule fois**.
- Savoir **qui** a utilisé un code, et de **quelle campagne**, pour leur proposer plus tard le **prix de
  l'offre de lancement pendant 1 an** (étape suivante, hors de ce plan).
- Générer les 50 codes simplement.

## Constat : comment l'essai marche aujourd'hui

- L'essai est **géré par Filonea, pas par Stripe** : `billing.trial_ends_at` (14 jours à l'inscription,
  00044), sans carte bancaire. `getAccess()` (`src/lib/billing.ts`) et la base (00045, 00110) donnent Pro tant
  que `trial_ends_at > now()`.
- Si la personne s'abonne pendant l'essai, la fonction `billing` garde les jours restants (`trial_end` Stripe,
  s'il reste plus de 48 h). Allonger `trial_ends_at` suffit donc : le premier prélèvement tombera après le mois.
- Les e-mails du cycle d'essai (Brevo) lisent `FIN_ESSAI` = `trial_ends_at`. Après un code, il faut
  **resynchroniser la fiche Brevo** (`syncBrevoContact`), sinon la testeuse recevrait « votre essai se termine »
  au 14e jour.

**Choix : pas de code promo Stripe.** Pourquoi : l'essai ne passe pas par Stripe, un coupon n'aurait d'effet
qu'au moment de payer, et Stripe ne lie pas un code à un compte Filonea. Allonger `trial_ends_at` réutilise
tout l'existant (accès, bannière, Brevo, maintien de l'essai à l'abonnement).

## Modèle de données (migration additive `00113_trial_codes.sql`)

Table `trial_codes` :

| colonne | type | rôle |
| --- | --- | --- |
| `code` | text PK | ex. `FILO-7KQ2-M9XD` (stocké en majuscules) |
| `campaign` | text not null | cohorte, ex. `testeuses-2026-12` : sert à retrouver les testeuses pour l'offre d'un an |
| `trial_days` | int not null default 30 | durée offerte |
| `expires_at` | timestamptz null | date limite d'utilisation du code (null = pas de limite) |
| `redeemed_by` | uuid **unique** null → `auth.users` on delete set null | compte qui l'a utilisé (un seul code par compte) |
| `redeemed_at` | timestamptz null | quand |
| `created_at` | timestamptz | |

- **RLS activée, aucune policy** : ni le navigateur ni un compte connecté ne lit la table (sinon on pourrait
  lister les codes libres). Tout passe par des fonctions `SECURITY DEFINER`.
- `redeemed_by` unique : une même personne ne peut pas cumuler plusieurs codes.
- Pourquoi la cohorte vit dans `trial_codes` et pas dans `billing` : une seule source de vérité. Pour l'offre
  d'un an : `select redeemed_by from trial_codes where campaign = 'testeuses-2026-12' and redeemed_by is not null`.

Fonctions :

1. `redeem_trial_code(p_code text)` → jsonb, `SECURITY DEFINER`, exécutable par `authenticated` seulement,
   utilise `auth.uid()` (on ne peut pas utiliser un code pour quelqu'un d'autre). En une transaction :
   - refuse si le compte est offert (`exempt`) ou a un abonnement en cours (active, trialing, past_due) ;
   - refuse si le compte a déjà utilisé un code ;
   - `UPDATE trial_codes SET redeemed_by = auth.uid(), redeemed_at = now() WHERE code = upper(p_code) AND
     redeemed_by IS NULL AND (expires_at IS NULL OR expires_at > now()) RETURNING …` : le `WHERE` rend
     l'opération **atomique** (deux clics simultanés : un seul gagne, pas besoin de verrou à la main) ;
   - `billing.trial_ends_at = greatest(trial_ends_at, now() + trial_days)` : on ne raccourcit jamais un
     essai, et les 30 jours partent **du jour où le code est saisi** ;
   - renvoie `{ ok, reason, trial_ends_at }` avec une raison générique (`invalid` pour code inconnu, déjà pris
     ou expiré : on ne dit pas lequel, pour ne pas aider à deviner des codes).
2. `generate_trial_codes(p_campaign, p_count, p_trial_days default 30, p_expires_at default null)` → table de
   codes, exécutable par `service_role` seulement. Vanessa la lance dans l'éditeur SQL de Supabase :
   `select * from generate_trial_codes('testeuses-2026-12', 50, 30, '2027-01-31');` puis copie la colonne
   dans un tableur. Codes tirés de `extensions.gen_random_bytes`, alphabet sans caractères ambigus
   (pas de 0/O, 1/I/L) : 8 caractères sur 31 ≈ 850 milliards de combinaisons pour 50 codes valides.

Compromis signalé : pas de compteur de tentatives ratées. Avec cet espace de codes, deviner un code demanderait
des milliards d'essais ; un compteur ajouterait une table et de la logique pour un risque faible. À ajouter si
on fait un jour des codes courts ou publics.

## Interface

- **Page `/billing` (Abonnement)** : une carte « Vous avez un code d'essai ? » (champ + bouton), visible
  quand il n'y a ni abonnement en cours ni compte offert. Cette page reste ouverte même essai terminé : une
  testeuse inscrite il y a plus de 14 jours peut encore s'en servir.
- **Lien personnel** à envoyer : `https://filonea.fr/billing?code=FILO-7KQ2-M9XD` pré-remplit le champ (la
  testeuse clique sur « Activer », pas d'activation silencieuse au chargement de la page). Si elle n'est pas
  connectée, la redirection vers la connexion garde le `?code=` (aujourd'hui elle le perd).
- Server action `redeemTrialCode` (`src/lib/actions/billing.ts`) : validation Zod (format), appel RPC avec la
  session de la personne, puis `syncBrevoContact`, `revalidatePath`, événement PostHog `trial_code_redeemed`
  (avec `campaign`, pour suivre la campagne).
- Message de succès : « C'est fait : votre essai Pro court jusqu'au 8 janvier 2027. »

Parcours d'une testeuse : elle s'inscrit (14 jours d'essai d'office), puis clique sur son lien (ou saisit le
code dans Paramètres > Abonnement) → 30 jours à partir de ce moment. Hors périmètre : saisir le code dès le
formulaire d'inscription (plus fluide, mais le code devrait survivre à la confirmation de l'adresse e-mail ;
à faire ensuite si les testeuses butent dessus).

## Tests prévus

`npm run check` (logique pure : format et normalisation du code) et test SQL dans `supabase/tests/` (lancé
par la CI sur la PR) :

| # | Cas | Attendu |
| --- | --- | --- |
| 1 | Compte en essai, code valide | ok, `trial_ends_at` ≈ now + 30 j, code lié au compte |
| 2 | Même code par un 2e compte | `invalid`, essai du 2e compte inchangé |
| 3 | Même compte, 2e code valide | `already_used`, 2e code reste libre |
| 4 | Code expiré | `invalid` |
| 5 | Code inconnu | `invalid` |
| 6 | Code en minuscules / avec espaces | accepté (normalisé) |
| 7 | Compte avec abonnement actif | `subscribed`, code reste libre |
| 8 | Compte offert (`exempt`) | `exempt`, code reste libre |
| 9 | Essai déjà plus long que 30 j | `trial_ends_at` inchangé (jamais raccourci), code consommé |
| 10 | Essai terminé depuis longtemps | ok, accès Pro rouvert pour 30 j |
| 11 | `anon` / `authenticated` appelle `generate_trial_codes` | refusé |
| 12 | `authenticated` lit `trial_codes` en direct | 0 ligne (RLS) |
| 13 | `generate_trial_codes(…, 50)` | 50 codes distincts, bon format, bonne campagne |
| 14 | En vrai (Compte Test, après mise en ligne) | lien `/billing?code=` → essai prolongé, fiche Brevo `FIN_ESSAI` à jour |

## Mise en ligne

Migration **additive** (nouvelle table, nouvelles fonctions, rien de modifié) : ton OK avant la mise en ligne.
Ensuite tu génères les codes dans l'éditeur SQL et on fait le cas 14 sur Compte Test.

## Étape suivante (pas dans ce plan)

Offre de lancement pendant 1 an pour la cohorte : coupon Stripe « prix de lancement, durée 12 mois »
appliqué automatiquement au checkout (fonction `billing`) si le compte a un code de la campagne
`testeuses-2026-12`.
