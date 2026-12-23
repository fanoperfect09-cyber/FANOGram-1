# FANOGram 4.5 — sécurité et icône

- **Fichiers privés** : les médias des messages, groupes et statuts ne sont plus lisibles que par les personnes concernées (règle `sx_media_ok`). Vue unique : accès temporaire de 10 minutes puis suppression du fichier.
- **Recherche de contacts** limitée à 12 appels par heure. Nettoyage automatique horaire (pg_cron + fonction `cleanup-media`).
- **Mot de passe** : œil pour afficher/cacher la saisie ; correction du bouton « Se connecter » qui ne réagissait plus.
- **Nouvelle icône** (version B) en SVG et PNG (192, 512, maskable, iPhone). Voir `icones/` pour les autres propositions.
- **Vue unique et vue chronométrée** (3, 5, 10 ou 30 s) : choix visible avant l’envoi d’une photo ou vidéo en message privé, bouton « 1 » pour les vocaux. Le média est récupéré sans copie en cache sur le téléphone du destinataire et vidé de la mémoire à la fermeture. Les captures d’écran ne peuvent pas être bloquées par un site web.
- **Messages privés chiffrés de bout en bout** (`e2e.js`) : paire de clés P-256 par personne, créée sur l’appareil ; texte chiffré en AES-256-GCM ; la clé privée n’est stockée sur le serveur qu’enveloppée par le code de récupération. **Périmètre : le texte des messages privés (et légendes, citations) entre deux personnes qui ont activé le chiffrement.** Pas chiffrés : photos, vidéos, fichiers, localisation, sondages, groupes, canaux, discussions avec des bots, messages programmés. Recherche dans la discussion : seulement dans les messages déjà chargés. Interrupteur de secours : `ON` en haut de `e2e.js`.
- **Code de récupération** (20 signes, affiché une seule fois) : sert à changer un mot de passe oublié (écran de connexion ▸ « Mot de passe oublié ? », fonction `recover-account`, 5 essais par heure) et à relire les messages chiffrés sur un nouvel appareil.
- **Invitations** : lien `/@pseudo`, partage WhatsApp / Telegram / SMS, 3 jours de Premium pour les deux personnes (10 invitations par mois au maximum, compte de moins de 3 jours). Modifiable dans la fonction SQL `claim_invite`.
- **Anti-pause** : `api/keepalive.js` appelé chaque jour par le cron de Vercel (`vercel.json`).

# FANOGram 4.4 — nouveautés (voir aussi GUIDE-CONFIGURATION.md)

- **Signalement** par catégories, **bannissement** (groupes + suspension de compte par les modérateurs), **limite de 40 messages par minute** (80 avec Premium).
- **Appel vidéo de groupe** (5 personnes), **statistiques** de groupe, **brouillons**, **rappels**, **économie de données**, invitation aux **notifications**, bouton « déconnecter les autres appareils ».

# FANOGram 4.3 — nouveautés

- **Appels** : la fenêtre réduite a toujours un bouton rouge « Raccrocher » et un bouton « Agrandir » (toucher la fenêtre l’agrandit aussi, on peut la déplacer). En appel vidéo : bouton caméra avant/arrière, et partage d’écran sur ordinateur.
- **Micro et caméra ronde** : un seul bouton à côté du champ de texte, comme Telegram. Toucher = changer de mode (micro ⇄ caméra) sans rien lancer. Maintenir = enregistrer, relâcher = envoyer, glisser vers le haut = verrouiller, glisser vers la gauche = annuler.
- **Mise en forme** : barre avec libellés (Gras, Italique, Souligné, Barré, Code, Texte caché, Effacer), aperçu en direct du message mis en forme, raccourcis Ctrl+B / I / U. Sans texte choisi, la mise en forme s’applique au mot sous le curseur.
- **Menu Plus** refait : sections, icônes uniformes, ajout de « Fond d’écran » et « Discussion secrète ».
- **Statuts** : 2 actifs en même temps en gratuit, 10 avec Premium ; le « + » reste visible sur « Ma story » pour en ajouter un autre. (Limite aussi côté base : `sql/20261224_story_limits.sql`, optionnel.)

# FANOGram — mise à jour 4.2 (à déployer sur le projet Vercel « social »)

Ces fichiers remplacent le contenu du dossier `src/` déployé le 21 décembre. Les fichiers minifiés d'origine (`chats.js`, `screens.js`, …) n'ont PAS été modifiés : tous les changements sont dans des fichiers lisibles.

