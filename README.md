# SAFEear

SAFEear est une application Expo Android avec aperçu web Vite conservé pour le prototypage d’interface.

## Android

- `expo start` : démarrer Expo.
- `expo run:android` : compiler et installer sur un environnement Android local avec SDK.
- `npx eas-cli build --platform android --profile preview` : demander un APK EAS de distribution interne (compte EAS requis).

Le module Android écoute les touches média transmises à une `MediaSession`, puis peut envoyer un SMS direct via `SmsManager`. Cette écoute n’est pas garantie casque/appareil par casque/appareil, et n’est pas garantie si le processus est suspendu ou l’application fermée. Le SMS direct nécessite la permission Android `SEND_SMS`, un appareil avec service SMS, une SIM et du réseau. La politique Google Play peut interdire cette permission pour les applications distribuées par le Play Store. À tester sur appareil réel avant tout usage de sécurité.

La fonction SOS à partir des écouteurs est désactivée par défaut. L’utilisateur doit l’activer et accorder la permission SMS. La localisation est demandée au moment de l’alerte.
