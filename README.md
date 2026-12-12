# SAFEear

SAFEear est une application React/Vite emballée avec Capacitor pour l’APK Android. L’aperçu web ne simule ni casque Bluetooth connecté ni touches média.

## Protection Android

- `SafeearPlugin.java` demande les autorisations Android au moment de l’activation et démarre/arrête le service natif.
- `SafeearMonitorService.java` garde une session média et une notification persistante pendant que le SOS automatique est armé. Il surveille les profils casque Bluetooth (A2DP, Headset et LE Audio lorsqu’ils sont disponibles), les commandes média Play/Pause, Suivant et Précédent, et la dernière position connue.
- Après confirmation explicite dans l’application et accord de `SEND_SMS`, le seuil configuré déclenche l’envoi automatique d’un SMS à chaque contact enregistré, sans confirmation à chaque envoi. Un délai de sécurité d’une minute limite les répétitions. La livraison dépend de la SIM, de l’opérateur et du réseau; SAFEear ne peut pas garantir la réception.
- Une notification persistante propose de désactiver le service. Android peut continuer le service quand l’application est en arrière-plan ou retirée des applications récentes, mais **Forcer l’arrêt** depuis les paramètres arrête le service et empêche son redémarrage jusqu’à la prochaine ouverture manuelle. Les restrictions d’énergie du fabricant peuvent également l’interrompre. Le démarrage après redémarrage du téléphone est tenté par un récepteur Android, mais le système peut le bloquer.
- La localisation « Tout le temps » est demandée pour l’usage en arrière-plan. Sans position récente, le SMS indique que la position est indisponible.

Les écouteurs standards transmettent souvent une touche média commune, sans information sur l’oreille gauche ou droite. Le test affiche le code média reçu et permet de l’associer au réglage gauche à 3 ou 4 clics; si les deux côtés émettent le même code, ils ne peuvent pas être distingués. Les règles générales couvrent Play/Pause, Suivant, Précédent, Avance rapide et Retour rapide. La session média active peut intercepter les commandes normales du lecteur.

L’envoi direct SMS et l’autorisation `SEND_SMS` sont prévus pour un APK installé manuellement. Google Play limite fortement cette permission. Le SMS manuel reste disponible via le composeur Android.

Le dossier `app/` contient aussi une version Expo distincte; l’APK Capacitor utilise l’interface Vite de `src/`.
