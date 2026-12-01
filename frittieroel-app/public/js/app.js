// Einstieg der App: verbindet Zustand (Server-Abgleich), Messgerät (Bluetooth) und Oberfläche.

import { erstelleApi } from './api.js';
import { Zustand, neueId } from './zustand.js';
import {
  Messablauf, baueMessung, baueOelwechsel, quelleFuer, meldungGespeichert, werteText,
  gleicheZuordnung, pruefungNoetig, zuordnungVerfehlt,
} from './messablauf.js';
import { Messgeraet } from './ble/messgeraet.js';
import { SimulatorBluetooth } from './ble/simulator.js';
import { formatDatumLang, tagKey } from './shared/zeit.js';
import { el, setzeInhalt } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { erstelleToast } from './ui/toast.js';
import { tonVorbereiten, signalGespeichert, signalAlarm } from './ui/signal.js';
import { erstelleHeute } from './ui/heute.js';
import { erstelleVerlauf } from './ui/verlauf.js';
import { erstelleExport } from './ui/export.js';
import { erstelleEinstellungen } from './ui/einstellungen.js';
import { erstelleSimulatorPanel } from './ui/simulator-panel.js';
import { fritteusenName } from './ui/verlauf-logik.js';
import {
  dialogOelwechsel, dialogAlarm, dialogZuordnen, dialogAbbruch, dialogHanderfassung,
  dialogKanaele, dialogDiagnose, dialogAnmelden, dialogEintrag,
} from './ui/dialoge.js';

// ---------------------------------------------------------------- Speicher auf diesem Gerät

const lokal = (() => {
  try {
    const s = window.localStorage;
    s.getItem('fk_test');
    return s;
  } catch {
    return null; // z.B. privater Modus mit gesperrtem Speicher
  }
})();
const fluechtig = new Map();
const speicher = {
  getItem: (k) => { try { return lokal ? lokal.getItem(k) : (fluechtig.get(k) ?? null); } catch { return fluechtig.get(k) ?? null; } },
  setItem: (k, v) => { if (lokal) lokal.setItem(k, v); else fluechtig.set(k, String(v)); },
  removeItem: (k) => { try { if (lokal) lokal.removeItem(k); else fluechtig.delete(k); } catch { /* egal */ } },
};
const merke = (k, v) => { try { speicher.setItem(k, v); } catch { fluechtig.set(k, String(v)); } };

// ---------------------------------------------------------------- Demo-Modus (Simulator)

const adresse = new URL(window.location.href);
if (adresse.searchParams.get('simulator') === '1') merke('fk_simulator', '1');
if (adresse.searchParams.get('simulator') === '0') speicher.removeItem('fk_simulator');
const simulatorAktiv = speicher.getItem('fk_simulator') === '1';

// ---------------------------------------------------------------- Bausteine

const api = erstelleApi();
const zustand = new Zustand({ api, speicher });
zustand.ladeCache();

const sim = simulatorAktiv ? new SimulatorBluetooth() : null;
const bluetooth = sim ?? navigator.bluetooth;
// Der Simulator sendet auf frei gewählten Kanälen. Seine Zuordnung bleibt deshalb auf diesem Gerät
// und wird weder gespeichert noch mit der Zuordnung des echten Messgeräts vermischt.
const startZuordnung = simulatorAktiv ? null : (zustand.state.einstellungen.kanalzuordnung ?? null);
const geraet = new Messgeraet({ bluetooth, zuordnung: startZuordnung });
if (simulatorAktiv) {
  window.__sim = sim;
  window.__geraet = geraet;
}
const ablauf = new Messablauf();

const app = {
  api,
  zustand,
  geraet,
  sim,
  ablauf,
  simulatorAktiv,
  bt: {
    unterstuetzt: Messgeraet.unterstuetzt(bluetooth),
    status: 'getrennt',
    geraeteName: null,
    fehler: null,
    antwortFehlt: false,
    kanaeleUnklar: false,
    live: null,
  },
  pruefung: null, // { tpm, temp } solange «Erste Messung prüfen» offen ist
  get state() { return zustand.state; },
  jetzt: () => new Date(),
  zeitzone: () => zustand.state.einstellungen.zeitzone,
  visum: {
    lies: () => String(speicher.getItem('fk_visum') || '').slice(0, 12),
    schreibe: (wert) => {
      // eslint-disable-next-line no-control-regex
      const v = String(wert || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12);
      if (v) merke('fk_visum', v); else speicher.removeItem('fk_visum');
    },
  },
  alleGeraete: {
    lies: () => speicher.getItem('fk_alle_geraete') === '1',
    schreibe: (an) => { if (an) merke('fk_alle_geraete', '1'); else speicher.removeItem('fk_alle_geraete'); },
  },
};

