# Avancement : serveur MCP de Filonea

Point au **4 décembre 2026, vers 15 h (heure de Paris)**. Ce document dit où on en est, quelles décisions ont été
prises et ce qui vient ensuite. Le détail de chaque étape (cas de test, migrations, résultats) est dans
[mcp-plan.md](mcp-plan.md) ; l'avancement général du produit dans [avancement.md](avancement.md).

## Le but

Les assistants des utilisatrices (Claude, ChatGPT…) lisent et écrivent dans leur CRM Filonea, avec leurs droits.
Exemple : « ajoute cette mission dans Filonea et programme une relance jeudi ».

## Où on en est

Le serveur MCP est **en ligne** sur `https://filonea.fr/api/mcp` (version 0.4.0, PR #228, mise en ligne le 4/12 à
12 h 31). Il ne s'ouvre pas encore aux utilisatrices : il manque l'accès par OAuth (O1 à O5) et la protection des
données des prompts (O0). Aujourd'hui, on l'appelle avec un jeton de session du Compte Test (`scripts/jeton-test.mjs`).

### Ce qui est fait (2 au 4 décembre)

| Étape | Contenu | PR |
|---|---|---|
| 1 à 4 | Opposition RGPD dans la base ; couche de services (`src/lib/services`) partagée par les écrans, Sophie et le MCP ; une seule règle de doublons ; services relances, échanges, personnes, entreprises, démarche | #205 à #215 |
| 4 bis | Secret partagé pour les appels planifiés de pg_cron (gardé dans Vault, jamais la valeur dans le dépôt : [secrets.md](secrets.md)) | #216, #217 |
| 5 | Traçabilité : lien de l'annonce (`source_url`), provenance « via un assistant IA » (`origin`, `created_via` = `mcp`) | #218 |
| 6, 6 bis | Lectures partagées (vue `reminders_open`, recherche `search_prospects`) ; « aujourd'hui » calculé à un seul endroit, la base, dans le fuseau du compte | #219 à #222 |
| 7 | Squelette du serveur : jeton vérifié, contexte lié au jeton (RLS), outil `whoami`, jamais de `service_role` | #223 |
| — | Contrôle de mise en ligne : `scripts/mettre-en-ligne.sh` refuse un dossier pas à jour avec GitHub (`--verifier`) | #224 |
| 8 | Lectures : `search_prospects`, `get_prospect`, `list_follow_ups_due` | #225 |
| 9A | Écritures datées : `schedule_follow_up`, `log_interaction` ; horloge du compte (`account_clock`) | #226 |
| 9B | `create_prospect` : entreprise, personne ou les deux, avec la mission, en une seule écriture | #227 |
| 10 | Limites par offre, compte inactif refusé, journal des appels `mcp_tool_calls` (sans les arguments) ; tests d'intégration sur une base Supabase locale | #228 |

Chaque étape a été testée en vrai (Compte Test, en local puis en production) ; migrations 00098 à 00109
appliquées avec feu vert.

### Les outils du serveur

| Outil | Rôle |
|---|---|
| `whoami` | Compte connecté et date du jour dans son fuseau |
| `search_prospects` | Retrouver des fiches (nom, site, SIREN, personne), même règle que les doublons |
| `get_prospect` | Lire une fiche : entreprise, suivi, personnes, derniers échanges, relances |
| `list_follow_ups_due` | Relances du jour et en retard (ou des N prochains jours) |
| `create_prospect` | Ajouter une fiche avec sa mission ; déjà suivie → rien n'est écrit, la fiche est renvoyée |
| `schedule_follow_up` | Programmer une relance à 9 h dans le fuseau du compte ; doublon renvoyé |
| `log_interaction` | Noter un échange ; la fiche avance comme dans l'app ; doublon de 10 minutes renvoyé |

## Décisions prises

**Sécurité**
- Jamais de `service_role` dans le serveur MCP : chaque requête utilise un client lié au jeton de l'utilisatrice.
- Un refus de jeton ne dit que « invalid_token », jamais la raison.
- Une personne qui ne souhaite plus être contactée n'a aucune coordonnée dans les réponses, et tout message sortant
  vers elle est refusé par la base.
