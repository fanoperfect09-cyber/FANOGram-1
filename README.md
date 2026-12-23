# FANOGram

Messagerie web installable (PWA) : discussions privées avec chiffrement de bout en bout du texte, groupes, canaux, stories, appels, Premium. Sans étape de compilation côté site.

- **Site** : `src/` (JavaScript sans framework), déployé sur Vercel (`vercel.json`). Production : https://social-fano-c934.vercel.app
- **Base de données et serveur** : Supabase. Scripts dans `sql/`, fonctions dans `supabase/functions/` (`recover-account`, `send-push`, `cleanup-media`, `turn-credentials`).
- **Application Android** : `application-android/` (Capacitor, le code du site est embarqué). Notifications par Firebase Cloud Messaging.
- **Windows (optionnel)** : `apps/windows/` (Electron, non signé).
- **Tests** : `tests/` (chiffrement, avec des appareils simulés : `node tests/e2e-test.js src/e2e.js`).

## Guides
- `LISEZ-MOI.md` : fonctions par version.
- `GUIDE-CONFIGURATION.md` : mise en route de Supabase, Vercel, TURN, e-mails.
- `GUIDE-APPLICATIONS.md` : compiler et publier l'application Android, installation sur iPhone, PC.
- `CHECKLIST-PLAY-STORE.md` : démarches pour le Play Store.

## Ce qui n'est volontairement pas dans ce dépôt
Clé de signature Android (`*.keystore`), `google-services.json`, clé de compte de service Firebase, mots de passe, clés de Supabase autres que la clé publique de `src/config.js`. Les secrets se configurent dans Supabase (Edge Functions ▸ Secrets) et Vercel, jamais dans le code.