// ---------------------------------------------------------------- Oberfläche

const $ = (id) => document.getElementById(id);
const toast = erstelleToast($('toast'));
app.toast = (text, art, dauer) => toast.zeige(text, art, dauer);

const ansichten = {
  heute: erstelleHeute(app, $('ansicht-heute')),
  verlauf: erstelleVerlauf(app, $('ansicht-verlauf')),
  export: erstelleExport(app, $('ansicht-export')),
  einstellungen: erstelleEinstellungen(app, $('ansicht-einstellungen')),
};
const simPanel = erstelleSimulatorPanel(app);
let aktiverTab = 'heute';
let ersterKontakt = false; // true, sobald der erste Verbindungsversuch zum Server abgeschlossen ist

function zeichneKopf() {
  const zone = app.zeitzone();
  $('kopf-datum').textContent = formatDatumLang(app.jetzt(), zone);
  const status = zustand.syncStatus;
  const n = zustand.ausstehend;
  const sync = $('sync-status');
  // Vor dem ersten Kontakt zum Server ist noch nicht bekannt, ob die Verbindung steht.
  const text = status === 'ausstehend'
    ? `${n} ausstehend`
    : status === 'online' ? 'Online' : (ersterKontakt ? 'Offline' : 'Verbinde …');
  // Nur bei einer Änderung anfassen, sonst lesen Bildschirmleser denselben Status immer wieder vor.
  if (sync.dataset.status === status && sync.dataset.text === text) return;
  sync.dataset.status = status;
  sync.dataset.text = text;
  sync.title = status === 'ausstehend'
    ? `${n === 1 ? '1 Eintrag wird' : `${n} Einträge werden`} übertragen, sobald die Verbindung steht${zustand.online ? '' : ' (zurzeit offline)'}.`
    : status === 'online' ? 'Mit dem Server verbunden – alle Handys sehen dieselben Daten.'
      : 'Keine Verbindung zum Server. Messungen werden auf diesem Gerät gesichert und später übertragen.';
  setzeInhalt(sync,
    status === 'ausstehend' ? icon('uhr') : status === 'offline' && ersterKontakt ? icon('offline') : el('span', { class: 'sync-punkt', 'aria-hidden': 'true' }),
    el('span', null, text));
}

let zeichnenGeplant = false;
function zeichneJetzt() {
  zeichnenGeplant = false;
  zeichneKopf();
  ansichten[aktiverTab].zeichne();
  simPanel.zeichne();
}
/** Mehrere Änderungen im selben Durchlauf führen zu genau einem Neuzeichnen. */
function zeichne() {
  if (zeichnenGeplant) return;
  zeichnenGeplant = true;
  queueMicrotask(zeichneJetzt);
}
app.zeichne = zeichne;

app.zeigeTab = (name, optionen = {}) => {
  if (!ansichten[name]) return;
  aktiverTab = name;
  for (const tab of document.querySelectorAll('.tabs [role="tab"]')) {
    const aktiv = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(aktiv));
    tab.tabIndex = aktiv ? 0 : -1;
  }
  for (const n of Object.keys(ansichten)) $(`ansicht-${n}`).hidden = n !== name;
  if (name === 'verlauf' && 'fritteuseId' in optionen) ansichten.verlauf.setzeFilter(optionen.fritteuseId);
  window.scrollTo(0, 0);
  zeichneJetzt();
};

for (const tab of document.querySelectorAll('.tabs [role="tab"]')) {
  tab.addEventListener('click', () => app.zeigeTab(tab.dataset.tab, tab.dataset.tab === 'verlauf' ? { fritteuseId: null } : {}));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
    const i = tabs.indexOf(tab);
    const ziel = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    ziel.focus();
    ziel.click();
  });
}

