# Plan : formulaires de connexion en POST et `npm audit fix` (chantier A, 7/12)

Chantier choisi par Vanessa le 7/12 (« A puis B ») : cette petite PR d'abord, puis les tests d'intégration sur
GitHub Actions (B, plan à part).

## Le problème

Un `<form>` sans `method` part en **GET** : le navigateur met chaque champ qui a un `name` dans l'adresse.
Nos formulaires d'authentification sont gérés par React (`react-hook-form`, `onSubmit` + `preventDefault`), mais
ce gestionnaire n'existe qu'une fois le JavaScript chargé (hydratation). Si on clique avant (réseau lent, bundle
qui plante), c'est l'envoi natif du navigateur qui part : `/login?email=…&password=…`.

L'adresse finit alors dans l'historique du navigateur, les journaux de Netlify et de Cloudflare, l'en-tête
`Referer`, et `$current_url` de PostHog. Vu en local le 4/12 (étape O2), noté dans la dette de `mcp-plan.md`.

Formulaires concernés (`src/app/(auth)/`) :

| Formulaire | Champs avec `name` | Risque en GET |
|---|---|---|
| `login/login-form.tsx` | e-mail, mot de passe | mot de passe dans l'adresse |
| `signup/signup-form.tsx` | e-mail, mots de passe | mot de passe dans l'adresse |
| `update-password/page.tsx` | nouveaux mots de passe | mot de passe dans l'adresse |
| `reset-password/reset-password-form.tsx` | e-mail | e-mail dans l'adresse (donnée personnelle) |

Pas concernés : `oauth/consent` (server actions, déjà en POST) ; les deux champs de clé d'IA de
`settings/api-keys-settings.tsx` n'ont pas de `name`, donc rien ne part dans l'adresse.

## Ce qui change

1. `method="post"` sur les 4 formulaires. Rien d'autre dans le code : quand le JavaScript est là, React
   intercepte l'envoi comme avant. Sans JavaScript, le navigateur envoie un POST vers la même page : les champs
   sont dans le corps de la requête, pas dans l'adresse, et la page se réaffiche (personne n'est connecté).
2. `npm audit fix` : seulement `package-lock.json`, `package.json` ne bouge pas. Tout est indirect :
   - `dompurify` 3.4.17 (haute), via `posthog-js` ;
   - `ws` 8.21.1 (haute), via `@supabase/realtime-js` (côté serveur ; le navigateur utilise son WebSocket) ;
   - `cross-spawn` 7.0.6 (critique, Windows seulement), via `eslint` et `posthog-node` ;
   - `minimatch` (moyenne, 7 alertes en cascade), via `eslint` et `typescript-eslint` (outils de dev).
   Pas de `npm audit fix --force` : il pourrait changer une version majeure.

## Choix et compromis

- **`method="post"` plutôt qu'un vrai formulaire sans JavaScript** (server action qui connecte même sans JS) :
  ce serait plus robuste, mais c'est réécrire la connexion pour un cas rare. Ici on ferme la fuite, c'est tout.
- **Pas de bouton désactivé tant que le JS n'est pas chargé** : ça bloque l'envoi, mais la page semble cassée
  sur un réseau lent. Le POST suffit.
- **Compromis** : sans JavaScript, le POST réaffiche la page de connexion sans message d'erreur. C'est le même
  résultat visible qu'aujourd'hui, sans la fuite.
- **Point à vérifier en codant** : la réponse de Next 16 à un POST simple (pas une server action) sur une page.
  Attendu : la page se réaffiche. Si Next renvoie une erreur, je le dirai avant d'aller plus loin.

## Cas de test

| # | Cas | Attendu | Comment |
|---|---|---|---|
| 1 | HTML servi de `/login`, `/signup`, `/update-password`, `/reset-password` | `<form method="post"` sur chacun | `next dev`, `curl` |
| 2 | JS désactivé, envoi de `/login` avec e-mail et mot de passe | requête POST, adresse sans e-mail ni mot de passe, page réaffichée (pas de 500), personne connecté | Playwright, JS coupé |
| 3 | Pareil pour `/signup`, `/update-password` et `/reset-password` | pareil | Playwright, JS coupé |
| 4 | JS actif, champs vides ou e-mail invalide | messages de validation comme avant, aucune requête envoyée | Playwright |
| 5 | JS actif, connexion du Compte Test | connexion et arrivée sur le tableau de bord, comme avant | après mise en ligne (Vanessa, ou navigateur intégré) |
| 6 | `npm audit` | 0 vulnérabilité ; `package.json` inchangé | conteneur |
| 7 | `npm run lint`, `typecheck`, `check`, `build` | OK | conteneur (le build parce que les dépendances changent) |
| 8 | `npm run test:integration` | OK (`ws` est utilisé par supabase-js côté serveur) | Mac de Vanessa |
| 9 | PostHog après mise en ligne (`dompurify` vient de `posthog-js`) | les `$pageview` de filonea.fr arrivent toujours | je regarde dans PostHog |

## Ordre

1. Ce plan, en attente du feu vert.
2. Une PR : les 4 `method="post"`, puis `npm audit fix`, cas 1 à 4 et 6 à 7 dans le conteneur.
3. Vanessa lance le cas 8 ; fusion ; mise en ligne par Vanessa ; cas 5 et 9.
