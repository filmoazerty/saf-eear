import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { Bluetooth, Check, ChevronLeft, Crosshair, Headphones, MapPin, Minus, Plus, Settings, Shield, ShieldCheck, Siren, Trash2, UserRound, Users, X } from "lucide-react";
import { toast } from "sonner";
import { isValidPhone, normalizePhone, parseClickDelay, parseClickTarget, parseContacts } from "../../app/safety";
import { SafeearNative, type LocationFix } from "../native/SafeearNative";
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
  const [clickTarget, setClickTarget] = useState(() => parseClickTarget(String(load("clickTarget", 3))));
  const [delay, setDelay] = useState(() => parseClickDelay(String(load("delay", 1600))));
  const [listening, setListening] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [lastDetected, setLastDetected] = useState<number | null>(null);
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
  useEffect(() => { save("clickTarget", JSON.stringify(clickTarget)); }, [clickTarget]);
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
      setTestMode(false);
    }
    if (!position) { toast.error("La position n’est pas disponible. Active la localisation avant le SOS."); return; }
    const body = `${message} https://maps.google.com/?q=${position.lat},${position.lon}`;
    void prepareSms(contacts.map(contact => normalizePhone(contact.phone)), body);
  };

  useEffect(() => {
    if (!isNative) return;
    let handle: PluginListenerHandle | null = null;
    SafeearNative.addListener("headsetClicks", ({ count }) => {
      setLastDetected(count);
      if (!testMode && count === clickTarget && !sosPending.current) triggerSOS();
    }).then(listener => { handle = listener; });
    return () => { handle?.remove(); };
  }, [isNative, testMode, clickTarget, contacts, message, position]);

  const startListening = async (testing: boolean) => {
    if (!isNative) { toast.error("Le déclencheur des écouteurs est disponible dans l’APK Android, pas dans l’aperçu web."); return; }
    if (!testing && !contacts.length) { toast.error("Ajoute un contact avant d’activer le déclencheur SOS."); setPage("Contacts"); return; }
    try {
      await SafeearNative.startListening({ delay });
      setLastDetected(null);
      setTestMode(testing);
      setListening(true);
      toast.success(testing ? "Test actif : aucun SOS ne sera préparé." : "Déclencheur SOS activé.");
    } catch {
      toast.error("Android n’a pas pu démarrer l’écoute des touches média.");
    }
  };

  const stopListening = async () => {
    try { await SafeearNative.stopListening(); } catch { toast.error("Impossible d’arrêter le déclencheur Android."); }
    setListening(false);
    setTestMode(false);
  };

  const addContact = () => {
    if (!contactName.trim() || !isValidPhone(contactPhone)) { toast.error("Saisis un nom et un numéro valide."); return; }
    setContacts(items => [...items, { id: crypto.randomUUID(), name: contactName.trim(), phone: contactPhone.trim() }]);
    setContactName("");
    setContactPhone("");
    setContactModal(false);
    toast.success("Contact enregistré sur cet appareil.");
  };

  const deleteContact = (contact: Contact) => {
    if (confirm(`Supprimer ${contact.name} ?`)) setContacts(items => items.filter(item => item.id !== contact.id));
  };

  const resetLocalData = () => {
    if (!confirm("Effacer les contacts, le prénom et le message SAFEear enregistrés sur cet appareil ?")) return;
    setContacts([]);
    setName("");
    setMessage(initialMessage);
    setClickTarget(3);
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
      {page === "SOS" && <><p className="safe-kicker">À PORTÉE DE MAIN</p><h1>Un SOS simple.</h1><p className="safe-description">Prépare un message avec ta position actuelle. L’application SMS s’ouvre pour que tu vérifies puis confirmes l’envoi.</p><button className="safe-rose-button safe-main-sos" onClick={triggerSOS}><Siren size={17}/> Préparer le SOS pour mes contacts</button><section className="safe-card"><label>TON MESSAGE</label><textarea value={message} onChange={event => setMessage(event.target.value)} placeholder="Écris ton message"/><div className="safe-location-line"><MapPin size={18}/><span>Position pour ce SOS<small>{position ? `${position.lat.toFixed(4)}, ${position.lon.toFixed(4)}` : locationError || "Active la localisation pour ajouter les coordonnées"}</small></span><i className={position ? "is-live" : ""}/></div>{contacts.length ? contacts.map(contact => <div key={contact.id} className="safe-recipient"><span className="safe-initial">{contact.name[0]?.toUpperCase()}</span><span>{contact.name}<small>{contact.phone}</small></span><button disabled={!position || sosPending.current} onClick={() => sms(contact)}>Ouvrir SMS</button></div>) : <div className="safe-empty-inline">Ajoute d’abord un contact de confiance.</div>}</section></>}

      {page === "Contacts" && <><p className="safe-kicker">TON CERCLE DE CONFIANCE</p><h1>Contacts</h1><p className="safe-description">Les numéros restent enregistrés sur cet appareil.</p><button className="safe-rose-button safe-add" onClick={() => setContactModal(true)}><Plus size={18}/> Ajouter un contact</button>{contacts.length ? contacts.map(contact => <div key={contact.id} className="safe-contact"><span className="safe-initial">{contact.name[0]?.toUpperCase()}</span><span>{contact.name}<small>{contact.phone}</small></span><button aria-label={`Supprimer ${contact.name}`} onClick={() => deleteContact(contact)}><Trash2 size={17}/></button></div>) : <div className="safe-empty-inline">Aucun contact pour le moment.</div>}</>}

      {page === "Écouteurs" && <><p className="safe-kicker">DÉCLENCHEUR ANDROID</p><h1>Écouteurs</h1>{isNative ? <><p className="safe-description">Teste les touches média réellement reçues par Android. La disponibilité dépend du casque et du lecteur actif.</p><section className="safe-card"><label>NOMBRE DE CLICS POUR LE SOS</label><div className="safe-stepper"><button aria-label="Diminuer les clics" disabled={listening} onClick={() => setClickTarget(value => Math.max(1, value - 1))}><Minus size={18}/></button><strong>{clickTarget}<small>clics</small></strong><button aria-label="Augmenter les clics" disabled={listening} onClick={() => setClickTarget(value => Math.min(8, value + 1))}><Plus size={18}/></button></div><label>DÉLAI ENTRE LES CLICS</label><div className="safe-delay-options">{[1000, 1600, 2500].map(value => <button key={value} className={delay === value ? "selected" : ""} disabled={listening} onClick={() => setDelay(value)}>{value === 1000 ? "1 s" : `${(value / 1000).toFixed(1)} s`}</button>)}</div>{lastDetected !== null && <p className="safe-detected">Android a reçu {lastDetected} clic{lastDetected === 1 ? "" : "s"}.</p>}<button className="safe-secondary-button" onClick={() => listening && testMode ? void stopListening() : void startListening(true)}>{listening && testMode ? "Arrêter le test" : "Tester sans préparer de SOS"}</button><button className={`safe-rose-button safe-listen-button ${listening && !testMode ? "listening" : ""}`} onClick={() => listening && !testMode ? void stopListening() : void startListening(false)} disabled={listening && testMode}>{listening && !testMode ? "Désactiver le déclencheur" : "Activer le déclencheur SOS"}</button><p className="safe-note">Après le nombre de clics choisi, SAFEear demande confirmation puis ouvre le composeur SMS. La session média peut intercepter les commandes de lecture et ne garantit pas la réception lorsque l’application est fermée.</p></section></> : <><p className="safe-description">Le navigateur ne peut pas recevoir les touches des écouteurs. Ouvre l’APK Android installé pour utiliser le déclencheur natif.</p><section className="safe-card safe-info"><Bluetooth size={23}/><b>Fonctionnalité Android native</b><span>Les touches média ne sont jamais simulées dans l’aperçu web.</span></section></>}</>}

      {page === "Profil" && <><p className="safe-kicker">TON ESPACE</p><h1>Profil</h1><p className="safe-description">Personnalise ton application.</p><section className="safe-card"><label>TON PRÉNOM</label><input value={name} onChange={event => setName(event.target.value)} placeholder="Ton prénom"/></section></>}

      {page === "Réglages" && <><p className="safe-kicker">CONFIDENTIALITÉ</p><h1>Réglages</h1><p className="safe-description">Les autorisations sont demandées uniquement au moment où tu utilises la fonction.</p><section className="safe-card safe-settings"><div><MapPin size={18}/><span>Localisation<small>{position ? "Autorisée · position affichée sur l’appareil" : locationError || "À autoriser pour la carte et le SOS"}</small></span><button onClick={() => void enableLocation()}>{locationLoading ? "…" : "Autoriser"}</button></div><div><Bluetooth size={18}/><span>Écouteurs<small>{isNative ? "Touches média Android, sans balayage Bluetooth" : "Disponible dans l’APK Android"}</small></span></div><div><ShieldCheck size={18}/><span>SMS<small>Ouverture du composeur, confirmation manuelle avant envoi</small></span></div><div><Users size={18}/><span>Audio<small>Aucun enregistrement ni permission microphone</small></span></div></section><button className="safe-reset" onClick={resetLocalData}>Effacer mes données locales</button><p className="safe-description">La localisation fonctionne au premier plan. SAFEear ne demande pas l’autorisation permanente en arrière-plan.</p></>}
    </main>}

    <nav className="safe-bottom-nav">{nav.map(({ page: target, label, icon: Icon }) => <button key={target} className={page === target ? "active" : ""} onClick={() => setPage(target)}><Icon size={20}/><span>{label}</span></button>)}</nav>
    {contactModal && <div className="safe-overlay" onClick={() => setContactModal(false)}><div className="safe-modal" onClick={event => event.stopPropagation()}><div className="safe-modal-head"><div><h2>Ajouter un contact</h2><p>Enregistré uniquement sur cet appareil.</p></div><button aria-label="Fermer" onClick={() => setContactModal(false)}><X size={20}/></button></div><input value={contactName} onChange={event => setContactName(event.target.value)} placeholder="Nom"/><input value={contactPhone} onChange={event => setContactPhone(event.target.value)} placeholder="Numéro de téléphone" type="tel"/><div className="safe-modal-actions"><button onClick={() => setContactModal(false)}>Annuler</button><button className="safe-rose-button" onClick={addContact}>Enregistrer</button></div></div></div>}
  </div>;
}