// ---------------------------------------------------------------- Kanalzuordnung

const schluessel = (z) => (z && z.tpm && z.temp ? `${z.tpm}\n${z.temp}` : '');
const SIM_BESTAETIGT = 'fk_sim_zuordnung_ok';

const zuordnung = {
  imGeraet: startZuordnung ? { tpm: startZuordnung.tpm, temp: startZuordnung.temp } : null,
  serverGesehen: schluessel(startZuordnung),
  simLokal: null,     // Zuordnung des Simulators (nur auf diesem Gerät)
  ausstehend: null,   // { wert } – noch nicht auf dem Server gespeichert (offline)
  letzterVersuch: 0,

  /** Zuordnung, mit der gerade gemessen wird. */
  aktuelle() {
    if (simulatorAktiv) return this.simLokal;
    return this.ausstehend ? this.ausstehend.wert : (zustand.state.einstellungen.kanalzuordnung ?? null);
  },

  setzeImGeraet(z) {
    geraet.setZuordnung(z);
    this.imGeraet = z ? { tpm: z.tpm, temp: z.temp } : null;
    if (z) app.bt.kanaeleUnklar = false;
  },

  /** Das Messgerät hat die Kanäle selbst erkannt. */
  beiErkannt(z) {
    this.imGeraet = { tpm: z.tpm, temp: z.temp };
    app.bt.kanaeleUnklar = false;
    if (simulatorAktiv) {
      this.simLokal = { ...z, bestaetigt: speicher.getItem(SIM_BESTAETIGT) === schluessel(z) };
      zeichne();
      return;
    }
    if (gleicheZuordnung(z, zustand.state.einstellungen.kanalzuordnung)) return;
    this.speichere({ tpm: z.tpm, temp: z.temp, bestaetigt: false, ...(z.art ? { art: z.art } : {}) })
      .catch((e) => app.toast(`Die erkannte Kanalzuordnung konnte nicht gespeichert werden: ${e?.message ?? 'Fehler'}`, 'fehler'));
  },

  async speichere(wert) {
    this.ausstehend = { wert };
    this.letzterVersuch = Date.now();
    try {
      await zustand.speichereEinstellungen({ kanalzuordnung: wert });
      if (this.ausstehend?.wert === wert) this.ausstehend = null;
      return true;
    } catch (e) {
      if (!e?.netzwerk && (e?.status ?? 0) >= 400 && (e?.status ?? 0) < 500 && e.status !== 401 && e.status !== 429) {
        if (this.ausstehend?.wert === wert) this.ausstehend = null; // der Server lehnt genau diese Zuordnung ab
        throw e;
      }
      return false; // offline: später erneut versuchen
    } finally {
      zeichne();
    }
  },

  /**
   * Von Hand gewählt, bestätigt oder zurückgesetzt (null).
   * @returns {Promise<boolean>} false: ohne Verbindung gilt die Zuordnung vorerst nur auf diesem Gerät
   *   (der Hinweis dazu wurde schon angezeigt)
   */
  async setze(z) {
    this.setzeImGeraet(z);
    if (simulatorAktiv) {
      this.simLokal = z;
      if (z?.bestaetigt) merke(SIM_BESTAETIGT, schluessel(z)); else speicher.removeItem(SIM_BESTAETIGT);
      if (!z || z.bestaetigt) app.pruefung = null;
      zeichne();
      return true;
    }
    if (!z || z.bestaetigt) app.pruefung = null;
    const gespeichert = await this.speichere(z);
    if (!gespeichert) {
      app.toast('Keine Verbindung zum Server: Die Zuordnung gilt vorerst auf diesem Gerät und wird später gespeichert.', 'warnung');
    }
    return gespeichert;
  },

  /** «Ja, stimmt»: die erkannte Zuordnung bestätigen. */
  async bestaetige() {
    const z = this.aktuelle();
    if (!z) return true;
    return this.setze({ ...z, bestaetigt: true });
  },

  /** Nach jeder Änderung des Zustands: Zuordnung vom Server ins Messgerät übernehmen. */
  beiState() {
    if (simulatorAktiv) return;
    if (!zustand.geladen) return;
    const server = zustand.state.einstellungen.kanalzuordnung ?? null;
    const key = schluessel(server);
    if (key !== this.serverGesehen) {
      // Ein anderes Handy (oder dieses) hat die Zuordnung auf dem Server geändert.
      this.serverGesehen = key;
      if (this.ausstehend && !gleicheZuordnung(this.ausstehend.wert, server)) this.ausstehend = null;
      if (!gleicheZuordnung(server, this.imGeraet)) this.setzeImGeraet(server);
    }
    if (this.ausstehend && zustand.online && Date.now() - this.letzterVersuch > 10000) {
      this.speichere(this.ausstehend.wert).catch(() => {});
    }
    const aktuell = this.aktuelle();
    if (app.pruefung && (!aktuell || aktuell.bestaetigt)) app.pruefung = null;
  },
};
app.zuordnung = zuordnung;