## Ce qui change
| Fichier | Contenu |
|---|---|
| `plus.js` / `plus.css` | Vidéo ronde à côté du micro · galerie de 16 thèmes de fond · stickers animés · barre de mise en forme · sélection des photos/vidéos (bouton ⋮ et clic droit) · menu Plus allégé (secret et thème sont dans le menu ⋮) · « Mes contacts » |
| `fx.js` | Entrée « Fond d'écran » dans le menu ⋮ d'une discussion · serveur relais TURN pour les appels · mini-fenêtre d'appel |
| `auth.js` | Code par e-mail (repli nom d'utilisateur + code) · téléphone obligatoire · finalisation du compte · recherche de contacts |
| `i18n.js` + `langs.js` | 10 langues : EN, FR, ES, PT, DE, ZH, AR (droite→gauche), HI, RU, JA |
| `sql/20261223_telephone_contacts.sql` | Base : numéro unique, recherche de contacts, numéro masqué — **à exécuter** |
| `supabase/functions/turn-credentials` | Identifiants du serveur relais (optionnel mais recommandé) |
| `index.html`, `sw.js` | Chargement des nouveaux fichiers, cache v6 |

## Ordre de mise en service
1. **SQL** : exécuter `sql/20261223_telephone_contacts.sql` (ajoute des fonctions et une colonne, ne supprime rien). Sans lui, l'inscription refusera le numéro.
2. **Code par e-mail** (Supabase → Authentication) :
   - Providers → Email activé, « Confirm email » activé ;
   - Email Templates → « Magic Link » **et** « Confirm signup » : remplacer le lien par `Ton code : {{ .Token }}` ;
   - **SMTP** : le mail par défaut de Supabase est limité à environ 2 e-mails par heure. Pour plus : Authentication → SMTP Settings avec un service d'envoi (Resend, Brevo…).
   - Quand la limite est atteinte, l'application affiche un message et invite à utiliser nom d'utilisateur + code : les deux modes coexistent.
3. **Appels** (facultatif) : `supabase functions deploy turn-credentials` + secrets `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` (compte Cloudflare gratuit).
4. Déployer ce dossier sur Vercel (remplace `src/`).

## Règles du téléphone
- Obligatoire à l'inscription, avec indicatif (+33…). **Aucun code SMS n'est envoyé** ; il sert à retrouver les contacts.
- Un numéro = un compte. Les comptes existants sont invités à l'ajouter au prochain passage.
- `sx_phone_of(user)` : le numéro n'est visible que par son propriétaire et par les personnes qu'il a enregistrées ; sinon `null` (« numéro masqué »).
- Menu ✨ → « Mes contacts » : colle des numéros ou (Android/Chrome) choisis dans ton répertoire ; l'application montre qui est sur FANOGram, sans conserver les numéros cherchés.

## À savoir
- Le soulignement n'est pas géré par l'affichage des messages (gras, italique, barré, code, bloc de code, spoiler le sont).
- Les stickers animés sont des emojis animés (aucun fichier à héberger), à côté de vos packs de stickers existants.
- Les couleurs des thèmes s'inspirent de ceux de Telegram sans en être la copie exacte.

## 4.5.1
- **Connexion** : les langues tiennent dans un seul bouton « 🌐 Français ▾ » (la page ne déborde plus sur téléphone) ; le bouton « code par e-mail » et le champ e-mail sont retirés tant que l'envoi d'e-mails n'est pas configuré (constante `EMAIL_LOGIN` dans `auth.js`) ; le mot « sécurisée » est remplacé par une formulation exacte.
- **Chiffrement** : plus de fenêtre bloquante à chaque ouverture, mais un bandeau discret (repoussé 3 ou 7 jours si on le ferme) ; le code n'est demandé qu'une fois par appareil ; la clé de l'appareil n'est plus jamais effacée automatiquement ; deux envois au démarrage ne sont plus refusés à tort ; bouton « Verrouiller cet appareil » pour les appareils partagés ; avertissement clair en cas de code perdu.
- **Textes légaux** mis à jour (chiffrement, code de récupération, invitations).
- **En-têtes** : HSTS, COOP, Permissions-Policy resserrée.

## 4.5.2
- **Application Android complète** (Capacitor, code embarqué, `apps/application-android-sources.zip`) : remplace le lanceur ; bouton Retour géré ; notifications Firebase prêtes (jetons enregistrés dans `device_tokens`, envoi par `send-push`). Page d'installation `/install` et fichier téléchargeable `/download/FANOGram.apk`.
- Voir `GUIDE-APPLICATIONS.md`.
