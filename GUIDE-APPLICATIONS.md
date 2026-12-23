# FANOGram : applications téléphone, tablette et ordinateur

Page d'installation pour tes utilisateurs : **https://social-fano-c934.vercel.app/install** (détecte l'appareil et affiche les bonnes étapes).

| Plateforme | Ce que tu installes | État |
|---|---|---|
| Android (téléphone, tablette) | **Application complète** `FANOGram-Android.apk` (tout le code est dedans) | Compilée, signée, essayée dans un émulateur |
| Play Store | `FANOGram-Android-PlayStore.aab` (même application) | Compilé, signé, à envoyer à Google |
| iPhone, iPad | Installation depuis Safari | Pas de fichier possible depuis Windows (voir plus bas) |
| Windows, Mac, Linux, Chromebook | Installation depuis Chrome ou Edge | Aucun fichier, mises à jour automatiques |
| Windows (optionnel) | `FANOGram-Windows-Portable.exe` | Non signé, non testé ici |

## Application Android complète

- Identifiant `app.fanogram.chat`, version 4.5.2 (code de version 3). Elle **remplace** la première version (le lanceur de 1,6 Mo) sans rien désinstaller, parce qu'elle est signée avec la même clé.
- Elle embarque le code de FANOGram (≈ 2,8 Mo) : l'écran s'affiche tout de suite, sans télécharger le programme. Les messages, les profils et les médias viennent toujours du serveur, donc il faut une connexion pour discuter.
- Caméra, micro et position : autorisations demandées au premier usage.
- Bouton Retour d'Android : ferme la fenêtre ouverte, sinon revient en arrière.
- **Mises à jour :** le code est dans l'application. Pour livrer une modification du site à l'application, il faut recompiler (voir plus bas) et republier le fichier. Le site, lui, se met à jour tout seul.
- **Installer à la main :** copie `FANOGram-Android.apk` sur l'appareil (ou ouvre `/install` sur le téléphone), ouvre le fichier et autorise l'installation depuis cette source.

### Notifications quand l'application est fermée (Firebase)

- **Fait :** projet Firebase « FANOGram » (`fanogram-dcdf5`), application Android `app.fanogram.chat` enregistrée, `google-services.json` intégré à l'application 4.5.2, FCM V1 activé. Ce fichier n'est pas dans le zip des sources : télécharge-le à nouveau dans Firebase ▸ Paramètres du projet ▸ tes applications, et place-le dans `apps/native/android/app/`.
- **À faire une seule fois :** Firebase ▸ Paramètres du projet ▸ **Comptes de service** ▸ **Générer une nouvelle clé privée** (fichier JSON). Dans Supabase ▸ Edge Functions ▸ Secrets, crée le secret `FCM_SERVICE_ACCOUNT` avec **tout le contenu** de ce fichier. Ne le colle jamais dans une conversation ni dans le code, puis supprime le fichier de ton ordinateur.
- Tant que ce secret n'existe pas, l'application fonctionne sans notification quand elle est fermée.
- Les notifications des messages chiffrés ne montrent jamais le texte (« 🔒 Message chiffré »).

### Recompiler l'application Android

Nécessite Node 24+, JDK 21, le SDK Android (plateforme 37) et un chemin court (par exemple `C:\fanobuild`).
```
cd apps/native
npm install
node build-www.js <dossier du site déployé>      (prépare le dossier www)
npx cap sync android
cd android && gradlew assembleRelease            (APK)   ou   gradlew bundleRelease   (Play Store)
```
Puis signe avec ta clé (`apksigner sign`, voir plus bas). Augmente `versionCode` dans `android/app/build.gradle` à chaque version publiée.

### Clé de signature : à sauvegarder absolument
Le dossier `CLE-PRIVEE-A-SAUVEGARDER` contient la clé qui signe l'application et son mot de passe. Garde-le sur une clé USB et dans un gestionnaire de mots de passe. Sans lui, tu ne pourras plus mettre à jour l'application installée. Ne le publie jamais, ne le mets pas dans le code.

### Publier sur le Play Store
1. Compte développeur Google Play (25 $, une seule fois). Envoie `FANOGram-Android-PlayStore.aab`.
2. Active « Play App Signing » : Google re-signe avec sa propre clé.
3. Politique de confidentialité : `https://social-fano-c934.vercel.app/privacy`.
4. Suppression de compte : déjà dans l'application (Réglages), à indiquer dans la fiche.
5. Formulaire « Sécurité des données » : photos, messages, identifiants, position (si partagée), jeton de notification.

## iPhone et iPad
Apple impose un Mac avec Xcode et un compte Apple Developer (99 $ par an) : aucun fichier ne peut être fabriqué depuis Windows. Installation depuis Safari : ouvre le site, Partager ▸ **Sur l'écran d'accueil**. L'application s'ouvre en plein écran ; les notifications fonctionnent depuis iOS 16.4 en l'ouvrant par son icône.
Plus tard : le dossier `apps/native` peut recevoir une plateforme iOS (`npx cap add ios`) sur un Mac, avec le même code.

## Ordinateur et tablette
Ouvre le site dans Chrome ou Edge, puis clique sur l'icône d'installation de la barre d'adresse, ou sur « Installer l'application » dans le menu Plus. Fonctionne sur Windows, Mac, Linux, Chromebook.

`FANOGram-Windows-Portable.exe` ouvre le service dans sa propre fenêtre. Il n'est pas signé : Windows 11 (Contrôle intelligent des applications, SmartScreen) peut le bloquer, comme sur l'ordinateur où il a été fabriqué, donc il n'a pas pu être testé. Un certificat de signature de code coûte environ 100 à 400 € par an.
