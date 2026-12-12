import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { Alert, AppState, BackHandler, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import * as Location from "expo-location";
import * as SMS from "expo-sms";
import { EventEmitter, requireNativeModule } from "expo-modules-core";
import { createSOSMessage, isValidPhone, normalizePhone, parseClickDelay, parseClickTarget, parseContacts, type Contact, type Coordinates } from "./safety";
import { Bluetooth, Check, ChevronRight, CircleUserRound, Crosshair, Headphones, House, MapPin, Pencil, Plus, Settings, Shield, ShieldCheck, Siren, Trash2, Users, X } from "lucide-react-native";

type Page = "Carte" | "Écouteurs" | "SOS" | "Contacts" | "Profil" | "Réglages";
type ClickEvent = { count: number };
type Position = { latitude: number; longitude: number; accuracy: number | null };
const tabs: { name: Page; label: string; icon: typeof House }[] = [
  { name: "Carte", label: "Carte", icon: House },
  { name: "Écouteurs", label: "Écouteurs", icon: Headphones },
  { name: "SOS", label: "SOS", icon: Siren },
  { name: "Contacts", label: "Contacts", icon: Users },
];
const native = Platform.OS === "android" ? requireNativeModule("Safeear") : null;
const emitter = native ? new EventEmitter(native) : null;
const pink = "#ef4b8d";
const primary = "#b8245f";
const initialMessage = "J’ai besoin d’aide. Voici ma position :";
const mapHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>*{box-sizing:border-box}html,body,#map{height:100%;width:100%;margin:0;background:#f4f1f3} .leaflet-control-attribution{font-size:9px!important}.leaflet-control-zoom{display:none}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>const map=L.map('map',{zoomControl:false}).setView([20,0],2);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);let marker=null;const icon=L.divIcon({className:'',html:'<div style="width:22px;height:22px;border-radius:50%;background:#ef4b8d;border:4px solid white;box-shadow:0 1px 9px #1117"></div>',iconSize:[22,22],iconAnchor:[11,11]});window.updatePosition=(lat,lon,center)=>{const p=[lat,lon];if(!marker)marker=L.marker(p,{icon}).addTo(map);else marker.setLatLng(p);if(center)map.setView(p,16);return true};map.on('dragstart',()=>window.ReactNativeWebView.postMessage('map-dragged'));</script></body></html>`;

export default function App() {
  const [page, setPage] = useState<Page>("Carte");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [message, setMessage] = useState(initialMessage);
  const [displayName, setDisplayName] = useState("");
  const [clickTarget, setClickTarget] = useState(3);
  const [delay, setDelay] = useState(1600);
  const [listening, setListening] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [lastDetected, setLastDetected] = useState<number | null>(null);
  const [contactModal, setContactModal] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(false);
  const [locationStatus, setLocationStatus] = useState<"searching" | "active" | "denied" | "error">("searching");
  const [locationGranted, setLocationGranted] = useState(false);
  const [locationWatchKey, setLocationWatchKey] = useState(0);
  const [position, setPosition] = useState<Position | null>(null);
  const [following, setFollowing] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [sosPreparing, setSosPreparing] = useState(false);
  const mapRef = useRef<WebView>(null);
  const sosPromptOpen = useRef(false);

  useEffect(() => {
    Promise.all([AsyncStorage.getItem("safeear.contacts"), AsyncStorage.getItem("safeear.message"), AsyncStorage.getItem("safeear.clickTarget"), AsyncStorage.getItem("safeear.delay"), AsyncStorage.getItem("safeear.displayName")]).then(([savedContacts, savedMessage, savedClicks, savedDelay, savedName]) => {
      if (savedContacts) setContacts(parseContacts(savedContacts));
      if (savedMessage) setMessage(savedMessage);
      if (savedClicks) setClickTarget(parseClickTarget(savedClicks));
      if (savedDelay) setDelay(parseClickDelay(savedDelay));
      if (savedName) setDisplayName(savedName);
      setStorageAvailable(true);
    }).catch(() => Alert.alert("Données indisponibles", "Les réglages ne sont pas modifiables durablement. Les valeurs précédentes ne seront pas écrasées.")).finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (!loaded || !storageAvailable) return;
    AsyncStorage.multiSet([["safeear.contacts", JSON.stringify(contacts)], ["safeear.message", message], ["safeear.clickTarget", String(clickTarget)], ["safeear.delay", String(delay)], ["safeear.displayName", displayName]]).catch(() => Alert.alert("Sauvegarde impossible", "Vérifiez l’espace disponible sur l’appareil."));
  }, [loaded, storageAvailable, contacts, message, clickTarget, delay, displayName]);

  useEffect(() => {
    let alive = true;
    Location.getForegroundPermissionsAsync().then(permission => {
      if (!alive) return;
      setLocationGranted(permission.granted);
      setLocationStatus(permission.granted ? "searching" : "denied");
    }).catch(() => { if (alive) setLocationStatus("error"); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const appState = AppState.addEventListener("change", state => {
      if (state !== "active") return;
      Location.getForegroundPermissionsAsync().then(permission => {
        setLocationGranted(permission.granted);
        setLocationStatus(permission.granted ? "searching" : "denied");
        if (permission.granted) setLocationWatchKey(key => key + 1);
        else setPosition(null);
      }).catch(() => setLocationStatus("error"));
    });
    return () => appState.remove();
  }, []);

  useEffect(() => {
    if (!locationGranted) return;
    let alive = true;
    let subscription: Location.LocationSubscription | null = null;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 4000, distanceInterval: 4 }, value => {
      setPosition({ latitude: value.coords.latitude, longitude: value.coords.longitude, accuracy: value.coords.accuracy });
      setLocationStatus("active");
    }).then(watcher => { if (alive) subscription = watcher; else watcher.remove(); }).catch(() => { if (alive) setLocationStatus("error"); });
    return () => { alive = false; subscription?.remove(); };
  }, [locationGranted, locationWatchKey]);

  useEffect(() => {
    if (!position || !mapReady) return;
    mapRef.current?.injectJavaScript(`window.updatePosition(${position.latitude},${position.longitude},${following});true;`);
  }, [position, mapReady, following]);

  const sendEmergency = async () => {
    if (sosPromptOpen.current) return;
    if (!contacts.length) { Alert.alert("Ajoute un contact", "Un destinataire est nécessaire pour préparer un SOS."); return; }
    if (!message.trim()) { Alert.alert("Message manquant", "Saisis un message avant de préparer le SOS."); return; }
    sosPromptOpen.current = true;
    setSosPreparing(true);
    try {
      if (!(await SMS.isAvailableAsync())) { sosPromptOpen.current = false; setSosPreparing(false); Alert.alert("SMS indisponible", "Aucune application SMS utilisable n’est disponible sur ce téléphone."); return; }
      let coordinates: Coordinates | null = null;
      if (locationStatus === "active") {
        try {
          const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          coordinates = { latitude: current.coords.latitude, longitude: current.coords.longitude };
        } catch { coordinates = null; }
      }
      const body = createSOSMessage(message, coordinates);
      const recipients = contacts.map(contact => normalizePhone(contact.phone));
      let confirmationSelected = false;
      Alert.alert("Vérifie ton SOS", `Le message sera préparé pour ${contacts.length} contact${contacts.length === 1 ? "" : "s"}${coordinates ? " avec ta position" : " sans position"}. Il ne partira qu’après validation dans ton application SMS.`, [
        { text: "Annuler", style: "cancel", onPress: () => { sosPromptOpen.current = false; setSosPreparing(false); } },
        { text: "Ouvrir l’application SMS", onPress: () => { confirmationSelected = true; setSosPreparing(false); void SMS.sendSMSAsync(recipients, body).catch(() => Alert.alert("Ouverture impossible", "L’application SMS n’a pas pu être ouverte.")).finally(() => { sosPromptOpen.current = false; }); } },
      ], { cancelable: true, onDismiss: () => { if (!confirmationSelected) { sosPromptOpen.current = false; setSosPreparing(false); } } });
    } catch { sosPromptOpen.current = false; setSosPreparing(false); Alert.alert("SOS indisponible", "Le message n’a pas pu être préparé. Réessaie depuis l’écran SOS."); }
  };

  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (contactModal) { setContactModal(false); return true; }
      if (page !== "Carte") { setPage("Carte"); return true; }
      return false;
    });
    return () => back.remove();
  }, [contactModal, page]);

  useEffect(() => {
    if (!emitter || !listening) return;
    const sub = emitter.addListener("onHeadsetClicks", (event: ClickEvent) => {
      if (testMode) { setLastDetected(event.count); return; }
      if (event.count === clickTarget) void sendEmergency();
    });
    return () => sub.remove();
  }, [listening, testMode, clickTarget, contacts, message, locationStatus]);

  const requestLocationAgain = async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) { setLocationStatus("denied"); if (!permission.canAskAgain) Alert.alert("Autorisation nécessaire", "Active la localisation pour SAFEear dans les réglages Android.", [{ text: "Plus tard", style: "cancel" }, { text: "Ouvrir les réglages", onPress: () => void Linking.openSettings() }]); return; }
      setLocationGranted(true);
      setLocationStatus("searching");
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPosition({ latitude: current.coords.latitude, longitude: current.coords.longitude, accuracy: current.coords.accuracy });
      setLocationStatus("active"); setFollowing(true);
    } catch { setLocationStatus("error"); }
  };
  const startTest = () => {
    if (Platform.OS !== "android" || !native) { Alert.alert("Test Android uniquement", "Les événements des écouteurs se testent dans l’application Android compilée."); return; }
    try { if (!native.startListening(delay)) throw new Error("MediaSession unavailable"); setLastDetected(null); setTestMode(true); setListening(true); }
    catch { Alert.alert("Écoute indisponible", "Android n’a pas ouvert de session média."); }
  };
  const startSOSListener = async () => {
    if (Platform.OS !== "android" || !native) { Alert.alert("Android requis", "Le déclencheur des écouteurs est disponible uniquement dans l’application Android compilée."); return; }
    if (!contacts.length) { Alert.alert("Ajoutez un contact", "Un destinataire est nécessaire pour activer le SOS automatique.", [{ text: "Voir les contacts", onPress: () => setPage("Contacts") }]); return; }
    setTestMode(false);
    try { if (!native.startListening(delay)) throw new Error("MediaSession unavailable"); setListening(true); }
    catch { Alert.alert("Écouteurs non pris en charge", "Android n’a pas démarré la session média."); }
  };
  const stopListening = () => { native?.stopListening(); setListening(false); setTestMode(false); };
  const openContactModal = (contact?: Contact) => {
    setEditingContactId(contact?.id ?? null);
    setContactName(contact?.name ?? "");
    setContactPhone(contact?.phone ?? "");
    setContactModal(true);
  };
  const addContact = () => {
    if (!contactName.trim() || !isValidPhone(contactPhone)) { Alert.alert("Vérifiez le contact", "Saisissez un nom et un numéro valide."); return; }
    const updated = { id: editingContactId ?? `${Date.now()}-${contactPhone}`, name: contactName.trim(), phone: contactPhone.trim() };
    setContacts(current => editingContactId ? current.map(contact => contact.id === editingContactId ? updated : contact) : [...current, updated]);
    setContactName(""); setContactPhone(""); setEditingContactId(null); setContactModal(false);
  };
  const centerMap = () => { if (!position) { void requestLocationAgain(); return; } setFollowing(true); mapRef.current?.injectJavaScript(`window.updatePosition(${position.latitude},${position.longitude},true);true;`); };
  const resetLocalData = () => Alert.alert("Effacer les données locales ?", "Les contacts, le message et les réglages SAFEear seront supprimés de cet appareil.", [{ text: "Annuler", style: "cancel" }, { text: "Effacer", style: "destructive", onPress: () => { stopListening(); setContacts([]); setMessage(initialMessage); setClickTarget(3); setDelay(1600); setDisplayName(""); void AsyncStorage.multiRemove(["safeear.contacts", "safeear.message", "safeear.clickTarget", "safeear.delay", "safeear.displayName"]).catch(() => Alert.alert("Données non effacées", "Le stockage local n’a pas pu être modifié.")); } }]);

  return <SafeAreaView style={s.root} edges={["top", "bottom"]}>
    <View style={s.header}><Pressable style={s.brandGroup} onPress={() => setPage("Carte")}><View style={s.brandMark}><Shield size={25} color={pink} strokeWidth={1.8}/><Text style={s.brandVenus}>♀</Text></View><View><Text style={s.brand}>safeear</Text><Text style={s.brandSub}>ta sécurité, avec toi</Text></View></Pressable><View style={s.topActions}><Pressable accessibilityLabel="Profil" onPress={() => setPage("Profil")} style={s.topIcon}><CircleUserRound size={23} color="#21171d"/></Pressable><Pressable accessibilityLabel="Réglages" onPress={() => setPage("Réglages")} style={s.topIcon}><Settings size={22} color="#21171d"/></Pressable></View></View>
    {page === "Carte" ? <View style={s.mapScreen}><WebView ref={mapRef} source={{ html: mapHtml }} onLoadEnd={() => setMapReady(true)} onMessage={event => { if (event.nativeEvent.data === "map-dragged") setFollowing(false); }} javaScriptEnabled domStorageEnabled originWhitelist={["*"]} style={s.webMap} />
      <View style={s.mapStatus}><View style={[s.locationDot, locationStatus === "active" && s.locationDotActive]}/><View style={{ flex: 1 }}><Text style={s.mapStatusTitle}>{locationStatus === "active" ? "Vous êtes ici" : locationStatus === "denied" ? "Localisation désactivée" : locationStatus === "error" ? "Position indisponible" : "Recherche de votre position…"}</Text><Text style={s.mapStatusSub}>{position ? `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}${position.accuracy ? ` · ±${Math.round(position.accuracy)} m` : ""}` : "La position reste sur votre téléphone."}</Text></View><Pressable accessibilityLabel="Recentrer la carte" onPress={centerMap} style={s.mapCenter}><Crosshair size={19} color={pink}/></Pressable></View>
      {locationStatus !== "active" && <View style={s.locationPrompt}><MapPin size={18} color={pink}/><View style={{ flex: 1 }}><Text style={s.promptTitle}>Active ta localisation</Text><Text style={s.promptSub}>Pour te montrer sur la carte, SAFEear a besoin de l’autorisation de localisation.</Text></View><Pressable onPress={requestLocationAgain} style={s.promptButton}><Text style={s.promptButtonText}>{locationStatus === "denied" ? "Réessayer" : "Activer"}</Text></Pressable></View>}
      <Pressable onPress={() => setPage("SOS")} style={s.mapSOS}><Siren size={19} color="white"/><Text style={s.mapSOSText}>SOS</Text></Pressable>
      <Text style={s.mapAttribution}>Carte © OpenStreetMap · internet requis</Text>
    </View> : <ScrollView contentContainerStyle={s.pageContent} keyboardShouldPersistTaps="handled">
      {page === "Écouteurs" && <>
        <Title kicker="DÉCLENCHEUR" title="Écouteurs" description="Configure les clics que ton casque transmet réellement à Android."/>
        <View style={s.card}><Text style={s.fieldLabel}>NOMBRE DE CLICS</Text><View style={s.stepper}><Pressable accessibilityLabel="Diminuer les clics" style={s.stepButton} onPress={() => setClickTarget(value => Math.max(1, value - 1))}><Text style={s.stepText}>−</Text></Pressable><Text style={s.stepValue}>{clickTarget}<Text style={s.stepUnit}> clics</Text></Text><Pressable accessibilityLabel="Augmenter les clics" style={s.stepButton} onPress={() => setClickTarget(value => Math.min(8, value + 1))}><Text style={s.stepText}>+</Text></Pressable></View><Text style={s.fieldLabel}>DÉLAI ENTRE LES CLICS</Text><View style={s.choiceRow}>{[1000, 1600, 2500].map(value => <Pressable key={value} onPress={() => { setDelay(value); if (listening) native?.startListening(value); }} style={[s.choice, delay === value && s.choiceSelected]}><Text style={[s.choiceText, delay === value && s.choiceTextSelected]}>{value === 1000 ? "1 s" : `${(value / 1000).toFixed(1)} s`}</Text></Pressable>)}</View><View style={s.divider}/><Text style={s.bodyCopy}>Commence par tester les clics sans envoyer de message. La disponibilité dépend du casque et d’Android.</Text><Pressable onPress={testMode ? stopListening : startTest} style={s.secondaryButton}><Text style={s.secondaryText}>{testMode ? "Arrêter le test" : "Tester sans envoyer"}</Text></Pressable>{lastDetected !== null && <Text style={s.detected}>Android a reçu {lastDetected} clic{lastDetected === 1 ? "" : "s"}.</Text>}<Pressable onPress={listening && !testMode ? stopListening : startSOSListener} style={[s.primaryButton, listening && !testMode && s.stopButton]}><Text style={s.primaryButtonText}>{listening && !testMode ? "Désactiver le déclencheur SOS" : "Activer le déclencheur SOS"}</Text><ChevronRight size={17} color="white"/></Pressable><Text style={s.footnote}>Après le déclencheur, SAFEear demande une confirmation puis ouvre l’application SMS. Aucun audio n’est enregistré et SAFEear ne demande pas le microphone. La session active peut intercepter les commandes de lecture ; teste avec ton lecteur. L’écoute en arrière-plan n’est pas garantie.</Text></View>
      </>}
      {page === "SOS" && <><Title kicker="À PORTÉE DE MAIN" title="SOS" description="Vérifie le message, puis confirme son ouverture dans ton application SMS."/><View style={s.card}><Text style={s.fieldLabel}>MESSAGE</Text><TextInput value={message} onChangeText={setMessage} multiline style={s.messageInput} placeholderTextColor="#8b7d84"/><View style={s.locationRow}><MapPin size={18} color={pink}/><View style={{ flex: 1 }}><Text style={s.rowTitle}>Position pour ce SOS</Text><Text style={s.rowSub}>Ajoutée au SMS après confirmation ; aucun suivi périodique.</Text></View><Check size={18} color={pink}/></View><Text style={s.fieldLabel}>DESTINATAIRES · {contacts.length}</Text>{contacts.length ? contacts.map(contact => <ContactRow key={contact.id} contact={contact} onDelete={() => deleteContact(contact.id, contacts, setContacts)}/>) : <Text style={s.rowSub}>Ajoute d’abord une personne de confiance.</Text>}<Pressable disabled={!contacts.length || sosPreparing} style={[s.primaryButton, s.sendButton, (!contacts.length || sosPreparing) && s.disabled]} onPress={() => void sendEmergency()}><Siren size={18} color="white"/><Text style={s.primaryButtonText}>{sosPreparing ? "Préparation…" : "Envoyer un SOS"}</Text></Pressable></View></>}
      {page === "Contacts" && <><Title kicker="TON CERCLE DE CONFIANCE" title="Contacts" description="Les personnes qui recevront ton SOS."/><Pressable style={s.addContact} onPress={() => openContactModal()}><Plus color="white" size={19}/><Text style={s.primaryButtonText}>Ajouter un contact</Text></Pressable>{contacts.length ? contacts.map(contact => <ContactRow key={contact.id} contact={contact} onEdit={() => openContactModal(contact)} onDelete={() => deleteContact(contact.id, contacts, setContacts)}/>) : <View style={s.empty}><Users size={24} color={pink}/><Text style={s.emptyTitle}>Commence par une personne de confiance</Text><Text style={s.rowSub}>Son numéro restera enregistré uniquement sur ce téléphone.</Text></View>}</>}
      {page === "Profil" && <><Title kicker="TON ESPACE" title="Profil" description="Personnalise ton expérience SAFEear."/><View style={s.card}><View style={s.profileAvatar}><CircleUserRound size={31} color={pink}/></View><Text style={s.fieldLabel}>COMMENT T’APPELLES-TU ?</Text><TextInput value={displayName} onChangeText={setDisplayName} style={s.input} placeholder="Ton prénom" placeholderTextColor="#9b8b93"/><Text style={s.footnote}>Ton prénom est enregistré uniquement sur ton téléphone.</Text></View></>}
      {page === "Réglages" && <><Title kicker="CONFIDENTIALITÉ" title="Réglages" description="Tu gardes le contrôle de tes données et autorisations."/><View style={s.card}><View style={s.settingRow}><View style={s.settingIcon}><MapPin size={18} color={pink}/></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>Localisation</Text><Text style={s.rowSub}>{locationStatus === "active" ? "Active pendant l’utilisation" : "À autoriser pour la carte"}</Text></View><Pressable onPress={requestLocationAgain} style={s.textButton}><Text style={s.textButtonLabel}>Vérifier</Text></Pressable></View><View style={s.settingRow}><View style={s.settingIcon}><Bluetooth size={18} color={pink}/></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>Commandes écouteurs</Text><Text style={s.rowSub}>Seulement les événements média accessibles</Text></View><ChevronRight size={17} color="#9b8b93"/></View><View style={s.settingRow}><View style={s.settingIcon}><Siren size={18} color={pink}/></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>Application SMS</Text><Text style={s.rowSub}>Confirmation finale avant envoi</Text></View></View></View><Pressable style={s.resetButton} onPress={resetLocalData}><Text style={s.resetButtonText}>Effacer mes données locales</Text></Pressable><Text style={s.footnote}>La localisation est utilisée lorsque SAFEear est ouvert. Aucun suivi en arrière-plan ni SMS périodique n’est activé. SAFEear n’enregistre pas d’audio. La carte nécessite internet.</Text></>}
    </ScrollView>}
    <View style={s.bottomNav}>{tabs.map(({ name, label, icon: Icon }) => <Pressable accessibilityRole="button" key={name} onPress={() => setPage(name)} style={[s.tab, page === name && s.tabActive]}><Icon size={20} color={page === name ? pink : "#8e858b"}/><Text style={[s.tabLabel, page === name && s.tabLabelActive]}>{label}</Text></Pressable>)}</View>
    <Modal visible={contactModal} transparent animationType="fade" onRequestClose={() => setContactModal(false)}><KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={s.modalShade}><View style={s.modal}><View style={s.modalHeader}><View><Text style={s.modalTitle}>{editingContactId ? "Modifier le contact" : "Ajouter un contact"}</Text><Text style={s.rowSub}>Enregistré uniquement sur cet appareil.</Text></View><Pressable accessibilityLabel="Fermer" onPress={() => setContactModal(false)}><X size={21} color="#55444d"/></Pressable></View><TextInput value={contactName} onChangeText={setContactName} placeholder="Nom" placeholderTextColor="#9b8b93" style={s.input}/><TextInput value={contactPhone} onChangeText={setContactPhone} placeholder="Numéro de téléphone" placeholderTextColor="#9b8b93" keyboardType="phone-pad" style={s.input}/><View style={s.modalActions}><Pressable style={s.secondaryButton} onPress={() => setContactModal(false)}><Text style={s.secondaryText}>Annuler</Text></Pressable><Pressable style={s.primaryButton} onPress={addContact}><Text style={s.primaryButtonText}>{editingContactId ? "Enregistrer" : "Ajouter"}</Text></Pressable></View></View></KeyboardAvoidingView></Modal>
  </SafeAreaView>;
}

