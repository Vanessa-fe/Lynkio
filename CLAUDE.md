# Filonea

CRM et outil de prospection B2B augmenté par IA pour freelances. Développeuse solo (Vanessa). Réponds en français.
Code et noms de variables en anglais. En production sur https://filonea.fr (ancien nom : Lynkio, encore utilisé
pour le dépôt et Supabase). Heures données en heure de Paris (UTC entre parenthèses : pg_cron et les
journaux Supabase sont en UTC).

## Stack

- Next.js 16 (App Router), React, TypeScript strict, Tailwind CSS 3, composants Radix (style shadcn), Zod
- Supabase (Postgres, Auth, RLS, pg_cron), migrations numérotées dans `supabase/migrations/` (`00112_…` = dernière)
- Fonctions Edge Supabase (Deno) dans `supabase/functions/` (code commun dans `_shared/`)
- IA : OpenAI (clé Filonea pour Pro/essai, quotas `ai_usage`) ou clé de l'utilisateur (BYOK), SDK Anthropic
- Stripe (paiements, webhook en fonction Edge), PostHog (analytics, projet UE), Resend et Brevo (e-mails)
- Serveur MCP (`@modelcontextprotocol/server`) : route `src/app/api/mcp`, logique dans `src/lib/mcp/`
- Déploiement : Coolify sur le VPS OVH (app `filonea`, projet « Filonea », branche `main`, déploiement automatique
  coupé), DNS chez OVH (pas de Cloudflare). Netlify n'héberge plus Filonea depuis le 16/12/2026

## Commandes

- `npm run dev` : serveur local (via l'aperçu `.claude/launch.json`, pas en Bash)
- `npm run lint` et `npm run typecheck` : à lancer avant de dire que c'est fini
- `npm run check` : tests unitaires rapides (`src/lib/__checks__/*.check.ts`, runner natif de Node)
- `npm run test:integration` : tests d'intégration sur une base Supabase locale (`scripts/integration/`,
  tests SQL dans `supabase/tests/`)
- `npm run supabase:generate-types` : régénère `src/types/database.generated.ts` après une migration
- `npm run build` : seulement si je le demande ou avant une mise en ligne
- Mise en ligne : fusion dans `main`, puis `scripts/mettre-en-ligne.sh --prod` (déploiement Coolify, jeton dans
  `~/.config/coolify-token`). **C'est moi qui la lance**, jamais toi. `--verifier` montre ce qui partirait, sans rien publier

## Structure

- `src/app/` : pages et routes. `(auth)/` connexion, `(dashboard)/` application (companies, people, pipeline,
  prospection, lists, reminders…), `api/` routes HTTP (dont `mcp`), pages publiques et légales à la racine
- `src/components/` : composants par domaine (`companies/`, `sophie/`, `prospection/`…), `components/ui/` pour
  les briques de base
- `src/lib/` : logique métier. `actions/` server actions, `queries/` lectures, `services/`, `supabase/` clients
  (client, server, middleware), `mcp/` serveur MCP, `detectors/` signaux, `__checks__/` tests unitaires
- `src/types/` : types, dont les types générés de la base
- `supabase/` : migrations, fonctions Edge, tests SQL, `seed.sql`
- `scripts/` : mise en ligne, tests d'intégration, utilitaires
- `docs/` : plans et décisions. `docs/progress.md` = suivi en cours, `docs/avancement.md` = avancement général,
  `docs/mcp-plan.md` = plan MCP. Ne jamais recopier une valeur de `docs/secrets.md`.

## Façon de travailler (autonomie)

- Décide seul pour tout ce qui est réversible et évident (nommage, structure, petits choix). Indique le choix en une ligne.
- Ne me pose une question que si : (1) décision difficile à annuler, (2) le plan se contredit, (3) il manque une
  info que tu ne peux pas trouver dans le code.
- Demande TOUJOURS mon feu vert avant : appliquer une migration, supprimer des données ou des fichiers, toucher à
  Stripe en production, changer des droits (RLS), pousser en production.
  - Migration additive : mon OK avant la mise en ligne. Migration qui change un comportement (y compris réécrire
    une fonction SQL utilisée ou redéployer une fonction Edge) : mon OK au moment de la mise en ligne.
- Avant de coder une fonctionnalité non triviale : écris le plan dans `docs/`, attends ma validation. Avant une
  étape risquée : un tableau de cas de test.
- Git : une branche et une PR par étape, une seule PR à la fois (pas d'empilement ; l'étape suivante après ma
  confirmation de mise en ligne). Tu fusionnes toi-même la PR quand le design est validé et que tous les tests
  passent, sauf si elle contient une migration qui change un comportement. Identité :
  `Vanessa-fe <van3ssacod3@gmail.com>`. Pour pousser : `gh` comme assistant d'identifiants (`git push` seul bloque).
- Fonction planifiée ou automatique : prévoir un moyen de la lancer tout de suite et la tester pour de vrai sur
  mon compte avant de dire que c'est fini. Tests dans le navigateur : compte « Compte Test » (Pro permanent).
- Reste dans le périmètre demandé. Pas de refactor ou de dépendance en plus sans me le proposer.
- Quand tu as fini : lint + typecheck (+ `npm run check` si `src/lib` a changé), puis résume en 3 lignes max.

## Économie de tokens

- Ne relis pas ce qui est déjà dans la conversation.
- Cherche avec grep/glob avant d'ouvrir un fichier. Lis seulement les parties utiles (plages de lignes) pour les gros fichiers.
- N'ouvre jamais : `node_modules/`, `.next/`, `dist/`, `package-lock.json`, `deno.lock`, `tsconfig.tsbuildinfo`,
  `src/types/database.generated.ts` (cherche dedans avec grep), gros logs.
- Pas de récapitulatif de ce que tu viens de faire ligne par ligne. Pas de longues explications sauf si je demande « explique ».
- Modifie les fichiers par petites éditions, ne les réécris pas en entier.
- Pour les recherches larges dans le code, délègue à un sous-agent pour garder cette conversation légère.
- Si la conversation devient longue, propose de mettre à jour `docs/progress.md` et de repartir sur une nouvelle conversation.

## Qualité du code

- TypeScript strict : pas de `any` sans justification.
- Composants petits, une responsabilité chacun. Logique métier dans `src/lib/`, pas dans les composants.
- Validation des entrées côté serveur (Zod). Jamais de clé secrète côté client (`server-only` pour les modules serveur).
- Supabase : toujours RLS activée, chaque utilisateur ne voit que ses données.
- Migrations additives quand c'est possible, jamais de modification d'une migration déjà appliquée.
- Fonctions Edge : `fetch` plutôt que `node:https` (SNI ignoré sous Supabase).
- Nomme, commente le « pourquoi » (pas le « quoi »), et signale les compromis.

## Mentor

Je suis développeuse et je veux comprendre. Quand tu fais un choix technique important, explique le pourquoi en
1 à 2 phrases (compromis, alternative écartée). Pas de cours si je n'ai pas demandé.

## Suivi

En fin de tâche, mets à jour `docs/progress.md` : fait, décisions prises (et pourquoi), prochaine étape.
