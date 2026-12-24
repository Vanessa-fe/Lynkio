# Avancement : serveur MCP de Filonea

Point au **5 décembre 2026, vers 17 h 20 (heure de Paris)**. Ce document dit où on en est, quelles décisions ont été
prises et ce qui vient ensuite. Le détail de chaque étape (cas de test, migrations, résultats) est dans
[mcp-plan.md](mcp-plan.md) ; l'avancement général du produit dans [avancement.md](avancement.md).

## Le but

Les assistants des utilisatrices (Claude, ChatGPT…) lisent et écrivent dans leur CRM Filonea, avec leurs droits.
Exemple : « ajoute cette mission dans Filonea et programme une relance jeudi ».

## Où on en est

Le serveur MCP est **en ligne** sur `https://filonea.fr/api/mcp` (version 0.4.0, PR #228, mise en ligne le 4/12 à
12 h 31). Il ne s'ouvre pas encore aux utilisatrices. La protection des données des prompts (O0) et le durcissement
des jetons OAuth (O1) sont en ligne ; la page de consentement et « Assistants connectés » (O2) sont en ligne ; les métadonnées (O3) sont en ligne ; le serveur OAuth de Supabase est activé
(O4) et **Claude s'y connecte par OAuth** (O5, réussi le 5/12 vers 0 h). Le jeton de session
(`scripts/jeton-test.mjs`) reste utile pour les tests.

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
| 10 bis | Contrôle d'un appel en un aller-retour (`hit_my_mcp_call`, 00110) ; journal écrit après la réponse | #231 |
| O0 | Données des prompts neutralisées (`_shared/prompt-data.ts`) dans `sophie-chat`, `draft-message`, `company-deep-dive`, `linkedin-posts` | #234 |
| O1 | Jetons OAuth limités à ce que fait le MCP : base (00111), 12 fonctions Edge, app Next ; tests avec un vrai jeton OAuth local | #236, #238 |
| — | Syntaxe des fonctions Edge vérifiée par `npm run check` | #241 |
| O2 | Page `/oauth/consent`, « Paramètres > Assistants connectés », déconnexion immédiate (00112, appliquée le 4/12), « Déconnexion » de l'app limitée à l'appareil | #243 |

