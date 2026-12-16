# Plan : les testeurs arrivent seuls dans leur liste Brevo

Statut : **à valider par Vanessa** (16/12/2026).

## Besoin

Quand une personne s'inscrit avec un code d'essai (lien `/signup?code=…`), sa fiche Brevo doit arriver
dans « Inscrits Filonea » (liste 3, comme aujourd'hui) **et** dans la liste de sa campagne (« Tester »,
liste 6, pour `testeuses-2026-12`). Sans rien faire à la main.

## Aujourd'hui

- À la confirmation de l'adresse, `syncBrevoContact` (src/lib/brevo.ts) appelle la fonction SQL
  `brevo_contact`, puis envoie la fiche à Brevo avec `listIds: [3]` (numéro écrit en dur).
- Le code d'essai est déjà consommé à ce moment-là (déclencheur sur `billing`), donc on sait si la
  personne vient d'une campagne (`trial_codes.redeemed_by` → `campaign`).

## Proposition

1. **Migration additive** `00116_trial_campaign_brevo_list.sql` :
   - colonne `trial_campaigns.brevo_list_id INT NULL` (la liste Brevo de la campagne, facultative) ;
   - `UPDATE trial_campaigns SET brevo_list_id = 6 WHERE name = 'testeuses-2026-12'` ;
   - `CREATE OR REPLACE` de `brevo_contact` (garde OAuth et contrôle d'accès inchangés) qui renvoie en plus :
     - `list_ids` : `[liste de la campagne]` si la personne a utilisé un code d'une campagne qui en a une, sinon `[]` ;
     - l'attribut `CAMPAGNE` (nom de la campagne, ou vide) pour filtrer aussi par segment dans Brevo.
2. **src/lib/brevo.ts** : `listIds: [3, ...list_ids]` (sans doublon). Brevo **ajoute** aux listes sans
   retirer des autres : une mise à jour ultérieure ne fait jamais sortir quelqu'un de « Tester ».
3. **Brevo** : créer l'attribut texte `CAMPAGNE` (sinon Brevo refuse la fiche entière). Je te donne la
   marche à suivre, à faire **avant** la mise en ligne.
4. Rattrapage : les 2 testeurs actuels sont déjà dans « Tester » (ajoutés à la main le 16/12) ; leur champ
   CAMPAGNE se remplira à leur prochaine synchronisation (modification de profil, paiement…).

**Pourquoi la liste est rangée dans la campagne, en base, et pas dans le code :** pour la prochaine
campagne, il suffira de remplir `brevo_list_id` ; aucun changement de code ni de mise en ligne.

**Hors périmètre (signalé, pas traité ici)** :
- Les fonctions Edge (`stripe-webhook`, `prospection-run`) re-synchronisent avec `[3]` seulement. Pas
  gênant : Brevo ne retire personne d'une liste. Pas de redéploiement Edge nécessaire.
- `A_LANCE_RECHERCHE` reste faux tant que `pipeline_runs.status` n'est jamais `succeeded` (statut des
  recherches mal tenu, vu le 16/12). C'est un autre bug, à traiter à part.

## Mise en ligne

Migration qui **change un comportement** (réécrit `brevo_contact`) : ton OK au moment de la mise en ligne.
Ordre : attribut CAMPAGNE dans Brevo → migration → déploiement du site.

## Cas de test

| # | Cas | Attendu |
|---|-----|---------|
| 1 | Inscription sans code | `list_ids = []`, `CAMPAGNE = ''`, fiche dans la liste 3 seulement |
| 2 | Inscription avec un code `testeuses-2026-12` | `list_ids = [6]`, `CAMPAGNE = 'testeuses-2026-12'`, fiche dans 3 et 6 |
| 3 | Code d'une campagne sans `brevo_list_id` | `list_ids = []`, `CAMPAGNE` rempli |
| 4 | Testeur qui modifie son profil plus tard | reste dans 3 et 6, attributs à jour |
| 5 | Appel par un client OAuth (assistant connecté) | refusé, comme aujourd'hui (oauth_hardening C2) |
| 6 | Appel pour un autre compte par un utilisateur | « Accès refusé », comme aujourd'hui |
| 7 | Attribut CAMPAGNE absent dans Brevo | à éviter : vérifié avant la mise en ligne |
| 8 | Test réel | inscription avec un code de test sur ton compte → fiche visible dans « Tester » |

Tests automatiques : un test SQL (cas 1 à 3, 5, 6) dans `supabase/tests/`, et un `npm run check` sur la
fusion des listes (sans doublon).