- Les données écrites par un assistant (qui peuvent venir d'une page web) seront traitées comme des données dans
  les prompts de Sophie avant l'ouverture aux utilisatrices (O0).

**Règles métier**
- Une seule règle des doublons (SIREN, site, même nom), partagée par l'app, Sophie, l'import et le MCP.
- « Aujourd'hui », « en retard » et l'heure d'une relance sont calculés par la base, dans le fuseau du compte.
- Relance : d'aujourd'hui à un an ; échange : d'un an en arrière à aujourd'hui ; messages d'erreur avec la date du jour.
- Doublons d'écriture : relance identique (même fiche, jour, titre) et échange identique en moins de 10 minutes
  renvoyés au lieu d'être recréés ; « même nom dans la même fiche » réservé au MCP.
- Textes limités : titre 200, objet 300, contenu et notes 5 000 caractères.
- Limites par offre (Essentiel et Pro) : 60 appels d'outils par minute, 1 000 par jour ; compte sans accès refusé
  avec le message de l'app.

**Façon de travailler**
- Une PR à la fois ; tableau des cas avant de coder ; vrais tests avant chaque PR.
- Chaque migration demande le feu vert de Vanessa : additive avant la mise en ligne, celle qui change un comportement
  au moment de la mise en ligne.
- Depuis le 4/12, Claude fusionne les PR dont la conception est validée et les tests réussis ; Vanessa met en ligne
  (`git pull --ff-only`, `scripts/mettre-en-ligne.sh --verifier`, puis `--prod`).
- Les heures sont données en heure de Paris.

## Tests

- `npm run check` : 263 tests des règles pures.
- `npm run test:integration` : base Supabase **locale** (Docker), sans lien avec la production. Remet la base à zéro,
  lance Next branché sur elle (avec 60 ms de retard par échange, comme en ligne), crée trois comptes et vérifie
  l'isolation des comptes (40 appels entrelacés), le journal de chaque compte et le refus d'un compte en essai expiré.
- Tests SQL (`supabase/tests/*.sql`) : encore lancés sur la base en ligne, dans des transactions annulées.

## Ce qui reste (dette et améliorations notées)

- **Temps ajouté par le contrôle d'un appel** : contrôle en un aller-retour (#231, 00110 appliquée). Mesuré en production le 4/12. Les régions de Netlify sont payantes :
  pas de changement pour l'instant ; Vanessa envisage plus tard un VPS (Next près de Supabase, à Londres).
- Faire tourner `npm run test:integration` sur GitHub Actions à chaque PR ; y passer aussi les tests SQL
  (`cron_secret.sql` à adapter).
- Sophie calcule encore ses heures avec Paris écrit en dur : la faire passer par l'horloge du compte.
- « Dernier échange » d'une fiche avancé par les événements de Filonea, et pas recalculé après une suppression.
- Compte de test B créé en production le 4/12 : à garder ou à supprimer (décision de Vanessa).
- Le reste de la dette est listé dans [mcp-plan.md](mcp-plan.md#dette-technique-repérée-non-corrigée-sauf-mention).

## Prochaine étape

**O0, données des prompts (#234 fusionnée ; 4 fonctions redéployées par Vanessa le 4/12)**
- Fait : `_shared/prompt-data.ts` (`promptData` : `<` et `>` remplacés par `‹` et `›`, `#` en début de ligne par
  `＃` ; `promptLine` : en plus, tout sur une ligne). Branché dans `sophie-chat` (consignes, résumé, choix des
  outils), `draft-message` (contenu de chaque section, champs d'une ligne, règle « données » étendue à la fiche et
  au destinataire), `company-deep-dive` (bloc entreprise et profil) et `linkedin-posts` (texte des posts).
- Décisions : neutraliser plutôt que refuser (l'IA lit toujours la donnée) ; `signal-advisor`,
  `strategy-assistant` (réglages de la freelance seulement) et `sophie-digest` (nombres) laissés tels quels.
  Compromis : un vrai `<` tapé par l'utilisatrice arrive à l'IA sous la forme `‹`.
- Tests : `prompt-data.check.ts` (7 tests, dont un prompt complet de Sophie et de `draft-message` piégés),
  `npm run check` 271/271, typecheck OK. 
- En ligne le 4/12 : `sophie-chat`, `draft-message`, `company-deep-dive`, `linkedin-posts` redéployées. Vérifié
  sur le Compte Test (fiche IMPACT & CO) : Sophie répond avec les bonnes données (« & » intact) et un brouillon
  d'e-mail est rédigé normalement (non enregistré).
- Ensuite : O1 à O5 (OAuth).

**O1, durcissement des jetons OAuth (PR #236 et #238) : en ligne le 4/12**
- Fait : 00111 (`is_oauth_client()`, règles RLS restrictives sur les 44 tables, garde dans 10 fonctions
  `SECURITY DEFINER`, droits retirés sur `rate_limits`) ; garde `_shared/oauth-guard.ts` dans 12 fonctions Edge ;
  `getAuthUser` et le middleware traitent un cookie avec jeton OAuth comme « pas connecté ».
- Décisions : liste autorisée élargie à ce que lisent et écrivent les déclencheurs du MCP (score, signaux) ; un oubli
  faussait le score sans erreur. Contrôle global `db_pre_request` écarté (une erreur casserait toute l'app).
  L'API Auth refuse déjà les jetons OAuth (Supabase 2.198+), rien à faire.
- Tests : `npm run test:integration` avec un vrai jeton OAuth du serveur OAuth local (activé dans
  `supabase/config.toml`, local seulement), test SQL `oauth_hardening.sql`, `npm run check` 276/276. Sans la garde,
  `delete-account` supprimait le compte avec un jeton OAuth (vu en local).
- 00111 **appliquée en production le 4/12** (feu vert de Vanessa) : empreintes des 64 règles et des fonctions
  identiques à la base locale testée ; `oauth_hardening.sql` réussi en ligne (transaction annulée, aucune trace) ;
  l'app en ligne fonctionne pour le Compte Test (fiches, compteurs).
- PR #236 fusionnée le 4/12 à 17 h 12 (16 h 12 UTC) ; code Next mis en ligne par Vanessa. Vérifié en ligne le 4/12 :
  tableau de bord ouvert avec une session normale, `/api/mcp` répond (`whoami` et `search_prospects` en 200, sans
  écriture).
- 12 fonctions Edge redéployées le 4/12 entre 17 h 22 et 17 h 24 (16 h 22 à 16 h 24 UTC), feu vert de Vanessa. Incident : le script
  d'ajout de la garde avait placé l'import au milieu d'un import sur plusieurs lignes dans `company-deep-dive` et
  `signal-advisor` ; Supabase a refusé leur déploiement (l'ancienne version est restée en ligne, rien de cassé).
  Corrigé par #238, puis redéployées. Ni le typecheck (qui ne couvre pas `supabase/functions`) ni le test local
  (qui n'appelle pas ces deux fonctions) ne l'avaient vu ; la syntaxe de toutes les fonctions a été vérifiée avec
  l'analyseur TypeScript.
- Vérifié en ligne : les 12 fonctions actives avec leur nouvelle version ; avec une session normale,
  `sophie-digest` passe la garde (404 « Bilan introuvable » pour un bilan inexistant), `company-deep-dive` et
  `signal-advisor` démarrent et répondent (demande vide refusée normalement).
- Reste : le refus d'un vrai jeton OAuth en production (base, fonctions Edge, cookie, API Auth) ne pourra être
  vérifié qu'en O5, une fois le serveur OAuth activé (O4).
- Ajouté le 4/12 (demandé par Vanessa) : `src/lib/__checks__/edge-syntax.check.ts` vérifie dans `npm run check` la
  syntaxe de tous les fichiers de `supabase/functions` (analyseur TypeScript, sans les types). Il échoue bien sur la
  version cassée de `signal-advisor` (ligne 19). À lancer avant tout redéploiement de fonction.
  Aucun jeton OAuth n'existe avant O4, donc l'ordre est sans risque.
- Ensuite : O2 (page `/oauth/consent` et « Assistants connectés »).

**Contrôle des appels en un aller-retour (#231 fusionnée ; 00110 appliquée en production le 4/12)**
- Fait : `hit_my_mcp_call()` (00110, additive) compte l'appel (minute, jour ; mêmes seaux qu'avant) et rend
  l'abonnement, en un seul aller-retour au lieu de deux ; la décision reste dans Next (`getAccess`, `PLAN_LIMITS`).
  Le journal est écrit après la réponse (`after` de Next) ; la durée notée reste celle de l'appel.
- Décisions : la règle d'accès n'est pas recopiée en SQL (une seule source, `getAccess`) ; compromis, un compte sans
  accès fait aussi monter ses compteurs (sans effet). Base injoignable : on laisse passer, comme avant.
- Tests : `npm run check`, `npm run test:integration` (journal relu jusqu'à 5 s, puisqu'il arrive après la réponse),
  `supabase/tests/mcp_call_gate.sql` sur la base locale : OK.
- 00110 appliquée en production le 4/12 (test SQL en ligne réussi, transaction annulée), code en ligne le 4/12.
- Mesure en production le 4/12 à 15 h 55 (14 h 55 UTC), Compte Test, 10 appels `whoami` à la suite depuis le
  navigateur : les 10 lignes du journal sont arrivées (`after` marche sous Netlify). Durée notée (contrôle + outil) :
  médiane 599 ms (285 à 1 023). Vu du navigateur : 774 ms pour un appel, 215 ms pour la liste des outils (sans
  contrôle ni base). Pas de série « avant » comparable en production (deux appels isolés : 816 et 1 476 ms) : le gain
  exact n'est pas chiffré. Prochain levier : les régions de Netlify et de Supabase (Londres).

**Ensuite, au choix de Vanessa :** O0, les données des prompts (neutraliser les délimiteurs dans tout texte placé
dans un prompt de Sophie : `sophie-chat`, `draft-message`, `company-deep-dive`), obligatoire avant l'ouverture.

Ensuite : **O1 à O5**, l'accès par OAuth (durcissement, page de consentement, « Assistants connectés »,
métadonnées, réglages Supabase), puis le test dans Claude avec le Compte Test.
