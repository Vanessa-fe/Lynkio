# Secrets de Filonea : où ils sont, comment les changer

**Règle : ce document ne contient jamais la valeur d'un secret.** Ni ici, ni dans un ticket, une PR, une
capture ou une conversation. Pour vérifier qu'un secret existe, on lit son nom et ses dates, jamais son
contenu (`decrypted_secret`).

## Secret des tâches planifiées (`cron_function_secret`)

Il prouve qu'un appel à `prospection-run` (mode « scheduled ») ou à `sophie-email` vient bien des tâches
pg_cron de la base, et pas de n'importe qui. Mis en place à l'étape 4 bis du plan MCP (migration `00102`,
en ligne depuis le 3/12/2026 à 10 h 15, heure de Paris).

### Où il est stocké

- **Un seul endroit : Vault**, le coffre chiffré de la base Supabase (projet `kifzcqxasqpcstujihqt`), sous le
  nom `cron_function_secret`. C'est la base qui l'a généré (32 octets aléatoires) : personne ne l'a vu.
- **Nulle part ailleurs** : ni dans le dépôt, ni dans `.env.local`, ni dans Netlify, ni dans les variables
  d'environnement des fonctions Supabase. Si tu le trouves ailleurs, c'est une fuite : change-le (voir plus bas).

### Qui le lit

| Qui | Comment | Pour quoi faire |
|---|---|---|
| Tâches pg_cron `sophie-prospection` (:00) et `sophie-emails` (:15) | fonction SQL `call_scheduled_function` | l'envoyer dans l'en-tête `x-cron-secret` |
| Fonctions `prospection-run` et `sophie-email` | `_shared/cron-auth.ts` → fonction SQL `is_valid_cron_secret` (réservée à `service_role`) | comparer l'en-tête reçu au secret de Vault |

Les deux côtés lisent **la même entrée de Vault, au moment de l'appel**. C'est pour cela que le changer ne
demande ni redéploiement ni migration.

**Heures** : les tâches passent chaque heure, aux minutes :00 (`sophie-prospection`) et :15 (`sophie-emails`).
pg_cron compte en UTC, mais l'écart avec Paris est d'heures entières (une heure en hiver, deux en été) : les
minutes sont les mêmes à Paris. Les dates lues dans la base (`updated_at`, `cron.job_run_details`,
`net._http_response`) sont en UTC ; pour les lire à l'heure de Paris :
`SELECT start_time AT TIME ZONE 'Europe/Paris' FROM cron.job_run_details ORDER BY start_time DESC LIMIT 4;`

### Vérifier qu'il est en place (sans le voir)

```sql
SELECT name, created_at, updated_at FROM vault.secrets WHERE name = 'cron_function_secret';
```

### Le changer sans coupure

**Pourquoi une seule étape suffit ici.** La mise en ligne de la 4 bis s'est faite en deux temps (migration,
puis redéploiement) parce que le code changeait à deux endroits. Pour changer le secret, rien ne change dans
le code : l'envoyeur et le vérificateur lisent la même entrée de Vault. Une seule commande les met à jour
ensemble, sans période où ils seraient en désaccord.

**La seule précaution : l'heure.** Un appel part avec le secret lu par la tâche et arrive une fraction de
seconde plus tard. Changer le secret pile pendant ce trajet ferait refuser cet appel-là. Il suffit donc de
le faire **en dehors des minutes :00 et :15** (par exemple à :30 ou :45), quand aucune tâche n'appelle.

1. **À :30 ou :45**, dans l'éditeur SQL de Supabase (ou `supabase db query --linked`), remplacer le secret par
   une nouvelle valeur aléatoire générée par la base (elle ne s'affiche nulle part) :

   ```sql
   SELECT vault.update_secret(
     (SELECT id FROM vault.secrets WHERE name = 'cron_function_secret'),
     encode(extensions.gen_random_bytes(32), 'hex')
   );
   ```

2. **Vérifier tout de suite** :
   - `updated_at` a changé (requête « Vérifier qu'il est en place ») ;
   - tests SQL : `supabase db query --linked -f supabase/tests/cron_secret.sql` → « tous les tests passent » ;
   - « lancer maintenant », la même ligne que les tâches :

     ```sql
     SELECT public.call_scheduled_function('sophie-email', '{}'::jsonb, 30000);
     SELECT public.call_scheduled_function('prospection-run', '{"mode": "scheduled"}'::jsonb, 10000);
     ```

     puis, quelques secondes après : `SELECT id, status_code, content FROM net._http_response ORDER BY id DESC LIMIT 2;`
     → 200 pour `sophie-email`, 202 pour `prospection-run`.

3. **Au passage suivant** (:00 et :15) : `cron.job_run_details` « succeeded » et réponses 202 / 200 dans
   `net._http_response`.

**Si un appel est refusé malgré tout** (secret changé à :00 par erreur) : rien n'est perdu. Un appel refusé
ne réserve rien ; les recherches arrivées à échéance et les alertes en attente partent au passage suivant, ou
tout de suite avec « lancer maintenant ».

**En cas de fuite soupçonnée** : changer le secret immédiatement, sans attendre :30. Au pire, un passage est
refusé et repart l'heure suivante.
