# Plan : débloquer la fin de l'inscription (plus de 12 secteurs)

16/12/2026. Statut : plan validé par Vanessa le 16/12, codé dans la PR #262.

## Ce qui s'est passé (vérifié)

- PostHog, 9/12 entre 16 h 55 et 16 h 56 (Paris) : 4 erreurs `ZodError` sur l'action `complete_onboarding`,
  toutes identiques : `firstSearch.sectorGroups`, `too_big`, maximum 12, « 12 secteurs au plus ».
- Cause dans le code :
  1. `SectorPicker` (`src/components/prospection/strategy-pickers.tsx`) laisse cocher les 23 secteurs, sans limite.
     Le `DepartmentPicker` voisin, lui, se bloque à 20.
  2. `strategySchema` (`src/lib/validations/strategy.ts`) refuse plus de 12 secteurs, mais seulement côté serveur :
     `firstSearch` n'est pas un champ du formulaire, donc la validation du navigateur (`zodResolver`) ne le voit pas.
  3. `completeOnboarding` (`src/lib/actions/user-profile.ts`) attrape la `ZodError` et renvoie un message vague
     (« Une erreur est survenue lors de l'onboarding »), sans dire quoi corriger.
  4. Ce message s'affiche **en haut** du formulaire, alors que le bouton est tout en bas d'une longue page :
     la personne ne le voit pas. Pour elle, « il ne se passe rien ».
- Le même trou existe dans « Nouvelle recherche » (`strategy-dialog.tsx`, même `SectorPicker`). Là, l'action
  renvoie déjà le bon message (« 12 secteurs au plus ») près du bouton : seul le sélecteur manquait.

## Correctif proposé (une PR, sans migration)

1. **Empêcher l'erreur à la source** : `SectorPicker` reçoit la limite (constante `MAX_SECTOR_GROUPS = 12`, exportée
   de `validations/strategy.ts` et utilisée par le schéma, une seule source). Arrivé à 12, les secteurs non cochés
   sont grisés et une ligne dit « 12 secteurs au plus : retirez-en un pour en choisir un autre ». On peut toujours
   décocher. Vaut pour l'inscription et pour « Nouvelle recherche ».
2. **Message clair si ça arrive quand même** : dans `completeOnboarding` (comme déjà dans `createStrategy` et
   `updateStrategy`), une `ZodError` renvoie le message de la règle (« 12 secteurs au plus ») au lieu du message vague.
   Pas d'envoi à PostHog pour ces erreurs de saisie (ce n'est pas un bug) ; les vraies erreurs restent envoyées.
3. **Erreur visible** : sur la page d'inscription, le bandeau d'erreur (avec son lien « reconnectez-vous ») passe
   du haut du formulaire à juste au-dessus du bouton « Commencer à utiliser Filonea ». Les erreurs de champ
   (prénom, métier…) restent sous leur champ.
4. **Garde dans le navigateur** : `onSubmit` vérifie aussi `sectors.length <= 12` avant d'appeler le serveur
   (même message), comme il le fait déjà pour « au moins un secteur / département ».

Pourquoi garder 12 et pas monter la limite : chaque secteur ajoute ses codes NAF à la requête de recherche
d'entreprises ; plus on en met, plus la recherche est large et moins Sophie trie bien. Si tu préfères une autre
limite, c'est une seule constante à changer.

Les deux personnes bloquées : leur compte existe, seul l'onboarding n'est pas fini. Après la mise en ligne, elles
retrouvent le formulaire à la connexion et peuvent le terminer (aucune donnée à réparer).

## Cas de test

| # | Où | Action | Attendu |
|---|----|--------|---------|
| 1 | Inscription | Cocher 12 secteurs | Les autres se grisent, ligne « 12 secteurs au plus » visible |
| 2 | Inscription | À 12, décocher un secteur | Les autres redeviennent cochables |
| 3 | Inscription | 12 secteurs + 1 département, cliquer « Commencer » | Arrivée sur le tableau de bord, recherche créée |
| 4 | Inscription | 0 secteur | Message « au moins un secteur » près du bouton (comportement d'avant, mieux placé) |
| 5 | Inscription | 0 département | Message « au moins un département » près du bouton |
| 6 | Serveur | Appel direct de `completeOnboarding` avec 13 secteurs | Refus avec « 12 secteurs au plus », pas d'exception PostHog |
| 7 | Serveur | Erreur base (profil non enregistré) | Message d'avant, exception envoyée à PostHog |
| 8 | Nouvelle recherche | Cocher 12 secteurs | Même blocage qu'en 1 |
| 9 | Modifier une recherche | Recherche ancienne qui aurait plus de 12 secteurs | Les secteurs en trop restent décochables ; enregistrement refusé avec message clair tant qu'il y en a plus de 12 |
| 10 | Compte déjà configuré (choix du métier seul) | Ne rien choisir pour la recherche | Passe comme avant (recherche facultative) |

Contrôles : `npm run lint`, `npm run typecheck`, `npm run check` (un test unitaire du message d'erreur de saisie
si la logique sort dans `src/lib`), puis les cas 1 à 5 et 8 dans le navigateur avec le Compte Test (en local).

## Hors périmètre (notés, pas traités ici)

- Suivi des recherches automatiques faux (une marquée échouée, une restée « en cours » avec 0 entreprise).
- Attribut Brevo `A_LANCE_RECHERCHE` toujours à faux.
