# Filonea : passage de Netlify au VPS (Coolify)

Point au **16 décembre 2026, 7 h 55 (heure de Paris)**. **Basculé** le 16/12 vers 7 h 50 : filonea.fr est servi par le VPS.

## Ce qui est en place

- Coolify (https://coolify.solynk.fr), projet « Filonea », app `filonea` (uuid `eoghbwdy2shbcw1dspzgtu58`),
  construite depuis la branche `claude/project-thread-iwjr5y` (= `deploy/docker-coolify` + correctif : le dépôt n'a
  pas de dossier `public/`, le `COPY` du Dockerfile faisait échouer le build).
- Copie de test : http://eoghbwdy2shbcw1dspzgtu58.151.80.87.155.sslip.io (75 Mo de mémoire, pas d'erreur dans les logs).
- Variables reprises de Netlify (site `lynkio`) : les 5 `NEXT_PUBLIC_*` (en variables de build) et
  `FRANCE_TRAVAIL_CLIENT_ID`. Les secrets ne sont pas dans le dépôt ni dans ce document.
- **4 secrets à recopier à la main** (Netlify ne rend pas leur valeur) : `BREVO_API_KEY`, `HUNTER_API_KEY`,
  `POSTHOG_PERSONAL_API_KEY`, `FRANCE_TRAVAIL_CLIENT_SECRET`. Sans eux, la copie de test marche, mais pas l'envoi
  d'e-mails Brevo, Hunter, la recherche France Travail ni les statistiques PostHog côté serveur.

## Comparaison avec filonea.fr (16/12, 8 h 30)

| Adresse | filonea.fr | copie Coolify |
|---|---|---|
| `/`, `/conditions`, `/confidentialite`, `/connecter-assistant-ia`, `/contact`, `/mentions-legales` | 200 | 200 |
| `/login`, `/signup`, `/robots.txt`, `sitemap.xml` (6 adresses) | 200 | 200 |
| `/dashboard`, page inexistante (vers la connexion) | 307 | 307 |
| `/api/mcp` sans jeton | 401 | 401 |
| `/ingest/static/array.js` (relais PostHog) | 200 | 200 |
| `/connecter-claude` | 307 | 308 (redirection permanente, comme écrit dans `next.config.js`) |

En-tête de sécurité (CSP) présent des deux côtés, même titre de page d'accueil.

## Plan de bascule (attend le feu vert de Vanessa)

DNS de filonea.fr et filonea.com chez **OVH** (pas de Cloudflare devant). Aujourd'hui : `filonea.fr` et `filonea.com`
en A `75.2.60.5`, `www` en CNAME `lynkio.netlify.app`. Les MX, SPF, DKIM (OVH, Brevo, Resend) ne bougent pas.

1. Vanessa recopie les 4 secrets dans Coolify (app `filonea` → Environment Variables).
2. Fusion de la PR dans `main`, l'app Coolify suit `main`.
3. Domaines de l'app : `https://filonea.fr,https://www.filonea.fr,https://filonea.com,https://www.filonea.com`,
   www renvoyé vers sans www ; `src/proxy.ts` renvoie déjà filonea.com vers filonea.fr. Pas de contrôle de santé
   basé sur curl (absent de l'image alpine : le déploiement échouerait et Traefik répondrait 503).
4. Chez OVH (Vanessa, ou clés API limitées à `/domain`) : baisser le TTL à 300 s la veille, puis
   `filonea.fr` et `filonea.com` en A `151.80.87.155`, `www` des deux en CNAME vers `filonea.fr`.
5. Redéploiement, vérification du certificat Let's Encrypt, des pages ci-dessus, de la connexion (Compte Test), de
   `/api/mcp` avec OAuth et du relais PostHog.
6. Retour arrière : remettre `75.2.60.5` et le CNAME `lynkio.netlify.app` (le site Netlify reste en place une semaine).
7. Ensuite : `scripts/mettre-en-ligne.sh` n'est plus la mise en ligne ; une mise en ligne = fusion dans `main` +
   déploiement Coolify (c'est toujours Vanessa qui décide). Script à adapter dans une PR séparée.

À ne pas fusionner avant la bascule : `output: 'standalone'` dans `next.config.js` change la construction Netlify.
