# SAFEear

SAFEear est une application React/Vite emballée avec Capacitor pour l’APK Android. L’aperçu web sert uniquement à l’interface et ne peut pas recevoir les touches physiques d’un casque.

## Android natif

- `capacitor.config.ts` configure l’application Capacitor et charge le bundle web depuis `dist`.
- `android/app/src/main/java/com/example/safeear/SafeearPlugin.java` relie l’interface aux permissions de localisation Android, au composeur SMS et aux touches média transmises par une `MediaSession`.
- Les permissions de localisation sont demandées au moment où l’utilisateur active la fonction. SAFEear ne demande pas de localisation en arrière-plan et ne peut pas accorder une permission sans l’accord Android de la personne.
- Le SOS prépare un message et ouvre l’application SMS. La personne vérifie les destinataires et confirme elle-même l’envoi.

Le module écoute uniquement les touches média effectivement transmises à une `MediaSession`. La session active peut intercepter les commandes normales de lecture ; il faut tester la coexistence avec le lecteur audio utilisé. La réception dépend du casque, de la session multimédia active et de l’état du processus. Aucun balayage Bluetooth, détection de connexion/déconnexion, enregistrement audio ou envoi SMS caché n’est implémenté.

Le dossier `app/` contient aussi une version Expo distincte ; l’APK Capacitor utilise l’interface Vite de `src/`.

Les contacts et réglages SAFEear sont conservés localement. La sauvegarde Android est désactivée pour éviter leur copie automatique.
