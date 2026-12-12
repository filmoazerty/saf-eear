import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { Bluetooth, Check, ChevronLeft, Crosshair, Headphones, MapPin, Minus, Plus, Settings, Shield, ShieldCheck, Siren, Trash2, UserRound, Users, X } from "lucide-react";
import { toast } from "sonner";
import { isValidPhone, normalizePhone, parseClickDelay, parseContacts } from "../../app/safety";
import { SafeearNative, type LocationFix, type MediaButtonRules, type MediaKey } from "../native/SafeearNative";
import "../SafeearMap.css";

type Contact = { id: string; name: string; phone: string };
type Page = "Carte" | "SOS" | "Contacts" | "Écouteurs" | "Profil" | "Réglages";
const initialMessage = "J’ai besoin d’aide. Voici ma position :";
const load = <T,>(key: string, initial: T): T => { try { const value = localStorage.getItem(`safeear.${key}`); return value ? JSON.parse(value) as T : initial; } catch { return initial; } };
const loadContacts = (): Contact[] => { try { return parseContacts(localStorage.getItem("safeear.contacts")); } catch { return []; } };
const save = (key: string, value: string) => { try { localStorage.setItem(`safeear.${key}`, value); } catch { toast.error("La sauvegarde locale est indisponible sur cet appareil."); } };
const nav: { page: Page; label: string; icon: typeof MapPin }[] = [
  { page: "Carte", label: "Carte", icon: MapPin },
  { page: "SOS", label: "SOS", icon: Siren },
  { page: "Contacts", label: "Contacts", icon: Users },
  { page: "Écouteurs", label: "Écouteurs", icon: Headphones },
];
const mediaButtonLabels: Record<MediaKey, string> = {
  playPause: "Lecture / Pause",
  next: "Piste suivante",
  previous: "Piste précédente",
  fastForward: "Avance rapide",
  rewind: "Retour rapide",
};
const loadButtonRules = (): MediaButtonRules => {
  const defaults: MediaButtonRules = { playPause: 3, next: 0, previous: 0, fastForward: 0, rewind: 0, leftSource: "off", leftClicks: 3 };
  const saved = load<Partial<MediaButtonRules>>("buttonRules", {});
  const source: MediaButtonRules["leftSource"] = (["off", "playPause", "next", "previous", "fastForward", "rewind"] as const).includes(saved.leftSource ?? "off") ? saved.leftSource ?? "off" : "off";
  return { ...defaults, ...saved, leftSource: source, leftClicks: saved.leftClicks === 4 ? 4 : 3 };
};

