# Plan : tests d'intégration sur GitHub Actions (chantier B, 7/12)

Suite du chantier A (PR #254, en ligne le 7/12). But : `npm run test:integration` tourne tout seul sur chaque PR,
au lieu d'être lancé à la main sur le Mac de Vanessa avant chaque fusion.

## Le problème

Les tests d'intégration ont besoin de Docker (la base Supabase locale : Postgres, Auth, API, fonctions Edge). Le
conteneur de Claude n'a pas Docker, donc aujourd'hui chaque PR attend que Vanessa lance les tests et colle le
résultat. C'est lent, et un test oublié laisse passer une régression (isolation entre comptes, jetons OAuth…).

Les machines Linux de GitHub Actions (`ubuntu-latest`) ont Docker : `supabase start` y fonctionne tel quel.

## Ce qui change

Un seul nouveau fichier, `.github/workflows/integration.yml` (le dépôt n'a pas encore de dossier `.github/`) :

1. **Quand** : à chaque PR vers `main` (ouverture et chaque push), plus un bouton « Run workflow » pour le lancer à
   la main (`workflow_dispatch`). Pas sur `main` après fusion : la PR l'a déjà prouvé, et ça économise des minutes.
2. **Étapes** : récupérer le code ; Node 22 avec le cache npm ; `npm ci` ; `npm run test:integration`. Le script
   fait déjà tout le reste (`supabase start`, remise à zéro de la base, `next dev`, comptes de test, vérifications).
3. **En cas d'échec** : afficher `supabase status` et les dernières lignes des journaux des conteneurs, pour
   comprendre sans relancer sur le Mac.
4. **Garde-fous** :
   - `permissions: contents: read` : le workflow ne peut rien écrire dans le dépôt ;
   - aucun secret GitHub : tout tourne sur la base locale, que `supabase/seed.sql` coupe déjà de la production ;
   - `timeout-minutes: 20` : un test bloqué ne consomme pas des heures ;
   - `concurrency` : un nouveau push sur la même PR annule le test en cours, qui serait de toute façon dépassé.

Aucun changement dans `scripts/integration/` si tout passe du premier coup. Si une différence Mac/Linux apparaît
(chemin, port, `docker exec`), je corrige le script dans la même PR et je le dis.

## Choix et compromis

- **GitHub Actions plutôt qu'un autre service** (CircleCI…) : le code y est déjà, rien à connecter, Docker fourni.
- **`supabase start` complet plutôt qu'une version allégée** (`-x studio,imgproxy…`) : plus lent d'une minute
  environ, mais identique à ce que tu lances sur ton Mac. On pourra alléger ensuite si le temps gêne.
- **Coût** : dépôt privé, donc des minutes comptées (2 000 par mois sur l'offre gratuite de GitHub ; le compteur est dans Settings > Billing). Une exécution devrait prendre
  6 à 10 minutes (surtout le téléchargement des images Docker de Supabase), soit environ 200 PR par mois. Large pour
  une développeuse seule, à surveiller si le rythme monte.
- **Pas inclus** (à proposer plus tard si tu veux) :
  - lint, typecheck et `npm run check` dans le même workflow : 1 à 2 minutes de plus, ça éviterait de les lancer à la
    main ; je ne l'ajoute pas sans ton accord (règle « pas de travail en plus sans proposition ») ;
  - les 10 autres tests SQL de `supabase/tests/` : certains sont écrits pour la base en ligne (`cron_secret.sql`
    lit un secret du Vault), il faut les adapter un par un ;
  - rendre le test **obligatoire** avant fusion (règle de branche) : c'est un réglage du dépôt, à toi de le cocher
    dans GitHub une fois le test stable. Je te donnerai le chemin exact.

## Cas de test

| # | Cas | Attendu | Comment |
|---|---|---|---|
| 1 | La PR de ce chantier elle-même | le workflow se lance tout seul et passe (vert) | onglet « Checks » de la PR |
| 2 | Contenu du journal | mêmes lignes « OK » que sur ton Mac (isolation, essai expiré, OAuth, consentement, métadonnées, 3 tests SQL) | lecture du journal |
| 3 | Un test qui échoue | workflow rouge, journaux des conteneurs affichés | branche jetable avec une vérification volontairement fausse, jamais fusionnée, supprimée après |
| 4 | Deux pushs rapprochés sur la même PR | le premier test est annulé, seul le second va au bout | deux pushs sur la PR |
| 5 | Lancement à la main | bouton « Run workflow » visible, exécution verte | onglet Actions |
| 6 | Durée | notée dans `docs/progress.md` | journal |
| 7 | Aucun secret, aucun accès en écriture | pas de `secrets.` dans le fichier, `permissions: contents: read` | lecture du fichier |
| 8 | Ton Mac | `npm run test:integration` marche toujours en local (seulement si je touche au script) | toi |

## Ordre

1. Ce plan, en attente de ton feu vert.
2. Une PR : le workflow (+ correctifs de script si besoin). Cas 1 à 7 vérifiés sur GitHub par moi.
3. Fusion par moi quand c'est vert (rien à mettre en ligne : le workflow ne touche pas le site).
4. Ensuite, si tu veux : le rendre obligatoire avant fusion (réglage GitHub, toi).

## Résultats (7/12)

| # | Résultat |
|---|---|
| 1, 2 | Vert au 2e passage, mêmes lignes « OK » que sur le Mac. Le 1er passage était rouge sur le changement d'e-mail par jeton OAuth : version d'Auth par défaut de la CLI, corrigé en fixant les versions de la prod |
| 3 | Couvert par ce 1er passage : rouge, journaux des conteneurs affichés |
| 4 | Deux pushs rapprochés : le premier test annulé (voir l'onglet Actions de la PR #255) |
| 5 | Seulement possible après fusion (GitHub n'affiche le bouton que pour un workflow présent sur `main`) |
| 6 | Contrôles rapides ~1 min ; intégration ~3 min 20 |
| 7 | Pas de `secrets.`, `permissions: contents: read` |
| 8 | Sans objet : script non modifié |
