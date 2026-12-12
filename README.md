# SAFEear

SAFEear est une application Expo Android avec aperçu web Vite conservé pour le prototypage d’interface.

## Android

- `expo start` : démarrer Expo.
- `expo run:android` : compiler et installer sur un environnement Android local avec SDK.
- `npx eas-cli build --platform android --profile preview` : demander un APK EAS de distribution interne (compte EAS requis).

Le module Android écoute uniquement les touches média effectivement transmises à une `MediaSession`. La session active peut intercepter les commandes normales de lecture ; il faut tester la coexistence avec le lecteur audio utilisé. La réception varie selon le casque, la session multimédia active et l’état du processus ; elle n’est pas garantie en arrière-plan ou application fermée. Aucun balayage Bluetooth ni détection de connexion/déconnexion n’est implémenté.

Pour le SOS, SAFEear récupère la position si elle est disponible, affiche une confirmation, puis ouvre l’application SMS avec les destinataires et le message préremplis. L’utilisateur confirme lui-même l’envoi. Aucune permission d’envoi SMS direct n’est déclarée. La sauvegarde Android des données applicatives est désactivée pour éviter la copie automatique des contacts et réglages SAFEear.
