import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert, Modal, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Location from "expo-location";
import { EventEmitter, requireNativeModule } from "expo-modules-core";
import { Bluetooth, Check, ChevronRight, CircleHelp, Headphones, Home, MapPin, Plus, Settings, Shield, ShieldCheck, Siren, Trash2, Users, X } from "lucide-react-native";

type Contact = { id: string; name: string; phone: string };
type Tab = "Accueil" | "Écouteurs" | "SOS" | "Contacts" | "Réglages";
type ClickEvent = { count: number };
const tabs: { name: Tab; icon: typeof Home }[] = [{ name: "Accueil", icon: Home }, { name: "Écouteurs", icon: Headphones }, { name: "SOS", icon: Siren }, { name: "Contacts", icon: Users }, { name: "Réglages", icon: Settings }];
const native = Platform.OS === "android" ? requireNativeModule("Safeear") : null;
const emitter = native ? new EventEmitter(native) : null;
const blue = "#ff78b7";
const primary = "#bf245f";

export default function App() {
  const [tab, setTab] = useState<Tab>("Accueil");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("J’ai besoin d’aide. Voici ma position :");
  const [clickTarget, setClickTarget] = useState(3);
  const [delay, setDelay] = useState(1600);
  const [listening, setListening] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [lastDetected, setLastDetected] = useState<number | null>(null);
  const [contactModal, setContactModal] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [locationEnabled, setLocationEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(false);

  useEffect(() => {
    if (Platform.OS === "android") PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS).then(setSmsEnabled).catch(() => {});
    Promise.all([AsyncStorage.getItem("contacts"), AsyncStorage.getItem("message"), AsyncStorage.getItem("clickTarget"), AsyncStorage.getItem("delay")]).then(([savedContacts, savedMessage, savedClicks, savedDelay]) => {
      if (savedContacts) setContacts(JSON.parse(savedContacts));
      if (savedMessage) setMessage(savedMessage);
      if (savedClicks) setClickTarget(Number(savedClicks));
      if (savedDelay) setDelay(Number(savedDelay));
    }).catch(() => Alert.alert("Stockage indisponible", "Les données locales n’ont pas pu être lues.")).finally(() => setLoaded(true));
  }, []);
  useEffect(() => { if (loaded) AsyncStorage.setItem("contacts", JSON.stringify(contacts)).catch(() => Alert.alert("Sauvegarde impossible", "Vérifiez l’espace disponible sur l’appareil.")); }, [contacts, loaded]);
  useEffect(() => { if (loaded) AsyncStorage.setItem("message", message).catch(() => {}); }, [message, loaded]);
  useEffect(() => { if (loaded) AsyncStorage.setItem("clickTarget", String(clickTarget)).catch(() => {}); }, [clickTarget, loaded]);
  useEffect(() => { if (loaded) AsyncStorage.setItem("delay", String(delay)).catch(() => {}); }, [delay, loaded]);

  const sendEmergency = async () => {
    if (!contacts.length || !native) return;
    if (Platform.OS === "android" && !(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS))) {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS, { title: "Autoriser l’envoi du SOS", message: "SAFEear a besoin de votre autorisation Android pour transmettre le SMS.", buttonPositive: "Autoriser", buttonNegative: "Refuser" });
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) { Alert.alert("SMS non envoyé", "La permission SMS a été refusée."); return; }
    }
    let coords: string | null = null;
    if (locationEnabled) {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.granted) {
          const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          coords = `https://maps.google.com/?q=${position.coords.latitude},${position.coords.longitude}`;
        }
      } catch { coords = null; }
    }
    const body = `${message}${coords ? ` ${coords}` : " (position indisponible)"}`;
    try {
      for (const contact of contacts) native.sendSms(contact.phone.replace(/[\s()-]/g, ""), body);
      Alert.alert("SOS transmis", `Android a accepté le SMS pour ${contacts.length} contact${contacts.length > 1 ? "s" : ""}. La livraison dépend de votre opérateur.`);
    } catch (error) {
      Alert.alert("Envoi impossible", "Le SMS n’a pas pu être envoyé. Vérifiez la permission SMS, la carte SIM et le réseau mobile.");
    }
  };

  useEffect(() => {
    if (!emitter || !listening) return;
    const subscription = emitter.addListener("onHeadsetClicks", (event: ClickEvent) => {
      if (testMode) { setLastDetected(event.count); return; }
      if (event.count === clickTarget) void sendEmergency();
    });
    return () => subscription.remove();
  }, [listening, testMode, clickTarget, contacts, message, locationEnabled]);

  const startTest = () => {
    if (Platform.OS !== "android" || !native) { Alert.alert("Test Android uniquement", "La détection Bluetooth doit être testée dans l’application Android compilée."); return; }
    try {
      native.startListening(delay);
      setLastDetected(null);
      setTestMode(true);
      setListening(true);
    } catch { Alert.alert("Écoute indisponible", "Android n’a pas ouvert de session média."); }
  };
  const beginListening = async () => {
    if (Platform.OS !== "android" || !native) { Alert.alert("Fonction Android requise", "Le déclencheur d’écouteurs et l’envoi direct de SMS ne fonctionnent que dans l’application Android compilée."); return; }
    if (!contacts.length) { Alert.alert("Ajoutez un contact SOS", "Un destinataire est nécessaire avant d’activer l’envoi automatique.", [{ text: "OK", onPress: () => setTab("Contacts") }]); return; }
    const smsPermission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS, { title: "Autoriser l’envoi du SOS", message: "SAFEear utilisera cette permission uniquement après le nombre de clics que vous avez configuré.", buttonPositive: "Autoriser", buttonNegative: "Refuser" });
    if (smsPermission !== PermissionsAndroid.RESULTS.GRANTED) { Alert.alert("Permission nécessaire", "Android n’a pas autorisé l’envoi direct de SMS. Le déclencheur reste désactivé."); return; }
    setSmsEnabled(true);
    setTestMode(false);
    try {
      const started = native?.startListening(delay);
      if (!started) throw new Error("MediaSession unavailable");
      setListening(true);
    } catch { Alert.alert("Écouteurs non pris en charge", "Android n’a pas fourni de session média. Aucun clic n’a été détecté."); }
  };
  const stopListening = () => { native?.stopListening(); setListening(false); setTestMode(false); };
  const addContact = () => {
    if (!contactName.trim() || !/^\+?[\d\s()-]{6,}$/.test(contactPhone.trim())) { Alert.alert("Vérifiez les informations", "Saisissez un nom et un numéro de téléphone valide."); return; }
    setContacts(current => [...current, { id: `${Date.now()}`, name: contactName.trim(), phone: contactPhone.trim() }]);
    setContactName(""); setContactPhone(""); setContactModal(false);
  };
  const pageTitle = tab === "SOS" ? "Action SOS" : tab;

  return <SafeAreaView style={s.root} edges={["top", "bottom"]}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.top}><View style={s.brandIcon}><ShieldCheck color={blue} size={22}/></View><View style={{ flex: 1 }}><Text style={s.brand}>SAFEear</Text><Text style={s.subtitle}>Sécurité personnelle</Text></View><View style={s.status}><View style={s.dot}/><Text style={s.statusText}>SUR CET APPAREIL</Text></View></View>
      <View style={s.titleRow}><View><Text style={s.kicker}>VOTRE ESPACE</Text><Text style={s.title}>{pageTitle}<Text style={{ color: blue }}>.</Text></Text></View></View>
      {tab === "Accueil" && <>
        <View style={s.hero}><View style={s.heroBadge}><ShieldCheck size={14} color="#ffd1e5"/><Text style={s.heroBadgeText}>MODE SÉCURITÉ</Text></View><Text style={s.heroTitle}>Prête quand{`\n`}vous en avez besoin.</Text><Text style={s.body}>Configurez un contact et vos écouteurs. SAFEear ne déclenche un SOS qu’après les clics choisis.</Text><Pressable style={s.primary} onPress={() => setTab("SOS")}><Siren size={17} color="white"/><Text style={s.primaryText}>Préparer mon SOS</Text><ChevronRight size={17} color="white"/></Pressable><View style={s.heroFoot}><Shield size={14} color="#ffc1dc"/><Text style={s.mutedSmall}>Les SMS automatiques nécessitent la permission Android.</Text></View></View>
        <Text style={s.sectionLabel}>RACCOURCIS</Text>
        <Row icon={Headphones} title="Déclencheur écouteurs" sub={testMode ? "Test d’écoute en cours" : listening ? `${clickTarget} clics · écoute active` : "Configurer le nombre de clics"} onPress={() => setTab("Écouteurs")} />
        <Row icon={Users} title="Contacts de confiance" sub={`${contacts.length} contact${contacts.length === 1 ? "" : "s"}`} onPress={() => setTab("Contacts")} />
        <View style={s.notice}><CircleHelp size={17} color="#ff9ac8"/><Text style={s.noticeText}>La disponibilité des clics dépend des écouteurs et d’Android. Testez le déclencheur avant de compter dessus.</Text></View>
      </>}
      {tab === "Écouteurs" && <>
        <View style={s.panel}><View style={s.panelHead}><View style={s.iconTile}><Bluetooth color="#ff9ac8" size={19}/></View><View style={{ flex: 1 }}><Text style={s.panelTitle}>Déclencheur SOS</Text><Text style={s.panelSub}>Événements média reçus par Android</Text></View><View style={[s.dot, listening && { backgroundColor: "#72d9ad" }]}/></View>
          <Text style={s.fieldLabel}>NOMBRE DE CLICS RAPIDES</Text><View style={s.stepper}><Pressable style={s.stepButton} onPress={() => setClickTarget(Math.max(1, clickTarget - 1))}><Text style={s.stepText}>−</Text></Pressable><Text style={s.stepValue}>{clickTarget}<Text style={s.stepUnit}> clics</Text></Text><Pressable style={s.stepButton} onPress={() => setClickTarget(Math.min(8, clickTarget + 1))}><Text style={s.stepText}>+</Text></Pressable></View>
          <Text style={s.fieldLabel}>DÉLAI ENTRE LES CLICS</Text><View style={s.choiceRow}>{[1000, 1600, 2500].map(value => <Pressable key={value} onPress={() => { setDelay(value); if (listening) native?.startListening(value); }} style={[s.choice, delay === value && s.choiceSelected]}><Text style={[s.choiceText, delay === value && { color: "#ffc1dc" }]}>{(value / 1000).toFixed(value === 1000 ? 0 : 1)} s</Text></Pressable>)}</View>
          <View style={s.divider}/><Text style={s.explain}>Testez d’abord les clics sans envoyer de message. Pour le SOS automatique, Android demande l’autorisation SMS et l’envoi part immédiatement après le déclencheur choisi.</Text>
          <Pressable onPress={testMode ? stopListening : startTest} style={[s.secondary, { alignItems: "center" }]}><Text style={s.secondaryText}>{testMode ? "Arrêter le test" : "Tester sans envoyer de SOS"}</Text></Pressable>
          {lastDetected !== null && <Text style={s.detected}>Android a reçu {lastDetected} clic{lastDetected > 1 ? "s" : ""} dans la séquence.</Text>}
          <Pressable onPress={listening && !testMode ? stopListening : beginListening} style={[s.primary, listening && !testMode && s.danger]}>{listening && !testMode ? <X size={17} color="white"/> : <Bluetooth size={17} color="white"/>}<Text style={s.primaryText}>{listening && !testMode ? "Désactiver le déclencheur" : "Activer le SOS automatique"}</Text></Pressable>
        </View>
        <View style={s.notice}><CircleHelp size={17} color="#80b6f5"/><Text style={s.noticeText}>La session média reçoit uniquement les commandes effectivement transmises par vos écouteurs. Cette version ne peut garantir la réception écran verrouillé ou application fermée.</Text></View>
      </>}
      {tab === "SOS" && <>
        <View style={[s.panel, { borderColor: "#643146" }]}><View style={s.panelHead}><View style={[s.iconTile, { backgroundColor: "#482331" }]}><Siren color="#ff8fc2" size={19}/></View><View style={{ flex: 1 }}><Text style={s.panelTitle}>Message d’urgence</Text><Text style={s.panelSub}>Envoyé aux contacts sélectionnés</Text></View></View><TextInput value={message} onChangeText={setMessage} multiline style={s.messageInput} placeholderTextColor="#738096"/><View style={s.divider}/><Pressable style={s.optionRow} onPress={() => setLocationEnabled(!locationEnabled)}><MapPin size={17} color={blue}/><View style={{ flex: 1 }}><Text style={s.rowTitle}>Joindre ma position actuelle</Text><Text style={s.rowSub}>Récupérée au moment du SOS</Text></View><SwitchLike value={locationEnabled}/></Pressable><Text style={s.fieldLabel}>DESTINATAIRES · {contacts.length}</Text>{contacts.length ? contacts.map(contact => <View key={contact.id} style={s.contactLine}><View style={s.avatar}><Text style={s.avatarText}>{contact.name.charAt(0).toUpperCase()}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{contact.name}</Text><Text style={s.rowSub}>{contact.phone}</Text></View><Check size={17} color="#72d9ad"/></View>) : <Text style={s.panelSub}>Ajoutez au moins un contact dans l’onglet Contacts.</Text>}</View>
        <Pressable disabled={!contacts.length} style={[s.sosButton, !contacts.length && { opacity: .4 }]} onPress={() => Alert.alert("Envoyer le SOS maintenant ?", `Un SMS sera envoyé sans autre confirmation à ${contacts.length} contact${contacts.length === 1 ? "" : "s"}.`, [{ text: "Annuler", style: "cancel" }, { text: "Envoyer", style: "destructive", onPress: () => void sendEmergency() }])}><Siren size={18} color="white"/><Text style={s.primaryText}>Envoyer le SOS maintenant</Text></Pressable>
      </>}
      {tab === "Contacts" && <>
        <View style={s.panelHead}><View style={{ flex: 1 }}><Text style={s.panelTitle}>Personnes de confiance</Text><Text style={s.panelSub}>SMS SOS envoyé à chaque contact ici.</Text></View><Pressable style={s.addBtn} onPress={() => setContactModal(true)}><Plus color="white" size={18}/></Pressable></View>
        {contacts.length === 0 ? <View style={s.empty}><View style={s.iconTile}><Users color="#78b4ff" size={19}/></View><Text style={s.panelTitle}>Aucun contact pour le moment</Text><Text style={s.panelSub}>Ajoutez une personne pour pouvoir préparer l’envoi SOS.</Text><Pressable style={s.secondary} onPress={() => setContactModal(true)}><Text style={s.secondaryText}>Ajouter un contact</Text></Pressable></View> : contacts.map(contact => <View key={contact.id} style={s.contactCard}><View style={s.avatar}><Text style={s.avatarText}>{contact.name.charAt(0).toUpperCase()}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{contact.name}</Text><Text style={s.rowSub}>{contact.phone}</Text></View><Pressable onPress={() => Alert.alert("Supprimer ce contact ?", contact.name, [{ text: "Annuler", style: "cancel" }, { text: "Supprimer", style: "destructive", onPress: () => setContacts(list => list.filter(item => item.id !== contact.id)) }])}><Trash2 size={17} color="#9ba8bb"/></Pressable></View>)}
        <View style={s.notice}><ShieldCheck size={17} color="#80b6f5"/><Text style={s.noticeText}>Les coordonnées sont stockées sur ce téléphone. Vérifiez les numéros avant d’activer le SOS automatique.</Text></View>
      </>}
      {tab === "Réglages" && <>
        <View style={s.panel}><Text style={s.panelTitle}>Permissions Android</Text><Text style={s.panelSub}>Demandées uniquement lorsque nécessaire.</Text><View style={s.optionRow}><Bluetooth size={17} color={blue}/><View style={{ flex: 1 }}><Text style={s.rowTitle}>Commandes média</Text><Text style={s.rowSub}>Selon la prise en charge du casque</Text></View><Text style={s.permissionTag}>SESSION</Text></View><View style={s.optionRow}><MapPin size={17} color={blue}/><View style={{ flex: 1 }}><Text style={s.rowTitle}>Localisation</Text><Text style={s.rowSub}>Position au moment de l’alerte</Text></View><Text style={s.permissionTag}>À LA DEMANDE</Text></View><View style={s.optionRow}><Siren size={17} color={blue}/><View style={{ flex: 1 }}><Text style={s.rowTitle}>Envoi de SMS</Text><Text style={s.rowSub}>Autorisation système spéciale</Text></View><Text style={s.permissionTag}>{smsEnabled ? "AUTORISÉ" : "À L’ACTIVATION"}</Text></View></View>
        <View style={s.notice}><CircleHelp size={17} color="#80b6f5"/><Text style={s.noticeText}>Les SMS peuvent entraîner des frais opérateur. Les règles Android et Google Play peuvent limiter cette permission. En danger immédiat, appelez les secours.</Text></View>
        {listening && <Pressable style={s.secondary} onPress={stopListening}><Text style={s.secondaryText}>Désactiver l’écoute</Text></Pressable>}
      </>}
    </ScrollView>
    <View style={s.bottomNav}>{tabs.map(({ name, icon: Icon }) => <Pressable key={name} onPress={() => setTab(name)} style={s.tab}><Icon size={20} color={tab === name ? blue : "#8793a7"}/><Text style={[s.tabText, tab === name && { color: blue }]}>{name}</Text></Pressable>)}</View>
    <Modal visible={contactModal} transparent animationType="fade" onRequestClose={() => setContactModal(false)}><View style={s.modalShade}><View style={s.modal}><View style={s.modalHead}><View><Text style={s.panelTitle}>Ajouter un contact</Text><Text style={s.panelSub}>Stocké uniquement sur cet appareil.</Text></View><Pressable onPress={() => setContactModal(false)}><X size={20} color="#a6b0c1"/></Pressable></View><TextInput value={contactName} onChangeText={setContactName} placeholder="Nom" placeholderTextColor="#738096" style={s.input}/><TextInput value={contactPhone} onChangeText={setContactPhone} placeholder="Téléphone (ex. +33 6...)" placeholderTextColor="#738096" keyboardType="phone-pad" style={s.input}/><View style={s.modalActions}><Pressable style={s.secondary} onPress={() => setContactModal(false)}><Text style={s.secondaryText}>Annuler</Text></Pressable><Pressable style={s.primary} onPress={addContact}><Text style={s.primaryText}>Enregistrer</Text></Pressable></View></View></View></Modal>
  </SafeAreaView>;
}