/**
 * Sicherheitsnetz: Nennt die gespeicherte Zuordnung Kanäle, die dieses Messgerät gar nicht sendet,
 * kämen still keine Messungen an. Dann erkennt das Messgerät die Kanäle neu (zunächst nur auf diesem
 * Gerät; eine neu erkannte Zuordnung wird wie beim ersten Mal gespeichert und zur Prüfung vorgelegt).
 */
function pruefeZuordnungPasst() {
  if (app.bt.status !== 'verbunden' || !zuordnung.imGeraet) return;
  if (!zuordnungVerfehlt(geraet.letzteWerte(), zuordnung.imGeraet, Date.now())) return;
  geraet.protokoll.schreibe('info',
    `Die gespeicherte Kanalzuordnung (TPM = ${zuordnung.imGeraet.tpm}, Temperatur = ${zuordnung.imGeraet.temp}) passt nicht zu den gemeldeten Kanälen – erkenne neu.`);
  zuordnung.setzeImGeraet(null);
  if (simulatorAktiv) zuordnung.simLokal = null;
  app.toast('Die gespeicherte Kanalzuordnung passt nicht zu diesem Messgerät und wird neu erkannt. Falls kein Wert gespeichert wurde: bitte noch einmal messen.', 'warnung', 12000);
  zeichne();
}
let zuordnungsWaechter = null;
function ueberwacheZuordnung(an) {
  if (an && !zuordnungsWaechter) zuordnungsWaechter = setInterval(pruefeZuordnungPasst, 1000);
  if (!an && zuordnungsWaechter) { clearInterval(zuordnungsWaechter); zuordnungsWaechter = null; }
}

app.pruefungAntwort = async (stimmt) => {
  if (stimmt) {
    try {
      const gespeichert = await zuordnung.bestaetige();
      app.pruefung = null;
      if (gespeichert) app.toast('Danke – die Zuordnung ist bestätigt.', 'ok');
    } catch (e) {
      app.toast(e?.message || 'Die Bestätigung konnte nicht gespeichert werden.', 'fehler');
    }
    zeichne();
  } else {
    app.oeffneKanaele();
    app.toast('Die letzte Messung enthält falsche Werte. Bitte im Verlauf löschen und nach dem Zuordnen neu messen.', 'warnung', 12000);
  }
};

// ---------------------------------------------------------------- Dialoge

let kanalDialog = null;
let kanalDialogGeschlossenUm = 0;
app.oeffneKanaele = () => {
  if (kanalDialog) return;
  kanalDialog = dialogKanaele(app);
  kanalDialog.geschlossen.then(() => { kanalDialog = null; kanalDialogGeschlossenUm = Date.now(); zeichne(); });
};
app.oeffneDiagnose = () => dialogDiagnose(app);
app.oeffneHanderfassung = () => {
  if (!zustand.geladen) { app.toast('Es sind noch keine Daten geladen.', 'warnung'); return; }
  dialogHanderfassung(app);
};
app.oeffneOelwechsel = (fritteuseId) => dialogOelwechsel(app, fritteuseId);
app.oeffneEintrag = (art, id) => dialogEintrag(app, art, id);
app.aktuelleFritteuseId = () => (zustand.geladen ? ablauf.aktuelle(app.state) : null);

app.waehleFritteuse = (fritteuseId) => {
  ablauf.waehle(app.state, fritteuseId);
  zeichne();
};

// ---------------------------------------------------------------- Speichern

