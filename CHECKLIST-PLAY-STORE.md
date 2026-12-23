# Publier FANOGram sur le Play Store : liste de contrôle

## Déjà prêt
- Fichier `FANOGram-Android-PlayStore.aab` (version 4.5.2, code 3), signé. Niveau d'API cible 37 (Google exige 35 ou plus).
- Politique de confidentialité en ligne : https://social-fano-c934.vercel.app/privacy (mise à jour : chiffrement, code de récupération, invitations).
- Suppression du compte dans l'application (Réglages), exigée par Google.
- Signalement et blocage des contenus et des personnes, exigés pour une application de messagerie.
- Icône, écran de démarrage, autorisations déclarées (caméra, micro, position, notifications).

## À faire de ton côté (je ne peux pas le faire à ta place)
1. **Compte développeur Google Play** : 25 $ une seule fois, vérification d'identité (pièce d'identité, parfois un délai de quelques jours).
2. **Test fermé obligatoire pour les comptes personnels récents** : à ma connaissance, Google demande au moins 12 testeurs pendant 14 jours consécutifs avant d'autoriser la production. À vérifier dans ta console : la règle change.
3. **Fiche de l'application** : nom, description courte (80 signes) et longue, icône 512 × 512 (`assets/icon-512.png`), image de présentation 1024 × 500, au moins 2 captures d'écran de téléphone, catégorie (Communication), adresse e-mail de contact.
4. **Questionnaires** : classification du contenu, public cible (13 ans et plus), annonces (aucune), sécurité des données (compte, messages, photos et vidéos, identifiants d'appareil pour les notifications, position seulement si partagée).
5. **Accès à l'application pour la revue** : Google demande un compte de test. Crée un compte dédié et note son pseudo et son mot de passe dans la console.
6. **Play App Signing** : accepte. Google re-signera avec sa propre clé. Conséquence : les personnes qui ont installé l'APK à la main devront désinstaller puis réinstaller depuis le Play Store (clés différentes). Pour éviter cela, Google permet de fournir ta clé existante au moment de l'inscription.
7. **Ajouter l'empreinte de Google** dans `.well-known/assetlinks.json` n'est plus nécessaire : l'application embarque son code, ce n'est plus un lanceur.

## Points d'attention avant d'envoyer
- **Paiements** : l'application affiche « S'abonner » et « Acheter des UX ». Aujourd'hui ces boutons n'aboutissent à aucun paiement. Dès que tu brancheras un prestataire, les achats de fonctions numériques dans une application du Play Store doivent passer par **Google Play Billing** (commission de 15 % à 30 %), pas par un prestataire externe. Sinon l'application sera refusée ou retirée. D'ici là, tu peux masquer ces boutons dans la version Android.
- **Contenu généré par les utilisateurs** : Google vérifie qu'il existe signalement, blocage et modération. C'est le cas ; garde une personne qui traite les signalements.
- **« Simple site dans une application »** : Google refuse parfois les applications qui ne sont qu'un site. La tienne a des fonctions natives (notifications, bouton Retour), ce qui aide, mais ce n'est pas une garantie.
- **Notifications** : elles ne marcheront en arrière-plan qu'après l'ajout du secret `FCM_SERVICE_ACCOUNT` dans Supabase.
- **Essai sur de vrais téléphones** (au moins 2, avec des versions d'Android différentes) avant d'envoyer.
