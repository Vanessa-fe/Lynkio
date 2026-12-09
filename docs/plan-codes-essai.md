# Plan : codes d'essai à usage unique (campagne testeuses)

Statut : **validé par Vanessa le 9/12/2026 (v2)**, codé dans la PR #256.

v2 : les 30 jours **remplacent** les 14 jours et partent **de l'inscription** (demande de Vanessa) ; le code se
saisit donc dans le formulaire d'inscription.

## Besoin

- Offrir **1 mois d'essai Pro** (au lieu de 14 jours) à 50 testeuses, avec **un code par personne**,
  utilisable **une seule fois**. Les 30 jours démarrent **le jour de l'inscription**.
- Savoir **qui** a utilisé un code, et de **quelle campagne**, pour leur proposer plus tard le **prix de
  l'offre de lancement pendant 1 an** (étape suivante, hors de ce plan).
- Générer les 50 codes simplement.

## Constat : comment l'essai marche aujourd'hui

- L'essai est **géré par Filonea, pas par Stripe** : `billing.trial_ends_at` (14 jours, ligne créée avec le
  profil, 00044), sans carte bancaire. `getAccess()` (`src/lib/billing.ts`) et la base (00045, 00110) donnent
  Pro tant que `trial_ends_at > now()`.
- Si la personne s'abonne pendant l'essai, la fonction `billing` garde les jours restants (`trial_end` Stripe,
  s'il reste plus de 48 h). Fixer `trial_ends_at` suffit donc : le premier prélèvement tombera après le mois.
- Les e-mails du cycle d'essai (Brevo) lisent `FIN_ESSAI` = `trial_ends_at`. La fiche Brevo est créée à la
  confirmation de l'adresse, donc après le code : elle aura directement la bonne date.
- Next.js n'a pas de clé `service_role` (et une vérification l'interdit côté MCP). À l'inscription, sans
  confirmation de l'adresse, il n'y a pas encore de session : l'application ne peut pas écrire pour la personne.

**Choix : pas de code promo Stripe.** L'essai ne passe pas par Stripe, un coupon n'agirait qu'au paiement, et
Stripe ne lie pas un code à un compte Filonea.

**Choix : le code voyage dans les métadonnées de l'inscription**, comme l'accord marketing
(`options.data.trial_code` dans `supabase.auth.signUp`), et c'est **la base qui l'applique** au moment où la
ligne `billing` est créée. Pourquoi : ça marche même sans session (adresse pas encore confirmée), sans clé
secrète dans Next, et c'est atomique. Alternative écartée : appliquer le code après la confirmation de
l'adresse (il faudrait le garder quelque part entre-temps, et la testeuse aurait 14 jours en attendant).

## Modèle de données (migration additive `00113_trial_codes.sql`)

Table `trial_codes` :

| colonne | type | rôle |
| --- | --- | --- |
| `code` | text PK | ex. `FILO-7KQ2-M9XD` (stocké en majuscules) |
| `campaign` | text not null | cohorte, ex. `testeuses-2026-12` : sert à retrouver les testeuses pour l'offre d'un an |
| `trial_days` | int not null default 30 | durée de l'essai, comptée depuis l'inscription |
| `expires_at` | timestamptz null | date limite d'utilisation du code (null = pas de limite) |
| `redeemed_by` | uuid **unique** null → `auth.users` on delete set null | compte qui l'a utilisé (un seul code par compte) |
| `redeemed_at` | timestamptz null | quand |
| `created_at` | timestamptz | |

- **RLS activée, aucune policy** : personne ne lit la table depuis le navigateur. Tout passe par des fonctions
  `SECURITY DEFINER`.
- Cohorte pour l'offre d'un an : `select redeemed_by from trial_codes where campaign = 'testeuses-2026-12'
  and redeemed_by is not null`. Une seule source de vérité, rien de recopié dans `billing`.

Fonctions et trigger :

1. **`apply_trial_code(p_user_id, p_code)`** (interne, appelable par personne d'autre que les fonctions
   ci-dessous). En une transaction :
   - `UPDATE trial_codes SET redeemed_by = p_user_id, redeemed_at = now() WHERE code = upper(trim(p_code))
     AND redeemed_by IS NULL AND (expires_at IS NULL OR expires_at > now()) RETURNING trial_days` : le `WHERE`
     rend l'opération **atomique** (deux inscriptions simultanées avec le même code : une seule gagne) ;
   - `billing.trial_ends_at = date d'inscription (auth.users.created_at) + trial_days` (jamais plus court que
     l'essai actuel). Avec un code saisi à l'inscription : **inscription + 30 jours, pas 14 + 30**.
2. **Trigger `AFTER INSERT ON billing`** (nouveau, l'existant n'est pas modifié) : lit
   `auth.users.raw_user_meta_data->>'trial_code'` ; s'il y en a un, appelle `apply_trial_code`. Un code
   invalide n'empêche jamais l'inscription (14 jours normaux).
3. **`trial_code_available(p_code)`** → boolean, appelable avant l'inscription : sert seulement à afficher
   « code invalide ou déjà utilisé » dans le formulaire au lieu d'inscrire la personne avec 14 jours sans le
   lui dire. La vraie règle reste dans le trigger.
4. **`redeem_trial_code(p_code)`** → jsonb, pour `authenticated` (`auth.uid()`), rattrapage depuis la page
   Abonnement si la testeuse s'est inscrite sans code. Même calcul (inscription + 30 jours). Refusé si
   abonnement en cours, compte offert, code déjà utilisé par ce compte, ou si les 30 jours depuis
   l'inscription sont déjà passés (le code n'est alors **pas** consommé).
