# Configuration gratuite de FANOGram 4.4 (à faire une fois, ~20 minutes)

## 1. E-mails sans limite de 2 par heure (Brevo, gratuit : 300 e-mails par jour)
1. Crée un compte sur https://www.brevo.com (gratuit), puis **SMTP & API → SMTP** : note le *serveur* (smtp-relay.brevo.com), le *port* (587), ton *login* et crée une *clé SMTP*.
2. Brevo → **Expéditeurs** : ajoute et valide une adresse d'expédition (ex. ton Gmail).
3. Supabase → **Authentication → Emails → SMTP Settings** : active « Custom SMTP », saisis serveur, port 587, login, la clé SMTP comme mot de passe, et l'adresse d'expédition validée.
4. Supabase → **Authentication → Emails → Templates** : dans « Magic Link » ET « Confirm signup », remplace le contenu par :

```html
<h2>Ton code FANOGram</h2>
<p>Saisis ce code dans l'application :</p>
<p style="font-size:28px;letter-spacing:6px"><b>{{ .Token }}</b></p>
<p>Il expire dans une heure. Si tu n'es pas à l'origine de cette demande, ignore ce message.</p>
```
5. Supabase → **Authentication → Rate Limits** : relève « emails sent per hour » (ex. 60).

## 2. Appels sur tous les réseaux (relais TURN gratuit, Cloudflare)
1. Compte gratuit sur https://dash.cloudflare.com → **Calls → TURN** → « Create TURN key ». Note le *Key ID* et le *API token*.
2. Supabase → **Edge Functions → Secrets** : ajoute `CF_TURN_KEY_ID` et `CF_TURN_API_TOKEN`.
3. La fonction `turn-credentials` (dossier `supabase/functions/turn-credentials`) doit être déployée ; le site l'appelle tout seul.

## 3. Modération, limite par minute, statistiques
Exécute `sql/20261225_moderation_limits.sql` dans Supabase → SQL Editor. Puis nomme-toi modérateur :
```sql
insert into public.moderators (user_id) select id from public.profiles where lower(username) = lower('TON_NOM_UTILISATEUR');
```
Un menu « Modération » apparaît alors dans le bouton ⊞ (Plus) des discussions.

## 4. Nettoyage nocturne du stockage
Déploie la fonction `cleanup-media` puis exécute `sql/20261225_nettoyage_medias.sql`.

## 4.5 — Récupération de compte, chiffrement, invitations

1. **SQL** : exécuter `sql/20261227_comptes_invitations_chiffrement.sql` (déjà appliqué sur le projet en ligne).
2. **Fonction `recover-account`** (`supabase/functions/recover-account/index.ts`) : à déployer **sans** vérification JWT (appelée avant connexion). Elle utilise la clé service fournie automatiquement par Supabase ; aucun secret à ajouter.
3. **Ping quotidien** : le dossier `api/` et `crons` dans `vercel.json` suffisent. Vérifier dans Vercel ▸ projet ▸ Settings ▸ Cron Jobs qu’une tâche `/api/keepalive` apparaît. Cela réduit le risque de mise en pause du projet gratuit Supabase, sans le supprimer : l’offre Pro reste la seule garantie.
4. **Limites à connaître** : si une personne perd son code ET son appareil, ses anciens messages chiffrés sont définitivement illisibles ; le serveur ne peut pas les déchiffrer. Un compte sans code ne peut pas récupérer son mot de passe.