let alarmDialog = null;
function zeigeAlarm(fritteuse, messung) {
  if (alarmDialog) alarmDialog.schliessen('ersetzt');
  const d = dialogAlarm(app, fritteuse, messung);
  alarmDialog = d;
  d.geschlossen.then(() => { if (alarmDialog === d) alarmDialog = null; });
}

/**
 * Speichert eine Messung (sofort sichtbar, Übertragung im Hintergrund) und gibt Rückmeldung.
 * @param {string} fritteuseId
 * @param {{tpm:number, temp:number|null, zeit:Date, erkennung?:string}} wert
 * @param {'bluetooth'|'simulator'|'manuell'} quelle
 */
app.speichereMessung = (fritteuseId, wert, quelle) => {
  const vorher = app.state;
  const fritteuse = vorher.fritteusen.find((f) => f.id === fritteuseId) ?? { id: fritteuseId, name: fritteusenName(vorher, fritteuseId) };
  const warAnDerReihe = ablauf.aktuelle(vorher) === fritteuseId;
  const daten = baueMessung({
    id: neueId(), fritteuseId, wert, quelle, geraeteName: geraet.geraeteName, visum: app.visum.lies(),
  });
  const messung = zustand.erfasseMessung(daten);
  const zone = app.zeitzone();
  const istHeute = tagKey(messung.zeit, zone) === tagKey(app.jetzt(), zone);
  if (istHeute && (quelle !== 'manuell' || warAnDerReihe)) ablauf.nachMessung(app.state, fritteuseId);

  // Alarm nur, wenn diese Messung die Warnung der Fritteuse auslöst (nicht bei einem Nachtrag
  // vor dem letzten Ölwechsel).
  const status = ablauf.statusListe(app.state).find((s) => s.fritteuse.id === fritteuseId);
  const alarm = messung.ueberschritten && (!status || status.warnung?.id === messung.id);
  const text = meldungGespeichert(fritteuse.name, messung);
  if (alarm) {
    signalAlarm();
    app.toast(text, 'warnung'); // bestätigt das Speichern; der Dialog darüber verlangt den Ölwechsel
    zeigeAlarm(fritteuse, messung);
  } else {
    signalGespeichert();
    app.toast(text, 'ok');
  }
  if (pruefungNoetig(zuordnung.aktuelle(), quelle)) app.pruefung = { tpm: messung.tpm, temp: messung.temp };
  zeichne();
  // «Springt zur nächsten offenen Fritteuse»: die Karte, die jetzt an der Reihe ist, ins Bild holen
  // (erst nach dem Neuzeichnen, deshalb hinter dem eingeplanten zeichneJetzt).
  if (istHeute) queueMicrotask(() => { if (aktiverTab === 'heute') ansichten.heute.zeigeAnDerReihe(); });
  return messung;
};

app.speichereOelwechsel = ({ fritteuseId, zeit, bemerkung, visum }) => {
  const daten = baueOelwechsel({ id: neueId(), fritteuseId, zeit, visum, bemerkung });
  const oelwechsel = zustand.erfasseOelwechsel(daten);
  app.toast(`Ölwechsel für ${fritteusenName(app.state, fritteuseId)} erfasst`, 'ok');
  zeichne();
  return oelwechsel;
};

// Messwerte, die keiner Fritteuse zugeordnet werden konnten (alle erledigt, keine gewählt).
const warteschlange = [];
let warteschlangeLaeuft = false;
async function bearbeiteWarteschlange() {
  if (warteschlangeLaeuft) return;
  warteschlangeLaeuft = true;
  try {
    while (warteschlange.length) {
      if (!zustand.geladen || !ablauf.statusListe(app.state).length) return; // warten, bis Daten da sind
      const { wert, quelle } = warteschlange[0];
      const entscheid = ablauf.entscheide(app.state);
      let fritteuseId = entscheid.aktion === 'speichern' ? entscheid.fritteuseId : null;
      if (fritteuseId == null) {
        signalGespeichert();
        fritteuseId = await dialogZuordnen(app, wert);
      }
      warteschlange.shift();
      if (fritteuseId != null) app.speichereMessung(fritteuseId, wert, quelle);
      else app.toast(`Messwert verworfen: ${werteText(wert.tpm, wert.temp)}`, 'info');
    }
  } finally {
    warteschlangeLaeuft = false;
  }
}