Chaque étape a été testée en vrai (en local puis en production) ; migrations 00098 à 00111 appliquées avec feu vert.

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
- Les données écrites par un assistant (qui peuvent venir d'une page web) sont traitées comme des données dans les
  prompts de Sophie : délimiteurs neutralisés plutôt que refusés (O0).
- Un jeton OAuth (claim `client_id`) ne fait que ce que font les outils MCP (O1) :
  - base : règles RLS **restrictives** sur toutes les tables (lire/ajouter/modifier le CRM, jamais supprimer ;
    lecture seule des réglages lus par le score ; 28 tables fermées), garde dans 10 fonctions `SECURITY DEFINER` ;
  - la liste autorisée suit aussi les déclencheurs lancés par une écriture du MCP (score, signaux du site) : sans
    eux, le score d'une fiche créée par un assistant changeait sans erreur ;
  - fonctions Edge : 403 `oauth_not_allowed` ; app : un cookie avec un jeton OAuth = pas connecté ;
  - API Auth (mot de passe, e-mail, MFA) : déjà fermée par Supabase (2.198+), rien à faire ;
  - écartés : un contrôle global `db_pre_request` (une erreur casserait toute l'app) et un hook de jeton (ne bloque
    pas l'API REST).
- Toute nouvelle table ou fonction `SECURITY DEFINER` doit avoir une décision pour les jetons OAuth : sinon
  `supabase/tests/oauth_hardening.sql` échoue.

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
- Avant de redéployer une fonction Edge : `npm run check` (il vérifie leur syntaxe, que le typecheck ne couvre pas).
  Commande : `npx supabase@2 functions deploy <nom> --project-ref kifzcqxasqpcstujihqt --use-api`.
- Navigateur intégré : sur `localhost`, session du Compte Test ; sur `filonea.fr`, session du compte de Vanessa.
  En ligne, lectures seulement, sauf accord.

## Tests

- `npm run check` : 278 tests (règles pures, syntaxe des fonctions Edge).
- `npm run test:integration` : base Supabase **locale** (Docker), sans lien avec la production. Remet la base à zéro,
  relance les fonctions Edge locales, lance Next branché sur elle (avec 60 ms de retard par échange, comme en ligne),
  crée quatre comptes et vérifie l'isolation des comptes (40 appels entrelacés), le journal de chaque compte, le refus
  d'un compte en essai expiré, puis un **vrai jeton OAuth** du serveur OAuth local : outils MCP permis (score
  identique), tout le reste refusé ; enfin `supabase/tests/oauth_hardening.sql`.
  La base locale doit tourner avec la même version d'Auth que la production (2.199, `supabase/.temp/gotrue-version`)
  et le serveur OAuth local activé (`supabase/config.toml`, local seulement).
- Autres tests SQL (`supabase/tests/*.sql`) : encore lancés sur la base en ligne, dans des transactions annulées.

## Ce qui reste (dette et améliorations notées)

- **Temps ajouté par le contrôle d'un appel** : contrôle en un aller-retour (#231, 00110 appliquée). Mesuré en production le 4/12. Les régions de Netlify sont payantes :
  pas de changement pour l'instant ; Vanessa envisage plus tard un VPS (Next près de Supabase, à Londres).
- Passer aussi dans la CI les 10 autres tests SQL de `supabase/tests/` (`cron_secret.sql` à adapter, il lit le Vault).
- Sophie calcule encore ses heures avec Paris écrit en dur : la faire passer par l'horloge du compte.
- « Dernier échange » d'une fiche avancé par les événements de Filonea, et pas recalculé après une suppression.
- Compte de test B créé en production le 4/12 : à garder ou à supprimer (décision de Vanessa).
- Le reste de la dette est listé dans [mcp-plan.md](mcp-plan.md#dette-technique-repérée-non-corrigée-sauf-mention).

## Prochaine étape

**Codes d'essai pour la campagne testeuses (9/12)** (plan : [plan-codes-essai.md](plan-codes-essai.md), validé v2
par Vanessa le 9/12 ; PR #256)
- Migration additive `00113_trial_codes.sql` : table `trial_codes` (RLS sans policy), code appliqué par la base à la
  création de la ligne `billing` (lu dans `raw_user_meta_data.trial_code`), `trial_code_available` (formulaire),
  `redeem_trial_code` (rattrapage page Abonnement), `generate_trial_codes` (service_role, éditeur SQL).
- Décisions : 30 jours **depuis l'inscription, à la place des 14** (demande de Vanessa) ; pas de code promo Stripe
  (l'essai ne passe pas par Stripe) ; cohorte = `trial_codes.campaign` (pour l'offre de lancement d'un an) ;
  `redeemed_at` fait foi pour « consommé » (un compte supprimé ne libère pas son code).
- Lien à envoyer : `https://filonea.fr/signup?code=FILO-XXXX-XXXX`. **Prérequis** : inscriptions ouvertes
  (`NEXT_PUBLIC_SIGNUPS_OPEN=true` dans Netlify + « Allow new users to sign up » dans Supabase).
- Tests : `supabase/tests/trial_codes.sql` (dans `npm run test:integration`), `trial-codes.check.ts`.
- Correctif 00114 (PR suivante) : 00113 oubliait la règle OAuth de 00111 (CI rouge après la fusion de #256, cas C1/C2) ;
  ajout de `oauth_denied` sur `trial_codes` et de la garde `is_oauth_client()` dans les deux fonctions appelables.
  **Ne pas mettre en ligne #256 sans 00114.**
- Plafond et script (00115, PR suivante) : `trial_campaigns` (testeuses-2026-12 = 50 codes, jusqu'au 31/1/2027),
  trigger qui refuse tout code au-delà, `npm run codes:essai -- testeuses-2026-12` → `codes-essai/*.csv` (ignoré par Git).
- 9/12 ~14 h 10 (Paris) : 00113, 00114 et 00115 appliquées en prod (OK de Vanessa). La 00115 l'a été **sans sa ligne
  `DROP FUNCTION public.generate_trial_codes(TEXT, INT, INT, TIMESTAMPTZ)`** (le serveur Supabase demandait une
  confirmation impossible à donner) : Vanessa lance cette ligne dans l'éditeur SQL, la prod rejoint alors le fichier.
  Sans elle, l'ancienne fonction reste mais ne peut pas dépasser le plafond (trigger).
- Reste : mise en ligne du site (OK de Vanessa), génération par le script, cas 14 en vrai avec une
  adresse jetable. Ensuite : offre de lancement 1 an pour la cohorte (coupon Stripe 12 mois au checkout).
- Types : seules `redeem_trial_code` et `trial_code_available` ajoutées à la main dans `database.generated.ts`
  (pas de Docker ici) ; `npm run supabase:generate-types` après la mise en ligne complétera le reste.

**Chantier A (7/12) : formulaires d'authentification en POST + `npm audit fix`** (plan :
[plan-securite-connexion.md](plan-securite-connexion.md), validé par Vanessa le 7/12)
- Fait : `method="post"` sur connexion, inscription, mot de passe oublié et nouveau mot de passe ; `npm audit fix`
  (lock seulement, 10 alertes → 0). Sans JS, les 3 pages testables en local (Playwright) envoient un POST, rien dans
  l'adresse, page réaffichée (200) ; avec JS, la validation reste côté client. Lint, typecheck, check, build OK.
- Décision : pas de connexion sans JavaScript (server action) ni de bouton bloqué avant hydratation, on ferme la
  fuite avec un attribut. `/update-password` vérifié par le code seulement (redirige sans session en local).
- Tests d'intégration OK sur le Mac de Vanessa ; PR #254 fusionnée et mise en ligne par Vanessa le 7/12 vers 10 h 45 ;
  connexion du Compte Test OK. PostHog : aucun événement tant que la bannière cookies n'est pas acceptée
  (`opt_out_capturing_by_default`), donc cas 9 non observable sans visiteur qui accepte.

**Chantier B (7/12) : contrôles de chaque PR sur GitHub Actions** (plan : [plan-ci-integration.md](plan-ci-integration.md),
validé avec lint/typecheck/check en plus ; PR #255)
- `.github/workflows/integration.yml`, deux jobs à chaque PR vers `main` (et bouton « Run workflow ») : lint +
  typecheck + `npm run check` (~1 min) ; `npm run test:integration` sur Supabase local (~3 min 20). Lecture seule,
  aucun secret, annulation du test précédent à chaque push.
- Trouvé au premier passage : sans `supabase link`, la CLI prend Auth v2.193.0, qui laisse un jeton OAuth changer
  l'e-mail (200). Le Mac, lié à la prod, prenait v2.199.0. Décision : le workflow écrit les versions de la prod dans
  `supabase/.temp/` (relevées le 7/12). **À mettre à jour quand Supabase met la prod à jour** (`cat supabase/.temp/*-version`).
- Prochaine étape possible : rendre le check obligatoire avant fusion (réglage GitHub, Vanessa).

**O6, connecteur ouvert aux utilisatrices (PR #249, en ligne le 5/12)** : guide public `/connecter-assistant-ia` (générique
depuis la PR #251, ancienne adresse `/connecter-claude` redirigée), carte « Connecter un assistant IA »
dans Assistants connectés, encart dans Aide, section « Assistants IA connectés » de la politique
de confidentialité (texte de Vanessa, avec les écritures ajoutées). Guide suivi par Vanessa dans claude.ai le 5/12
vers 10 h 40 : ça fonctionne. La feuille de route MCP OAuth (O0 à O6) est terminée.
Règle : ne jamais présenter le connecteur comme réservé à Claude (« serveur MCP », « assistant IA » ; noms
seulement pour le SEO). Mention sur l'accueil et les tarifs (PR #251, mise en ligne par Vanessa le 5/12 vers
17 h 20 ; elle a vérifié que tout fonctionne). Suite possible : suivre
`mcp_guide_url_copied` et `mcp_tool_calls` dans PostHog, ou la dette listée plus haut.

Avant O6 : Pistes notées : regarder de plus près l'audience des jetons OAuth (voir ci-dessous) ;
ouvrir le serveur aux utilisatrices (page d'aide « Connecter Claude ») ; la dette listée plus haut.

**Preuve en production du refus des jetons OAuth (PR #248) : réussie le 5/12 vers 9 h 45**
- `scripts/oauth-prod-check.mjs`, lancé par Vanessa sur le Compte Test : les 11 cas passent (MCP permis ; suppression,
  tables fermées, RPC gardées, fonctions Edge, cookie de l'app, changement d'e-mail refusés ; « Déconnecter » coupe
  le jeton). Fiche témoin supprimée par le script ; le client « Vérification Filonea (prod) » reste dans Supabase.
- Choix : accord donné par l'API des boutons de `/oauth/consent` (mot de passe du Compte Test), pour avoir une
  session témoin qui prouve que le cookie fabriqué est bien formé. `delete-account` non appelée en prod.
- Contenu d'un vrai jeton (piste 2) : `aud = authenticated`, `scope = email`, pas de `resource`, `iss` = Auth Supabase.
  Le jeton n'est donc pas lié à `https://filonea.fr/api/mcp` : sa limite vient du claim `client_id` (O1), pas de
  l'audience. Risque faible (tout ce qui n'est pas MCP le refuse, prouvé ici), à revoir si Supabase ajoute `resource`.

## Détail des étapes du 4/12

**O4 et O5, serveur OAuth activé et test dans Claude : réussis le 4/12 au soir**
- O4 (Vanessa, tableau de bord Supabase, 4/12 vers 23 h 55) : OAuth Server activé, Authorization Path
  `/oauth/consent`, Site URL `https://filonea.fr`, enregistrement dynamique (DCR) activé après lecture de
  l'avertissement de Supabase (risques couverts par O1 et O2 : site de retour en gras sur la page, jeton limité aux
  outils MCP, déconnexion immédiate). Fiche OAuth en ligne à la racine
  (`/.well-known/oauth-authorization-server/auth/v1`) : `issuer` identique à celui publié par filonea.fr,
  `registration_endpoint` présent, PKCE `S256`, portées `openid profile email phone offline_access`.
- O5 (Vanessa, claude.ai, 5/12 vers 0 h) : « Ajouter un connecteur personnalisé » avec `https://filonea.fr/api/mcp` :
  OAuth détecté, enregistrement automatique (DCR), nom « Filonea » lu dans le document O3. Page de consentement :
  « Claude demande l'accès », compte affiché, retour vers **claude.ai**, listes « Il pourra / ne pourra pas ».
  « Autoriser » puis, dans Claude : `whoami` (prénom, activité, fuseau Europe/Paris, date du 5/12 juste après
  minuit) et `list_follow_ups_due` (aucune relance) répondent. Claude apparaît dans « Paramètres > Assistants
  connectés ». Test fait sur le compte de Vanessa, pas sur le Compte Test.
- Pas encore vérifié en production : le refus d'un vrai jeton OAuth hors du MCP (base, fonctions Edge, cookie),
  prouvé seulement en local (O1) ; le contenu du jeton (audience `authenticated`, pas de `resource` connu).

**O3, métadonnées OAuth du serveur MCP (PR #245) : en ligne le 4/12**
- Fait : `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728 : `resource`, `authorization_servers` = Supabase
  `/auth/v1`, `bearer_methods_supported`, CORS ouvert, cache 1 h) ; le 401 de `/api/mcp` donne son adresse
  (`resource_metadata`). Logique pure dans `src/lib/mcp/resource-metadata.ts`.
- Décisions : adresses construites depuis `SITE_URL` et `NEXT_PUBLIC_SUPABASE_URL`, jamais depuis l'hôte de la
  requête (un `Host` trafiqué ne change rien) ; pas de document à la racine (la RFC lie le document à l'adresse exacte
  de la ressource) ; pas de `scopes_supported` (nos droits viennent de la RLS et d'O1) ; pas de `@supabase/server`
  (pensé pour Deno, un paquet de plus pour 30 lignes).
- Point ouvert : la spec MCP demande de vérifier que le jeton a été émis pour `/api/mcp` (RFC 8707) ; les jetons
  Supabase ont toujours `aud = authenticated`. Risque faible grâce à O1. À vérifier en O5 sur un vrai jeton.
- Tests : `npm run check` 287/287 ; route vérifiée avec `next dev` (cas 1 à 6 et 10) ;
  `npm run test:integration` OK (Mac, 4/12 à 23 h 43) avec `metadata-checks.mjs`. En local, la fiche OAuth de
  Supabase n'est pas servie à la racine (limite de Kong) mais à `/auth/v1/.well-known/openid-configuration`, que la
  spec fait aussi essayer ; `issuer` identique à celui publié.
- En ligne le 4/12 vers 23 h 45 (22 h 45 UTC), vérifié par Vanessa avec `curl` : le document renvoie
  `resource` = `https://filonea.fr/api/mcp` et `authorization_servers` = Supabase `/auth/v1` ; le 401 de `/api/mcp`
  porte `resource_metadata`. Reste à vérifier après O4 : la fiche OAuth à la racine de `supabase.co`.

**O2, consentement et assistants connectés (PR #243) : en ligne le 4/12**
- Fait : page `/oauth/consent` (nom de l'assistant, site de retour en gras, compte, ce qu'il pourra / ne pourra
  pas faire ; « Autoriser » et « Refuser » en server actions ; essai terminé : seul « Refuser ») ; phrase « autoriser
  un assistant » sur `/login` ; « Paramètres > Assistants connectés » (liste, « Déconnecter » avec confirmation) ;
  00112 : `hit_my_mcp_call()` rend `session_active`, `/api/mcp` répond 401 dès que la session du jeton n'existe
  plus ; « Déconnexion » de l'app en portée `local`.
- Décisions : déconnexion immédiate par la base (même aller-retour, pas de temps ajouté) plutôt qu'un appel à l'API
  Auth ; pas de logo de l'assistant (adresse choisie par lui) ; « Déconnexion » en portée `local` (choix de Vanessa
  le 4/12) : en `global`, elle coupait aussi Claude (constaté en local : sessions OAuth supprimées, jeton de
  rafraîchissement refusé), compromis : elle ne ferme plus les autres appareils. L'identifiant de demande de
  Supabase n'est pas un UUID (32 caractères alphanumériques) : validation adaptée.
- Tests : `npm run check` 282/282 (dont `consent-copy.check.ts` : chaque outil MCP a sa ligne sur la page) ;
  `npm run test:integration` OK avec les cas O2 (`consent-checks.mjs`) et deux tests SQL de plus
  (`mcp_session_active.sql`, `mcp_call_gate.sql` réparé : il échouait depuis O1 sur `rate_limits`). Sans la garde,
  le test échoue bien (200 au lieu de 401). Parcours fait dans le navigateur sur la base locale : connexion qui garde
  la demande, page, « Autoriser » (retour avec code et state), liste (heure de Paris), « Déconnecter », puis
  « Déconnexion » de l'app sans couper un autre assistant.
- 00112 appliquée en production le 4/12 vers 23 h 30 (22 h 30 UTC), feu vert de Vanessa : la fonction en ligne
  était identique à 00110 avant (même empreinte), elle est identique à la base locale testée après ; droits
  inchangés ; test `mcp_session_active.sql` réussi en ligne (transaction annulée, aucune trace) ; le serveur MCP en
  ligne (ancien code) répond toujours (`whoami` 200 avec le Compte Test).
- PR #243 fusionnée le 4/12 à 23 h 22 (22 h 22 UTC) ; code mis en ligne par Vanessa. Vérifié en ligne avec le
  Compte Test : `/oauth/consent` dit « Demande plus valable » (serveur OAuth coupé jusqu'à O4), « Assistants
  connectés » s'ouvre (carte dans Paramètres, « Aucun assistant connecté », aucune erreur dans la console),
  `/api/mcp` : `whoami` 200 avec la session (journal `ok`), 401 sans jeton. « Déconnexion » non cliquée en ligne
  (vérifiée en local) pour garder le Compte Test connecté.
- Vu en testant (défaut déjà présent, pas corrigé) : le formulaire de connexion, envoyé avant le chargement du
  JavaScript, part en GET avec l'e-mail et le mot de passe dans l'adresse (pas de `method="post"`). Petite PR à part.
- Pour tester Next sur la base locale dans le navigateur : la clé PostHog vide fait planter l'hydratation en
  développement (erreur voulue de `instrumentation-client.ts`) ; donner une clé factice.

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

## Passage au VPS (Coolify), 16/12

- Copie de test de Filonea sur Coolify (projet « Filonea », app `filonea`), identique à filonea.fr sur les pages
  publiques, `/login`, `/api/mcp` et le relais PostHog. Rien de basculé. Détail et plan : [migration-coolify.md](migration-coolify.md), PR #260 (brouillon).
- Décision : Dockerfile sans `COPY public/` (le dépôt n'en a pas). PR non fusionnée avant la bascule, car
  `output: 'standalone'` change la construction Netlify.
- 16/12 ~7 h 50 (Paris) : **bascule faite**. Vanessa a recopié 3 secrets (Brevo, Hunter, PostHog ; France Travail
  n'est plus utilisé) et changé le DNS chez OVH : filonea.fr et filonea.com en A 151.80.87.155, www en CNAME vers le
  domaine nu. Certificats Let's Encrypt émis pour les 4 noms (jusqu'au 16/3/2027). Pages, redirections www/.com/http,
  `/api/mcp` (401 + métadonnées OAuth), relais PostHog vérifiés. Erreurs « failed-to-find-server-action » juste après
  la bascule : pages ouvertes avant, construites par Netlify (se règle au rechargement).
- Mise en ligne désormais : fusion dans `main` puis déploiement Coolify (app `filonea`). `scripts/mettre-en-ligne.sh`
  (Netlify) n'est plus la mise en ligne : à adapter dans une PR séparée. Site Netlify gardé une semaine (retour arrière).
- Reste : connexion avec le Compte Test et MCP OAuth vérifiés par Vanessa (la session du navigateur avait expiré).
- 16/12 ~8 h 30 (Paris) : mise en ligne adaptée à Coolify (PR suivante) : `scripts/mettre-en-ligne.sh --prod` lance
  le déploiement de `main` par l'API Coolify, attend la fin et contrôle `/`, `/login`, `/api/mcp`. Déploiement
  automatique à chaque fusion **coupé** dans Coolify (comme sur Netlify) : Vanessa garde la main sur la mise en ligne.
  CLAUDE.md à jour (Coolify, DNS OVH sans Cloudflare).

## Inscription bloquée à plus de 12 secteurs, 16/12

- Cause (PostHog, 9/12 16 h 55 Paris) : 4 refus `ZodError` « 12 secteurs au plus » sur `complete_onboarding`. Le
  sélecteur de secteurs n'avait pas de limite, et le message (vague) s'affichait en haut d'une longue page.
- Fait (PR #262, sans migration) : `MAX_SECTOR_GROUPS = 12` partagé par le schéma et `SectorPicker` (secteurs grisés à
  12, phrase d'explication), message de la règle renvoyé par `completeOnboarding` (sans exception PostHog), erreur
  affichée au-dessus du bouton. Plan et cas de test : [plan-onboarding-secteurs.md](plan-onboarding-secteurs.md).
- Décision : pas de bouton « Tous les secteurs » (contredirait la limite de 12 ; « tous » voudrait dire « sans filtre
  secteur », un autre comportement de recherche).
- Ensuite : mise en ligne par Vanessa, puis écrire aux deux personnes bloquées. Retours de Kenza à traiter à part
  (zone « France entière / distanciel », lien « Voir tous les secteurs » peu visible, libellé du métier
  « Assistanat / Gestion » pour les commerciaux), et les deux bugs notés (suivi des recherches auto, Brevo
  `A_LANCE_RECHERCHE`).

## Testeurs ajoutés seuls à leur liste Brevo, 16/12

- Fait : chaque campagne de codes d'essai peut avoir sa liste Brevo (`trial_campaigns.brevo_list_id`, migration
  00116) ; `brevo_contact` renvoie cette liste et l'attribut `CAMPAGNE`. À l'inscription avec un code
  `testeuses-2026-12`, la fiche arrive dans « Inscrits Filonea » (3) et « Tester » (6). Plan :
  [plan-brevo-testeurs.md](plan-brevo-testeurs.md).
- Décision : liste rangée en base plutôt que dans le code, pour qu'une nouvelle campagne n'ait besoin d'aucune
  mise en ligne. Les fonctions Edge ne sont pas modifiées (Brevo n'enlève personne d'une liste).
- Autour : questionnaire testeurs (Google Form Solynk + brouillons Brevo 9 et 10) ; repéré `A_LANCE_RECHERCHE`
  toujours faux car `pipeline_runs.status` n'atteint jamais `succeeded` pour une testeuse (bug à traiter à part).
- Prochaine étape : créer l'attribut texte CAMPAGNE dans Brevo, puis appliquer 00116 (OK de Vanessa) et mettre
  en ligne ; test réel avec un code sur le compte de Vanessa.

## Hébergeur dans les pages légales, 24/12

- Fait : OVH SAS remplace Netlify dans les mentions légales (nom, adresse, téléphone) et OVHcloud dans la politique de
  confidentialité ; registre `rgpd-revue.md` mis à jour. Les conditions gardent leur date du 5/12 (texte inchangé).
- Reste : mise en ligne par Vanessa ; noter le centre de données du VPS dans `rgpd-revue.md` ; archiver le DPA OVHcloud.