export default function Index() {
  const [page, setPage] = useState<Page>("Carte");
  const [contacts, setContacts] = useState<Contact[]>(loadContacts);
  const [name, setName] = useState(() => load("name", ""));
  const [message, setMessage] = useState(() => load("message", initialMessage));
  const [position, setPosition] = useState<{ lat: number; lon: number } | null>(null);
  const [locationError, setLocationError] = useState("");
  const [locationLoading, setLocationLoading] = useState(false);
  const [contactModal, setContactModal] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [buttonRules, setButtonRules] = useState<MediaButtonRules>(loadButtonRules);
  const [delay, setDelay] = useState(() => parseClickDelay(String(load("delay", 1600))));
  const [listening, setListening] = useState(false);
  const [lastDetected, setLastDetected] = useState<number | null>(null);
  const [lastDetectedButton, setLastDetectedButton] = useState<MediaKey | null>(null);
  const [automaticSOS, setAutomaticSOS] = useState(false);
  const [bluetoothConnected, setBluetoothConnected] = useState<boolean | null>(null);
  const nativeLocationHandle = useRef<PluginListenerHandle | null>(null);
  const sosPending = useRef(false);
  const isNative = Capacitor.isNativePlatform();

  const startNativeLocation = useCallback(async () => {
    if (!nativeLocationHandle.current) {
      nativeLocationHandle.current = await SafeearNative.addListener("locationChanged", (fix: LocationFix) => {
        setPosition({ lat: fix.latitude, lon: fix.longitude });
        setLocationError("");
      });
    }
    await SafeearNative.startLocationUpdates();
  }, []);

  useEffect(() => { save("contacts", JSON.stringify(contacts)); }, [contacts]);
  useEffect(() => { save("name", JSON.stringify(name)); }, [name]);
  useEffect(() => { save("message", JSON.stringify(message)); }, [message]);
  useEffect(() => { save("buttonRules", JSON.stringify(buttonRules)); }, [buttonRules]);
  useEffect(() => { save("delay", JSON.stringify(delay)); }, [delay]);

  useEffect(() => {
    if (!isNative) {
      setLocationError("Dans l’aperçu web, la localisation dépend du navigateur. Dans l’APK, elle est demandée via Android.");
      return;
    }
    let mounted = true;
    const refreshPermission = async () => {
      try {
        const permission = await SafeearNative.checkLocationPermission();
        if (!mounted) return;
        if (permission.granted) {
          setLocationError("");
          await startNativeLocation();
        } else {
          setLocationError("Autorise la localisation pour SAFEear dans les paramètres Android.");
        }
      } catch {
        if (mounted) setLocationError("Impossible de vérifier l’autorisation Android.");
      }
    };
    const onResume = () => { if (document.visibilityState === "visible") void refreshPermission(); };
    void refreshPermission();
    document.addEventListener("visibilitychange", onResume);
    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onResume);
      nativeLocationHandle.current?.remove();
      nativeLocationHandle.current = null;
      void SafeearNative.stopLocationUpdates();
    };
  }, [isNative, startNativeLocation]);

  const enableLocation = async () => {
    setLocationLoading(true);
    try {
      if (isNative) {
        const permission = await SafeearNative.requestLocationPermission();
        if (!permission.granted) {
          setLocationError("Autorisation refusée. Elle est nécessaire pour afficher ta position.");
          if (window.confirm("La localisation est désactivée. Ouvrir les paramètres Android de SAFEear ?")) await SafeearNative.openAppSettings();
          return;
        }
        setLocationError("");
        await startNativeLocation();
        return;
      }
      if (!navigator.geolocation) {
        setLocationError("La géolocalisation n’est pas disponible dans ce navigateur.");
        return;
      }
      await new Promise<void>((resolve, reject) => navigator.geolocation.getCurrentPosition(({ coords }) => {
        setPosition({ lat: coords.latitude, lon: coords.longitude });
        setLocationError("");
        resolve();
      }, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }));
    } catch {
      setLocationError(isNative ? "Position indisponible. Vérifie la localisation Android et réessaie." : "Autorise la localisation du navigateur, puis réessaie.");
      toast.error("La position n’a pas pu être récupérée.");
    } finally {
      setLocationLoading(false);
    }
  };

  const prepareSms = async (recipients: string[], body: string) => {
    if (sosPending.current) return;
    if (!recipients.length) { toast.error("Ajoute d’abord un contact de confiance."); return; }
    if (!position) { toast.error("Active la localisation avant de préparer le SOS."); return; }
    if (!message.trim()) { toast.error("Saisis ton message SOS avant de continuer."); return; }
    if (!window.confirm("Vérifie les destinataires et confirme l’ouverture de l’application SMS. L’envoi restera à valider dans cette application.")) return;
    sosPending.current = true;
    try {
      if (isNative) {
        await SafeearNative.openSmsComposer({ recipients, message: body });
      } else {
        window.location.href = `sms:${recipients.join(",")}?body=${encodeURIComponent(body)}`;
      }
      toast.success("Application SMS ouverte. Vérifie puis confirme l’envoi.");
    } catch {
      toast.error("Impossible d’ouvrir l’application SMS sur cet appareil.");
    } finally {
      sosPending.current = false;
    }
  };

  const sms = (contact: Contact) => {
    if (!position) { toast.error("La position n’est pas disponible."); return; }
    const body = `${message} https://maps.google.com/?q=${position.lat},${position.lon}`;
    void prepareSms([normalizePhone(contact.phone)], body);
  };

  const triggerSOS = () => {
    if (isNative) {
      void SafeearNative.stopListening();
      setListening(false);
    }
    if (!position) { toast.error("La position n’est pas disponible. Active la localisation avant le SOS."); return; }
    const body = `${message} https://maps.google.com/?q=${position.lat},${position.lon}`;
    void prepareSms(contacts.map(contact => normalizePhone(contact.phone)), body);
  };

  useEffect(() => {
    if (!isNative) return;
    let handle: PluginListenerHandle | null = null;
    SafeearNative.addListener("headsetClicks", ({ count, button }) => { setLastDetected(count); setLastDetectedButton(button); }).then(listener => { handle = listener; });
    return () => { handle?.remove(); };
  }, [isNative]);

  useEffect(() => {
    if (!isNative) return;
    const refreshNativeStatus = () => {
      SafeearNative.checkAutomaticSOSStatus().then(result => setAutomaticSOS(result.armed)).catch(() => {});
      SafeearNative.checkBluetoothConnection().then(result => setBluetoothConnected(result.connected)).catch(() => setBluetoothConnected(null));
    };
    const onResume = () => { if (document.visibilityState === "visible") refreshNativeStatus(); };
    refreshNativeStatus();
    document.addEventListener("visibilitychange", onResume);
    return () => document.removeEventListener("visibilitychange", onResume);
  }, [isNative]);

  const refreshBluetooth = async () => {
    try {
      const permission = await SafeearNative.requestBluetoothPermission();
      if (!permission.granted) { toast.error("Autorise Bluetooth dans Android pour détecter les écouteurs."); return; }
      const result = await SafeearNative.checkBluetoothConnection();
      setBluetoothConnected(result.connected);
      toast[result.connected ? "success" : "info"](result.connected ? "Casque Bluetooth connecté." : "Aucun casque Bluetooth connecté détecté.");
    } catch {
      toast.error("Impossible de vérifier la connexion Bluetooth.");
    }
  };

  const requestAutomaticPermissions = async () => {
    const location = await SafeearNative.requestLocationPermission();
    if (!location.granted) {
      toast.error("Autorise la localisation pour SAFEear dans les paramètres Android.");
      if (window.confirm("Ouvrir les paramètres Android de SAFEear ?")) await SafeearNative.openAppSettings();
      return false;
    }
    const permissions = await SafeearNative.requestAutomaticPermissions();
    if (!permissions.sms || !permissions.bluetooth || !permissions.notifications) {
      toast.error(!permissions.sms ? "Android n’a pas accordé SMS. Si l’autorisation est bloquée, SAFEear ne peut pas la contourner." : "Autorise Bluetooth et les notifications dans Android.");
      if (window.confirm("Ouvrir les autorisations de SAFEear dans les paramètres Android ?")) await SafeearNative.openAppSettings();
      return false;
    }
    const background = await SafeearNative.requestBackgroundLocationPermission();
    if (!background.granted) {
      toast.error("Autorise la localisation « Tout le temps » dans les paramètres Android.");
      if (window.confirm("Ouvrir les paramètres Android de SAFEear ?")) await SafeearNative.openAppSettings();
      return false;
    }
    return true;
  };

  const activateAutomaticSOS = async () => {
    if (!isNative) return;
    if (!contacts.length) { toast.error("Ajoute au moins un contact de confiance."); setPage("Contacts"); return; }
    if (!message.trim()) { toast.error("Saisis ton message SOS avant de continuer."); return; }
    if (!window.confirm("Activer le SOS automatique ? Au seuil choisi, SAFEear enverra un SMS à tes contacts sans autre confirmation. Des frais SMS peuvent s’appliquer. Une notification permanente indiquera que le service fonctionne.")) return;
    try {
      if (listening) { await SafeearNative.stopListening(); setListening(false); }
      if (!await requestAutomaticPermissions()) return;
      await SafeearNative.startAutomaticSOS({
        recipients: contacts.map(contact => normalizePhone(contact.phone)),
        message: message.trim(),
        delay,
        rules: buttonRules,
      });
      setAutomaticSOS(true);
      const device = await SafeearNative.checkBluetoothConnection();
      setBluetoothConnected(device.connected);
      toast.success("SOS automatique activé. La notification SAFEear reste visible tant que le service Android tourne.");
    } catch {
      toast.error("Android n’a pas pu activer le SOS automatique. Vérifie les autorisations et réessaie.");
    }
  };

  const deactivateAutomaticSOS = async () => {
    try {
      await SafeearNative.stopAutomaticSOS();
      setAutomaticSOS(false);
      toast.success("SOS automatique désactivé.");
    } catch { toast.error("Impossible d’arrêter le service Android."); }
  };

  const startListening = async () => {
    if (!isNative || automaticSOS) return;
    try {
      await SafeearNative.startListening({ delay });
      setLastDetected(null);
      setLastDetectedButton(null);
      setListening(true);
      toast.success("Test actif : aucun SOS ne sera envoyé.");
    } catch {
      toast.error("Android n’a pas pu démarrer le test des touches média.");
    }
  };

  const stopListening = async () => {
    try { await SafeearNative.stopListening(); } catch { toast.error("Impossible d’arrêter le déclencheur Android."); }
    setListening(false);
  };

  const addContact = async () => {
    if (!contactName.trim() || !isValidPhone(contactPhone)) { toast.error("Saisis un nom et un numéro valide."); return; }
    if (automaticSOS) {
      try { await SafeearNative.stopAutomaticSOS(); setAutomaticSOS(false); }
      catch { toast.error("Désactive d’abord le service SOS Android."); return; }
    }
    setContacts(items => [...items, { id: crypto.randomUUID(), name: contactName.trim(), phone: contactPhone.trim() }]);
    setContactName("");
    setContactPhone("");
    setContactModal(false);
    toast.success("Contact enregistré sur cet appareil.");
  };

  const deleteContact = async (contact: Contact) => {
    if (!confirm("Supprimer ce contact ?")) return;
    if (automaticSOS) {
      try { await SafeearNative.stopAutomaticSOS(); setAutomaticSOS(false); }
      catch { toast.error("Désactive d’abord le service SOS Android."); return; }
    }
    setContacts(items => items.filter(item => item.id !== contact.id));
  };

  const resetLocalData = async () => {
    if (!confirm("Effacer les contacts, le prénom et le message SAFEear enregistrés sur cet appareil ?")) return;
    if (automaticSOS) {
      try { await SafeearNative.stopAutomaticSOS(); setAutomaticSOS(false); }
      catch { toast.error("Impossible d’arrêter le service Android."); return; }
    }
    setContacts([]);
    setName("");
    setMessage(initialMessage);
    setButtonRules({ playPause: 3, next: 0, previous: 0, fastForward: 0, rewind: 0, leftSource: "off", leftClicks: 3 });
    setDelay(1600);
    toast.success("Données locales effacées.");
  };

  const mapUrl = position ? `https://www.openstreetmap.org/export/embed.html?bbox=${position.lon - 0.012},${position.lat - 0.008},${position.lon + 0.012},${position.lat + 0.008}&layer=mapnik&marker=${position.lat},${position.lon}` : "";

  return <div className="safe-app">
    <header className="safe-header">
      <button className="safe-brand" onClick={() => setPage("Carte")}><span className="safe-mark"><Shield size={25} strokeWidth={1.8}/><span className="safe-mark-venus">♀</span></span><span>safeear<small>ta sécurité, avec toi</small></span></button>
      <div className="safe-header-actions"><button aria-label="Profil" onClick={() => setPage("Profil")}><UserRound size={21}/></button><button aria-label="Réglages" onClick={() => setPage("Réglages")}><Settings size={20}/></button></div>
    </header>

    {page === "Carte" && <main className="safe-map-screen">
      <div className="safe-map-area">{position ? <iframe title="Carte et position actuelle" src={mapUrl} loading="lazy"/> : <div className="safe-map-empty"><MapPin size={31}/><b>Ta carte t’attend</b><span>{locationError || "Active la localisation pour afficher ta position."}</span><button className="safe-rose-button" onClick={() => void enableLocation()} disabled={locationLoading}>{locationLoading ? "Demande d’autorisation…" : "Autoriser la localisation"}</button></div>}</div>
      {position && <><div className="safe-map-chip"><i/> Position actuelle <small>{position.lat.toFixed(4)}, {position.lon.toFixed(4)}</small></div><button className="safe-center" aria-label="Recentrer la carte" onClick={() => void enableLocation()}><Crosshair size={19}/></button></>}
      <button className="safe-fab" onClick={() => position && contacts.length ? triggerSOS() : setPage("SOS")}><Siren size={19}/> SOS</button><small className="safe-attribution">Carte © OpenStreetMap · internet requis</small>
    </main>}

    {page !== "Carte" && <main className="safe-page">
      <button className="safe-back" onClick={() => setPage("Carte")}><ChevronLeft size={18}/> Carte</button>
      {page === "SOS" && <><p className="safe-kicker">À PORTÉE DE MAIN</p><h1>Un SOS simple.</h1><p className="safe-description">Prépare un message avec ta position actuelle. L’application SMS s’ouvre pour que tu vérifies puis confirmes l’envoi.</p><button className="safe-rose-button safe-main-sos" onClick={triggerSOS}><Siren size={17}/> Préparer le SOS pour mes contacts</button><section className="safe-card"><label>TON MESSAGE</label><textarea value={message} onChange={event => setMessage(event.target.value)} disabled={automaticSOS} placeholder="Écris ton message"/><div className="safe-location-line"><MapPin size={18}/><span>Position pour ce SOS<small>{position ? `${position.lat.toFixed(4)}, ${position.lon.toFixed(4)}` : locationError || "Active la localisation pour ajouter les coordonnées"}</small></span><i className={position ? "is-live" : ""}/></div>{contacts.length ? contacts.map(contact => <div key={contact.id} className="safe-recipient"><span className="safe-initial">{contact.name[0]?.toUpperCase()}</span><span>{contact.name}<small>{contact.phone}</small></span><button disabled={!position || sosPending.current} onClick={() => sms(contact)}>Ouvrir SMS</button></div>) : <div className="safe-empty-inline">Ajoute d’abord un contact de confiance.</div>}</section></>}

      {page === "Contacts" && <><p className="safe-kicker">TON CERCLE DE CONFIANCE</p><h1>Contacts</h1><p className="safe-description">Les numéros restent enregistrés sur cet appareil.</p><button className="safe-rose-button safe-add" onClick={() => setContactModal(true)}><Plus size={18}/> Ajouter un contact</button>{contacts.length ? contacts.map(contact => <div key={contact.id} className="safe-contact"><span className="safe-initial">{contact.name[0]?.toUpperCase()}</span><span>{contact.name}<small>{contact.phone}</small></span><button aria-label={`Supprimer ${contact.name}`} onClick={() => deleteContact(contact)}><Trash2 size={17}/></button></div>) : <div className="safe-empty-inline">Aucun contact pour le moment.</div>}</>}

      {page === "Écouteurs" && <><p className="safe-kicker">DÉTECTION BLUETOOTH ANDROID</p><h1>Écouteurs</h1>{isNative ? <><p className="safe-description">SAFEear détecte la connexion du casque et les commandes média réellement émises par ses boutons.</p><section className="safe-card"><div className="safe-bt-status"><Bluetooth size={19}/><span>{bluetoothConnected === null ? "Connexion non vérifiée" : bluetoothConnected ? "Casque Bluetooth connecté" : "Aucun casque connecté"}</span><button onClick={() => void refreshBluetooth()}>Vérifier</button></div><label>SEUIL SOS PAR COMMANDE REÇUE</label>{([
        { key: "playPause", title: "Lecture / Pause", hint: "Touche centrale ou play/pause" },
        { key: "next", title: "Piste suivante", hint: "Touche média suivant" },
        { key: "previous", title: "Piste précédente", hint: "Touche média précédent" },
        { key: "fastForward", title: "Avance rapide", hint: "Touche média avance rapide" },
        { key: "rewind", title: "Retour rapide", hint: "Touche média retour rapide" },
      ] as const).map(rule => <div className="safe-button-rule" key={rule.key}><span>{rule.title}<small>{rule.hint}</small></span><div className="safe-rule-stepper"><button aria-label={"Diminuer " + rule.title} disabled={automaticSOS} onClick={() => setButtonRules(value => ({ ...value, [rule.key]: Math.max(0, value[rule.key] - 1) }))}>−</button><strong>{buttonRules[rule.key] || "—"}</strong><button aria-label={"Augmenter " + rule.title} disabled={automaticSOS} onClick={() => setButtonRules(value => ({ ...value, [rule.key]: Math.min(8, value[rule.key] + 1) }))}>+</button></div></div>)}<div className="safe-left-rule"><strong>Réglage supplémentaire · écouteur gauche</strong><small>Teste d’abord le bouton gauche, puis associe le code média qu’Android a reçu.</small><select aria-label="Commande média associée à l’écouteur gauche" value={buttonRules.leftSource} disabled={automaticSOS} onChange={event => setButtonRules(value => ({ ...value, leftSource: event.target.value as MediaButtonRules["leftSource"] }))}><option value="off">Désactivé</option><option value="playPause">Lecture / Pause</option><option value="next">Piste suivante</option><option value="previous">Piste précédente</option><option value="fastForward">Avance rapide</option><option value="rewind">Retour rapide</option></select><div className="safe-delay-options safe-left-clicks"><button className={buttonRules.leftClicks === 3 ? "selected" : ""} disabled={automaticSOS} onClick={() => setButtonRules(value => ({ ...value, leftClicks: 3 }))}>3 clics</button><button className={buttonRules.leftClicks === 4 ? "selected" : ""} disabled={automaticSOS} onClick={() => setButtonRules(value => ({ ...value, leftClicks: 4 }))}>4 clics</button></div>{lastDetectedButton && <button className="safe-secondary-button" disabled={automaticSOS} onClick={() => setButtonRules(value => ({ ...value, leftSource: lastDetectedButton }))}>Associer « {mediaButtonLabels[lastDetectedButton]} » au bouton gauche</button>}</div><p className="safe-note">« — » désactive la règle générale. Le réglage gauche associe une commande média au clic gauche; si gauche et droite envoient le même code, Android ne peut pas les différencier et les deux côtés déclencheront la même règle. Son seuil 3/4 remplace alors le seuil général de cette commande.</p><label>DÉLAI ENTRE LES CLICS</label><div className="safe-delay-options">{[1000, 1600, 2500].map(value => <button key={value} className={delay === value ? "selected" : ""} disabled={automaticSOS} onClick={() => setDelay(value)}>{value === 1000 ? "1 s" : (value / 1000).toFixed(1) + " s"}</button>)}</div>{automaticSOS ? <><p className="safe-detected">SOS automatique armé · service avec notification permanente</p><button className="safe-secondary-button" onClick={() => void deactivateAutomaticSOS()}>Désactiver le SOS automatique</button></> : <button className="safe-rose-button safe-listen-button" onClick={() => void activateAutomaticSOS()}>Activer et autoriser l’envoi automatique</button>}<button className="safe-secondary-button" disabled={automaticSOS} onClick={() => listening ? void stopListening() : void startListening()}>{listening ? "Arrêter le test des touches" : "Tester les touches sans envoyer de SOS"}</button>{lastDetected !== null && <><p className="safe-detected">Android a reçu {lastDetected} commande{lastDetected === 1 ? "" : "s"} pendant le test.</p>{lastDetectedButton && <p className="safe-note">Code reçu : {mediaButtonLabels[lastDetectedButton]}.</p>}</>}<p className="safe-note">Le service peut continuer lorsque SAFEear est en arrière-plan et après retrait de l’écran des applis récentes tant qu’Android le laisse actif. Une notification permanente permet de l’arrêter. Android interdit son redémarrage après « Forcer l’arrêt »; les restrictions de batterie ou du fabricant peuvent aussi l’interrompre.</p></section></> : <><p className="safe-description">La détection de connexion et des touches est disponible uniquement dans l’APK Android.</p><section className="safe-card safe-info"><Bluetooth size={23}/><b>Fonctionnalité Android native</b><span>L’aperçu web ne simule ni casque connecté ni commandes média.</span></section></>}</>}

      {page === "Profil" && <><p className="safe-kicker">TON ESPACE</p><h1>Profil</h1><p className="safe-description">Personnalise ton application.</p><section className="safe-card"><label>TON PRÉNOM</label><input value={name} onChange={event => setName(event.target.value)} placeholder="Ton prénom"/></section></>}

      {page === "Réglages" && <><p className="safe-kicker">CONFIDENTIALITÉ</p><h1>Réglages</h1><p className="safe-description">Les autorisations sont demandées uniquement au moment où tu utilises la fonction.</p><section className="safe-card safe-settings"><div><MapPin size={18}/><span>Localisation<small>{position ? "Autorisée · position affichée sur l’appareil" : locationError || "À autoriser pour la carte et le SOS"}</small></span><button onClick={() => void enableLocation()}>{locationLoading ? "…" : "Autoriser"}</button></div><div><Bluetooth size={18}/><span>Écouteurs<small>{bluetoothConnected === null ? "Connexion non vérifiée" : bluetoothConnected ? "Casque connecté" : "Aucun casque connecté"}</small></span></div><div><ShieldCheck size={18}/><span>SMS<small>{automaticSOS ? "Envoi automatique activé avec permission Android" : "Envoi manuel · activation automatique dans Écouteurs"}</small></span></div><div><Users size={18}/><span>Audio<small>Aucun enregistrement ni permission microphone</small></span></div></section>{isNative && <section className="safe-card safe-permission-guide"><p className="safe-kicker">GUIDE RAPIDE ANDROID</p><h2>Autoriser les fonctions</h2><ol><li>Appuie sur « Demander les autorisations » et accepte SMS, Appareils à proximité/Bluetooth, notifications et localisation lorsqu’Android les demande.</li><li>Pour l’arrière-plan, dans la fiche SAFEear, choisis Localisation → « Tout le temps », garde les notifications et, si proposé, choisis Batterie → « Sans restriction ».</li><li>Dans Écouteurs, teste le bouton gauche, associe le code reçu puis choisis 3 ou 4 clics avant d’activer le SOS.</li><li>Si SMS est absent, grisé ou refusé par Android, l’application ne peut pas forcer l’autorisation. Le composeur SMS manuel reste utilisable; ne désactive pas les protections Android.</li></ol><button className="safe-secondary-button" onClick={() => void requestAutomaticPermissions().then(granted => { if (granted) toast.success("Autorisations demandées et accordées."); }).catch(() => toast.error("Android n’a pas pu ouvrir la demande d’autorisation."))}>Demander les autorisations</button><button className="safe-secondary-button" onClick={() => void SafeearNative.openAppSettings().catch(() => toast.error("Impossible d’ouvrir les paramètres Android."))}>Ouvrir les paramètres Android de SAFEear</button></section>}<button className="safe-reset" onClick={resetLocalData}>Effacer mes données locales</button><p className="safe-description">Le SOS en arrière-plan exige une notification persistante et l’autorisation de localisation « Tout le temps ». Android peut arrêter l’application après un forçage d’arrêt; le service ne peut pas contourner cette règle.</p></>}
    </main>}

    <nav className="safe-bottom-nav">{nav.map(({ page: target, label, icon: Icon }) => <button key={target} className={page === target ? "active" : ""} onClick={() => setPage(target)}><Icon size={20}/><span>{label}</span></button>)}</nav>
    {contactModal && <div className="safe-overlay" onClick={() => setContactModal(false)}><div className="safe-modal" onClick={event => event.stopPropagation()}><div className="safe-modal-head"><div><h2>Ajouter un contact</h2><p>Enregistré uniquement sur cet appareil.</p></div><button aria-label="Fermer" onClick={() => setContactModal(false)}><X size={20}/></button></div><input value={contactName} onChange={event => setContactName(event.target.value)} placeholder="Nom"/><input value={contactPhone} onChange={event => setContactPhone(event.target.value)} placeholder="Numéro de téléphone" type="tel"/><div className="safe-modal-actions"><button onClick={() => setContactModal(false)}>Annuler</button><button className="safe-rose-button" onClick={addContact}>Enregistrer</button></div></div></div>}
  </div>;
}