// ---------------------------------------------------------------- Messgerät

let wachSperre = null;
async function haltWach() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wachSperre && !wachSperre.released) return;
    wachSperre = await navigator.wakeLock.request('screen');
  } catch { /* nicht jedes Gerät erlaubt das – dann eben ohne */ }
}
function gibWachFrei() {
  const sperre = wachSperre;
  wachSperre = null;
  try { sperre?.release?.().catch(() => {}); } catch { /* egal */ }
}

let verbindenSeit = 0; // Schutz vor Doppeltippen, solange die Geräteauswahl des Browsers offen ist
app.verbinden = async () => {
  tonVorbereiten();
  if (Date.now() - verbindenSeit < 30000) return;
  verbindenSeit = Date.now();
  app.bt.fehler = null;
  app.bt.antwortFehlt = false;
  zeichne();
  try {
    await geraet.verbinden({ alleGeraete: app.alleGeraete.lies() });
  } catch (e) {
    if (e?.code === 'abgebrochen') app.toast(e.message || 'Kein Messgerät ausgewählt.', 'info');
    else app.bt.fehler = e?.message || 'Die Verbindung zum Messgerät ist fehlgeschlagen.';
  } finally {
    verbindenSeit = 0;
  }
  zeichne();
};

app.trennen = async () => {
  try { await geraet.trennen(); } catch { /* egal */ }
  zeichne();
};

geraet.addEventListener('status', (e) => {
  const { status, geraeteName, hinweis } = e.detail;
  const vorher = app.bt.status;
  app.bt.status = status;
  app.bt.geraeteName = geraeteName ?? null;
  if (status !== 'verbunden') app.bt.live = null;
  if (status === 'verbunden') {
    app.bt.fehler = null;
    haltWach();
    if (vorher === 'neuverbinden') app.toast('Messgerät wieder verbunden', 'ok');
  }
  if (status === 'getrennt') {
    gibWachFrei();
    app.bt.antwortFehlt = false;
    app.bt.kanaeleUnklar = false;
  }
  ueberwacheZuordnung(status === 'verbunden');
  if (hinweis) {
    app.bt.fehler = hinweis;
    app.toast(hinweis, 'warnung');
  }
  zeichne();
});

geraet.addEventListener('live', (e) => {
  app.bt.live = { tpm: e.detail.tpm, temp: e.detail.temp };
  // Live-Werte ändern sich mehrmals pro Sekunde: nur die Zahlen ersetzen, nicht alles neu zeichnen.
  if (aktiverTab === 'heute' && !ansichten.heute.aktualisiereLive()) zeichne();
});

geraet.addEventListener('messung', (e) => {
  app.bt.live = null;
  const { tpm, temp, erkennung, zeit } = e.detail;
  warteschlange.push({ wert: { tpm, temp, erkennung, zeit: zeit instanceof Date ? zeit : new Date() }, quelle: quelleFuer(geraet.istSimulator) });
  bearbeiteWarteschlange();
  zeichne();
});

geraet.addEventListener('bereit', (e) => {
  app.bt.live = null;
  if (e.detail?.abgebrochen) {
    app.toast('Messung nicht abgeschlossen – Fühler im Öl lassen, bis am Gerät «Auto-Hold» erscheint.', 'info');
  }
  zeichne();
});

let abbruchOffen = false;
geraet.addEventListener('abbruch', async (e) => {
  if (abbruchOffen) return;
  abbruchOffen = true;
  app.bt.live = null;
  zeichne();
  const wert = { tpm: e.detail.tpm, temp: e.detail.temp, zeit: new Date(), erkennung: 'abbruch' };
  try {
    const fritteuseId = zustand.geladen ? await dialogAbbruch(app, wert) : null;
    if (fritteuseId) app.speichereMessung(fritteuseId, wert, quelleFuer(geraet.istSimulator));
    geraet.abbruchErledigt(!!fritteuseId);
  } finally {
    abbruchOffen = false;
  }
});

geraet.addEventListener('zuordnung', (e) => {
  if (e.detail?.zuordnung) zuordnung.beiErkannt(e.detail.zuordnung);
});