5. **`generate_trial_codes(p_campaign, p_count, p_trial_days default 30, p_expires_at default null)`**,
   `service_role` seulement. Dans l'éditeur SQL de Supabase :
   `select * from generate_trial_codes('testeuses-2026-12', 50, 30, '2027-01-31');` puis copie dans un
   tableur. Codes tirés de `extensions.gen_random_bytes`, alphabet sans caractères ambigus (pas de 0/O,
   1/I/L) : 8 caractères sur 31 ≈ 850 milliards de combinaisons pour 50 codes valides.

Compromis signalé : `trial_code_available` est appelable sans être connecté, et il n'y a pas de compteur de
tentatives. Avec cet espace de codes, en trouver un au hasard demanderait des milliards d'essais ; un
compteur ajouterait une table pour un risque faible. À revoir si on fait un jour des codes courts ou publics.

## Interface

- **Formulaire d'inscription** : champ facultatif « Code d'essai » (replié derrière « J'ai un code »).
- **Lien personnel** à envoyer : `https://filonea.fr/signup?code=FILO-7KQ2-M9XD` ouvre l'inscription avec le
  champ déjà rempli et visible. C'est le parcours principal : rien à taper.
- Server action `signup` : Zod (format du code), `trial_code_available`, puis `signUp` avec
  `data.trial_code`. Événement PostHog `user_signed_up` enrichi de `campaign`.
- **Page `/billing`** : carte « Vous avez un code d'essai ? » (rattrapage), visible sans abonnement en cours ni
  compte offert. Après un code, resynchronisation Brevo (`syncBrevoContact`), la fiche existant déjà.
- Message après inscription : inchangé (confirmer l'adresse) ; la bannière d'essai affichera 30 jours.

## Tests prévus

`npm run check` (format et normalisation du code) et test SQL dans `supabase/tests/` (lancé par la CI) :

| # | Cas | Attendu |
| --- | --- | --- |
| 1 | Inscription avec code valide | `trial_ends_at` = inscription + 30 j (pas 44), code lié au compte |
| 2 | Inscription avec un code déjà pris | inscription OK, 14 jours, code inchangé |
| 3 | Inscription avec code expiré ou inconnu | inscription OK, 14 jours |
| 4 | Code en minuscules / avec espaces | accepté (normalisé) |
| 5 | Deux inscriptions simultanées, même code | une seule obtient 30 jours |
| 6 | Formulaire avec code invalide | message d'erreur, aucun compte créé |
| 7 | Rattrapage `/billing`, inscrite il y a 3 jours | ok, fin = inscription + 30 j |
| 8 | Rattrapage, 2e code sur le même compte | `already_used`, 2e code reste libre |
| 9 | Rattrapage, inscrite il y a plus de 30 jours | `too_late`, code reste libre |
| 10 | Rattrapage avec abonnement actif / compte offert | refusé, code reste libre |
| 11 | `anon` / `authenticated` appelle `generate_trial_codes` ou `apply_trial_code` | refusé |
| 12 | `authenticated` lit `trial_codes` en direct | 0 ligne (RLS) |
| 13 | `generate_trial_codes(…, 50)` | 50 codes distincts, bon format, bonne campagne |
| 14 | En vrai, après mise en ligne : inscription d'une adresse de test via le lien | essai de 30 jours, `FIN_ESSAI` Brevo = inscription + 30 j |

## Mise en ligne

Migration **additive** (nouvelle table, nouvelles fonctions, nouveau trigger, rien de réécrit) : ton OK avant
la mise en ligne. Le cas 14 demande une nouvelle inscription (adresse jetable), pas Compte Test. Ensuite tu
génères les vrais codes dans l'éditeur SQL.

## Étape suivante (pas dans ce plan)

Offre de lancement pendant 1 an pour la cohorte : coupon Stripe « prix de lancement, durée 12 mois »
appliqué automatiquement au checkout (fonction `billing`) si le compte a un code de la campagne
`testeuses-2026-12`.

## Ajout du 9/12 : script de génération et plafond par campagne (migration 00115)

Demande de Vanessa : un script plutôt que la requête à la main, et jamais plus de 50 codes.

- Table `trial_campaigns` (nom, `max_codes`, durée, date limite), RLS + `oauth_denied`. `testeuses-2026-12` y est
  déclarée : 50 codes, 30 jours, utilisables jusqu'au 31 janvier 2027 inclus (heure de Paris).
- Trigger `BEFORE INSERT ON trial_codes` : refuse un code au-delà du plafond, ou d'une campagne non déclarée,
  même inséré à la main. La ligne de la campagne est verrouillée (`FOR UPDATE`) : deux générations simultanées
  ne peuvent pas dépasser le plafond à elles deux.
- `generate_trial_codes(campagne)` remplace la version de 00113 : complète jusqu'au plafond et renvoie tous les
  codes. Relancée, elle ne crée rien et redonne les mêmes codes.
- `node scripts/generer-codes-essai.mjs testeuses-2026-12` (ou `npm run codes:essai -- testeuses-2026-12`) :
  passe par la CLI Supabase liée (aucune clé à taper), écrit `codes-essai/testeuses-2026-12.csv` (code, déjà
  utilisé, lien d'inscription), dossier ignoré par Git.
- Tests ajoutés : 15 (relance = mêmes codes), 16 (51e code refusé), 16 bis (campagne complétée en partie),
  17 (campagne inconnue refusée).