function deleteContact(id: string, contacts: Contact[], setContacts: (contacts: Contact[]) => void) { const contact = contacts.find(item => item.id === id); if (!contact) return; Alert.alert("Supprimer ce contact ?", contact.name, [{ text: "Annuler", style: "cancel" }, { text: "Supprimer", style: "destructive", onPress: () => setContacts(contacts.filter(item => item.id !== id)) }]); }
function Title({ kicker, title, description }: { kicker: string; title: string; description: string }) { return <View style={s.pageTitle}><Text style={s.kicker}>{kicker}</Text><Text style={s.heading}>{title}</Text><Text style={s.description}>{description}</Text></View>; }
function ContactRow({ contact, onDelete, onEdit }: { contact: Contact; onDelete: () => void; onEdit?: () => void }) { return <View style={s.contactRow}><View style={s.contactAvatar}><Text style={s.contactInitial}>{contact.name.charAt(0).toUpperCase()}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{contact.name}</Text><Text style={s.rowSub}>{contact.phone}</Text></View>{onEdit && <Pressable accessibilityLabel={`Modifier ${contact.name}`} onPress={onEdit} style={s.iconAction}><Pencil size={16} color={pink}/></Pressable>}<Pressable accessibilityLabel={`Supprimer ${contact.name}`} onPress={onDelete} style={s.iconAction}><Trash2 size={17} color="#9a8b92"/></Pressable></View>; }

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff9fc" }, header: { height: 68, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#f4e3eb", backgroundColor: "#fff" }, brandGroup: { flexDirection: "row", alignItems: "center", gap: 9 }, brandMark: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#fff0f6", position: "relative" }, brandVenus: { position: "absolute", left: 0, right: 0, top: 8, textAlign: "center", color: primary, fontSize: 15, fontWeight: "700" }, brand: { color: "#1c171a", fontSize: 17, fontWeight: "800", letterSpacing: -.6 }, brandSub: { color: "#897a82", fontSize: 9, marginTop: 1 }, topActions: { flexDirection: "row", alignItems: "center", gap: 17 }, topIcon: { width: 34, height: 40, alignItems: "center", justifyContent: "center" }, mapScreen: { flex: 1, position: "relative", backgroundColor: "#f8f3f6" }, webMap: { flex: 1, backgroundColor: "#f4f1f3" }, mapStatus: { position: "absolute", top: 14, left: 14, right: 14, backgroundColor: "#ffffff", borderWidth: 1, borderColor: "#f4e1e9", borderRadius: 21, padding: 14, flexDirection: "row", alignItems: "center", gap: 10, elevation: 3, shadowColor: "#6e2444", shadowOpacity: .09, shadowRadius: 16, shadowOffset: { width: 0, height: 5 } }, locationDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#d2c8ce" }, locationDotActive: { backgroundColor: pink }, mapStatusTitle: { color: "#21191e", fontSize: 12, fontWeight: "700" }, mapStatusSub: { color: "#8c7d85", fontSize: 9, marginTop: 3 }, mapCenter: { width: 38, height: 38, alignItems: "center", justifyContent: "center" }, locationPrompt: { position: "absolute", bottom: 72, left: 14, right: 14, backgroundColor: "white", borderWidth: 1, borderColor: "#f4e1e9", borderRadius: 20, padding: 14, flexDirection: "row", alignItems: "center", gap: 10, elevation: 4, shadowColor: "#6e2444", shadowOpacity: .1, shadowRadius: 15, shadowOffset: { width: 0, height: 4 } }, promptTitle: { color: "#21191e", fontSize: 12, fontWeight: "700" }, promptSub: { color: "#82747c", fontSize: 9, lineHeight: 14, marginTop: 4 }, promptButton: { backgroundColor: primary, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12 }, promptButtonText: { color: "white", fontSize: 10, fontWeight: "700" }, mapSOS: { position: "absolute", bottom: 12, right: 16, width: 62, height: 62, borderRadius: 22, backgroundColor: primary, alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#7d1743", shadowOpacity: .23, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }, mapSOSText: { color: "white", fontSize: 9, fontWeight: "800", marginTop: 2 }, mapAttribution: { position: "absolute", bottom: 5, left: 7, color: "#71666c", fontSize: 8, backgroundColor: "#ffffffd9", paddingHorizontal: 5, paddingVertical: 2, overflow: "hidden", borderRadius: 4 }, bottomNav: { height: 70, borderTopWidth: 1, borderTopColor: "#f2e1e9", backgroundColor: "white", flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingHorizontal: 8 }, tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, minHeight: 56, marginHorizontal: 3, borderRadius: 16 }, tabActive: { backgroundColor: "#fff0f6" }, tabLabel: { color: "#93878d", fontSize: 9, fontWeight: "500" }, tabLabelActive: { color: primary, fontWeight: "700" }, pageContent: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 30, backgroundColor: "#fff9fc" }, pageTitle: { marginBottom: 20 }, kicker: { color: pink, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 }, heading: { color: "#27131d", fontSize: 30, fontWeight: "800", letterSpacing: -.9, marginTop: 8 }, description: { color: "#75676e", fontSize: 12, lineHeight: 18, marginTop: 5 }, card: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#f5e2ea", borderRadius: 22, padding: 18, shadowColor: "#6e2444", shadowOpacity: .045, shadowRadius: 16, shadowOffset: { width: 0, height: 5 }, elevation: 1 }, fieldLabel: { color: "#8a7881", fontSize: 9, fontWeight: "800", letterSpacing: 1, marginBottom: 10, marginTop: 6 }, stepper: { height: 54, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fff6fa", borderRadius: 16, paddingHorizontal: 7 }, stepButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#fce5ef" }, stepText: { color: primary, fontSize: 24, fontWeight: "500" }, stepValue: { color: "#231a1f", fontSize: 20, fontWeight: "800" }, stepUnit: { color: "#82737b", fontSize: 11, fontWeight: "500" }, choiceRow: { flexDirection: "row", gap: 8 }, choice: { flex: 1, paddingVertical: 11, alignItems: "center", backgroundColor: "#fff7fa", borderRadius: 12 }, choiceSelected: { backgroundColor: "#f9dbe8" }, choiceText: { color: "#82747b", fontSize: 11 }, choiceTextSelected: { color: primary, fontWeight: "800" }, divider: { height: 1, backgroundColor: "#f2e9ee", marginVertical: 15 }, bodyCopy: { color: "#71636a", fontSize: 11, lineHeight: 17, marginBottom: 10 }, secondaryButton: { minHeight: 45, alignItems: "center", justifyContent: "center", backgroundColor: "#fff3f8", borderRadius: 14, marginTop: 8, paddingHorizontal: 13 }, secondaryText: { color: primary, fontWeight: "700", fontSize: 11 }, detected: { color: primary, textAlign: "center", fontSize: 11, marginVertical: 11 }, primaryButton: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, backgroundColor: primary, borderRadius: 17, paddingHorizontal: 16, marginTop: 10 }, primaryButtonText: { color: "white", fontSize: 12, fontWeight: "700", flex: 1 }, stopButton: { backgroundColor: "#33252c" }, footnote: { color: "#897b82", fontSize: 9, lineHeight: 14, marginTop: 13 }, messageInput: { minHeight: 98, textAlignVertical: "top", backgroundColor: "#fff5f9", borderRadius: 16, borderWidth: 1, borderColor: "#f5e3eb", padding: 13, color: "#24191f", fontSize: 13, lineHeight: 19 }, locationRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#f2e9ee" }, rowTitle: { color: "#271e23", fontSize: 12, fontWeight: "700" }, rowSub: { color: "#897b82", fontSize: 10, marginTop: 4 }, sendButton: { marginTop: 17 }, disabled: { opacity: .42 }, addContact: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: primary, borderRadius: 15, paddingHorizontal: 14, marginBottom: 12 }, contactRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f2e9ee" }, contactAvatar: { width: 39, height: 39, borderRadius: 20, backgroundColor: "#fce5ef", alignItems: "center", justifyContent: "center" }, contactInitial: { color: primary, fontSize: 14, fontWeight: "800" }, iconAction: { padding: 10 }, empty: { alignItems: "center", padding: 27, gap: 11, backgroundColor: "#fff8fb", borderRadius: 18 }, emptyTitle: { color: "#271e23", textAlign: "center", fontSize: 13, fontWeight: "700" }, profileAvatar: { width: 72, height: 72, alignItems: "center", justifyContent: "center", backgroundColor: "#fff0f6", borderRadius: 36, alignSelf: "center", marginBottom: 8 }, input: { minHeight: 46, paddingHorizontal: 12, borderRadius: 13, backgroundColor: "#fff7fa", color: "#271e23", fontSize: 12 }, settingRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f2e9ee" }, settingIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center" }, textButton: { paddingHorizontal: 8, paddingVertical: 10 }, textButtonLabel: { color: primary, fontSize: 10, fontWeight: "800" }, resetButton: { marginTop: 20, padding: 13, alignItems: "center" }, resetButtonText: { color: "#9e294b", fontSize: 11, fontWeight: "700" }, modalShade: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#1b111a66" }, modal: { backgroundColor: "white", borderRadius: 22, padding: 19, shadowColor: "#311d27", shadowOpacity: .16, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 7 }, modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 9 }, modalTitle: { color: "#21191e", fontSize: 17, fontWeight: "800" }, modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 12 }
});