geraet.addEventListener('unklar', () => {
  app.bt.kanaeleUnklar = true;
  // Nicht alle paar Sekunden erneut aufdrängen, wenn der Dialog gerade erst geschlossen wurde.
  if (!kanalDialog && Date.now() - kanalDialogGeschlossenUm > 60000) app.oeffneKanaele();
  zeichne();
});

geraet.addEventListener('antwortfehlt', () => {
  app.bt.antwortFehlt = true;
  app.toast('Das Messgerät antwortet nicht. Ist die testo Smart App geschlossen?', 'warnung');
  zeichne();
});

// ---------------------------------------------------------------- Demo-Modus, Abmelden

app.setzeSimulator = async (an) => {
  if (an) merke('fk_simulator', '1'); else speicher.removeItem('fk_simulator');
  try { await geraet.trennen(); } catch { /* egal */ }
  zustand.cacheJetztSchreiben();
  // Neu laden, damit das Messgerät sauber mit bzw. ohne Simulator aufgebaut wird.
  window.location.replace(an && !lokal ? `${window.location.pathname}?simulator=1` : window.location.pathname);
};

app.abmelden = async () => {
  try {
    await api.abmelden();
    zustand.loescheCache(); // nach dem Abmelden bleiben keine Messdaten auf dem Gerät sichtbar
    window.location.reload();
  } catch (e) {
    app.toast(e?.message || 'Abmelden hat nicht geklappt.', 'fehler');
  }
};

// ---------------------------------------------------------------- Zustand -> Oberfläche

zustand.addEventListener('aenderung', () => {
  zuordnung.beiState();
  if (warteschlange.length) bearbeiteWarteschlange();
  zeichne();
});

zustand.addEventListener('verworfen', (e) => {
  const { art, daten, text } = e.detail;
  const was = art === 'messung'
    ? `Messung (${fritteusenName(app.state, daten.fritteuseId)}, ${werteText(daten.tpm, daten.temp)})`
    : `Ölwechsel (${fritteusenName(app.state, daten.fritteuseId)})`;
  app.toast(`${was} wurde vom Server abgelehnt: ${text}`, 'fehler', 15000);
});

let gestartet = false;
let anmeldung = null;
/** Zeigt den Anmelde-Dialog (höchstens einmal gleichzeitig). */
function zeigeAnmelden() {
  if (!anmeldung) {
    anmeldung = dialogAnmelden(app).then(() => {
      anmeldung = null;
      if (gestartet) {
        zustand.ladeState();
        zustand.verbindeEreignisse();
      }
    });
  }
  return anmeldung;
}
api.aufNichtAngemeldet = () => { zeigeAnmelden(); };

window.addEventListener('online', () => zustand.pruefeVerbindung());
window.addEventListener('offline', () => zustand.meldeOffline());
window.addEventListener('storage', (e) => { if (e.key === 'fk_outbox') zustand.outboxNeuLesen(); });
window.addEventListener('pagehide', () => zustand.cacheJetztSchreiben());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (app.bt.status === 'verbunden' || app.bt.status === 'neuverbinden') haltWach();
  // Während die App im Hintergrund war, kann der Ereignis-Kanal unbemerkt abgerissen sein:
  // den Stand deshalb immer neu holen, nicht nur Ausstehendes senden.
  if (gestartet) zustand.auffrischen();
  zeichne();
});

// Tageswechsel: «Heute» beginnt um Mitternacht neu, auch wenn die App offen bleibt.
let letzterTag = tagKey(app.jetzt(), app.zeitzone());
setInterval(() => {
  const tag = tagKey(app.jetzt(), app.zeitzone());
  if (tag !== letzterTag) {
    letzterTag = tag;
    zeichne();
  }
}, 20000);

// ---------------------------------------------------------------- Start

async function starte() {
  zeichneJetzt(); // sofort mit den zuletzt bekannten Daten
  try {
    const sitzung = await api.session();
    if (sitzung.zugangscodeNoetig && !sitzung.angemeldet) await zeigeAnmelden();
  } catch { /* offline: mit dem Zwischenspeicher weiterarbeiten */ }
  gestartet = true;
  await zustand.starte();
  ersterKontakt = true;
  zeichne();
}

if ('serviceWorker' in navigator &&
    (window.location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* die App läuft auch ohne */ });
  });
}

starte();