function Row({ icon: Icon, title, sub, onPress }: { icon: typeof Home; title: string; sub: string; onPress: () => void }) { return <Pressable style={s.row} onPress={onPress}><View style={s.iconTile}><Icon color="#78b4ff" size={18}/></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{title}</Text><Text style={s.rowSub}>{sub}</Text></View><ChevronRight size={17} color="#738096"/></Pressable>; }
function SwitchLike({ value }: { value: boolean }) { return <View style={[s.switch, value && s.switchOn]}><View style={[s.switchDot, value && s.switchDotOn]}/></View>; }

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#120c11" }, content: { paddingTop: 12, paddingHorizontal: 20, paddingBottom: 28 }, top: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 27 }, brandIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: "#182c43", alignItems: "center", justifyContent: "center" }, brand: { color: "#f1f5fb", fontSize: 16, fontWeight: "800", letterSpacing: -.3 }, subtitle: { color: "#7f8ba0", fontSize: 10, marginTop: 2 }, status: { flexDirection: "row", alignItems: "center", gap: 6 }, statusText: { color: "#7f8ba0", fontSize: 8, letterSpacing: .6 }, dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#5ad5a3" }, titleRow: { marginBottom: 17 }, kicker: { color: "#8491a5", fontSize: 9, letterSpacing: 1.5, fontWeight: "700" }, title: { color: "#f1f4f9", fontSize: 27, fontWeight: "800", marginTop: 5 }, hero: { padding: 22, borderRadius: 24, backgroundColor: "#2b1721", borderWidth: 1, borderColor: "#693047", marginBottom: 26 }, heroBadge: { flexDirection: "row", alignItems: "center", gap: 7, alignSelf: "flex-start", backgroundColor: "#482336", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 }, heroBadgeText: { color: "#ffc1dc", fontSize: 8, fontWeight: "800", letterSpacing: .8 }, heroTitle: { color: "#f3f6fb", fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -.6, marginTop: 16 }, body: { color: "#a4b0c1", fontSize: 12, lineHeight: 19, marginTop: 8, marginBottom: 17 }, primary: { minHeight: 47, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 15, backgroundColor: primary, borderRadius: 12 }, primaryText: { color: "white", fontSize: 12, fontWeight: "700", flex: 1 }, heroFoot: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 }, mutedSmall: { color: "#8ea0b8", fontSize: 9, flex: 1 }, sectionLabel: { color: "#7f8ba0", fontSize: 9, letterSpacing: 1.2, fontWeight: "700", marginBottom: 6 }, row: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#202a37" }, rowTitle: { color: "#e5eaf2", fontSize: 12, fontWeight: "600" }, rowSub: { color: "#8995a8", fontSize: 10, marginTop: 4 }, iconTile: { width: 38, height: 38, borderRadius: 12, backgroundColor: "#462238", alignItems: "center", justifyContent: "center" }, notice: { flexDirection: "row", gap: 10, padding: 13, backgroundColor: "#121c29", borderRadius: 12, borderWidth: 1, borderColor: "#223248", marginTop: 18 }, noticeText: { color: "#9aabc0", fontSize: 10, lineHeight: 16, flex: 1 }, panel: { padding: 16, backgroundColor: "#20151d", borderRadius: 17, borderWidth: 1, borderColor: "#392633" }, panelHead: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 14 }, panelTitle: { color: "#eff3f9", fontSize: 14, fontWeight: "700" }, panelSub: { color: "#8995a8", fontSize: 10, lineHeight: 15, marginTop: 4 }, fieldLabel: { color: "#8592a7", fontSize: 9, fontWeight: "700", letterSpacing: 1, marginTop: 14, marginBottom: 9 }, stepper: { height: 52, borderRadius: 12, backgroundColor: "#170f15", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 7 }, stepButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#3d2131", alignItems: "center", justifyContent: "center" }, stepText: { color: "#91bcf3", fontSize: 22 }, stepValue: { color: "#f2f5fa", fontSize: 19, fontWeight: "700" }, stepUnit: { color: "#8996aa", fontSize: 11, fontWeight: "500" }, choiceRow: { flexDirection: "row", gap: 8 }, choice: { flex: 1, paddingVertical: 10, alignItems: "center", backgroundColor: "#0e141d", borderWidth: 1, borderColor: "#293442", borderRadius: 9 }, choiceSelected: { backgroundColor: "#3d2131", borderColor: "#ff78b7" }, choiceText: { color: "#98a5b8", fontSize: 11 }, divider: { height: 1, backgroundColor: "#252f3c", marginVertical: 15 }, explain: { color: "#9ba7b9", fontSize: 10, lineHeight: 16, marginBottom: 14 }, detected: { color: "#ffc1dc", fontSize: 11, textAlign: "center", marginVertical: 11 }, danger: { backgroundColor: "#a92d59" }, messageInput: { minHeight: 90, textAlignVertical: "top", backgroundColor: "#0e141d", borderWidth: 1, borderColor: "#303a49", borderRadius: 11, color: "#e8edf5", padding: 11, fontSize: 12, lineHeight: 18 }, optionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 }, switch: { width: 40, height: 23, borderRadius: 14, backgroundColor: "#343e4c", padding: 3, justifyContent: "center" }, switchOn: { backgroundColor: blue }, switchDot: { width: 17, height: 17, borderRadius: 9, backgroundColor: "#d4dbe5" }, switchDotOn: { alignSelf: "flex-end", backgroundColor: "white" }, contactLine: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }, avatar: { width: 35, height: 35, borderRadius: 18, backgroundColor: "#51283e", alignItems: "center", justifyContent: "center" }, avatarText: { color: "#ffc0dc", fontSize: 13, fontWeight: "700" }, sosButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, marginTop: 14, padding: 15, borderRadius: 12, backgroundColor: "#a92d59" }, addBtn: { width: 39, height: 39, backgroundColor: primary, borderRadius: 12, alignItems: "center", justifyContent: "center" }, empty: { alignItems: "center", backgroundColor: "#131a24", borderWidth: 1, borderColor: "#25303e", borderRadius: 16, padding: 24, gap: 10 }, secondary: { paddingHorizontal: 15, paddingVertical: 11, backgroundColor: "#222d3b", borderRadius: 10, marginTop: 10 }, secondaryText: { color: "#c5d5e9", fontWeight: "600", fontSize: 11 }, contactCard: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: "#131a24", borderWidth: 1, borderColor: "#25303e", borderRadius: 13, padding: 12, marginTop: 9 }, permissionTag: { color: "#8aa5c5", fontSize: 8 }, bottomNav: { minHeight: 64, borderTopWidth: 1, borderTopColor: "#3a2632", backgroundColor: "#1a1118", flexDirection: "row", justifyContent: "space-around", paddingTop: 8, paddingBottom: Platform.OS === "android" ? 5 : 14 }, tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 }, tabText: { color: "#8793a7", fontSize: 9 }, modalShade: { flex: 1, backgroundColor: "#0009", justifyContent: "center", padding: 20 }, modal: { backgroundColor: "#161e29", borderWidth: 1, borderColor: "#303b4b", borderRadius: 18, padding: 18 }, modalHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 13 }, input: { borderWidth: 1, borderColor: "#303a49", borderRadius: 10, backgroundColor: "#0e141d", padding: 12, color: "#eff3f9", fontSize: 12, marginTop: 9 }, modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 9, marginTop: 12 }
});
