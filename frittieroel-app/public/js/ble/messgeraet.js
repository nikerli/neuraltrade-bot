// Verbindung zum testo 270 BT über Web Bluetooth.
//
// Diese Klasse verbindet die Bausteine:
//   Web Bluetooth (GATT)  ->  FrameSammler/dekodiere  ->  KanalZuordnung  ->  MessErkennung
// und meldet der Oberfläche nur noch fertige Ereignisse ('live', 'messung', ...).
//
// Sie läuft in jedem Browser mit Web Bluetooth (Chrome/Edge auf Android und PC, Bluefy auf iPhone)
// und – für Tests und den Demo-Modus – mit dem eingebauten Simulator (simulator.js).

import {
  SERVICE_UUID, SCHREIB_UUID, MELDE_UUID, HERSTELLER_ID_TESTO,
  startBefehle, FrameSammler, dekodiere, hex,
} from './testo-protokoll.js';
import { KanalZuordnung } from './kanal-zuordnung.js';
import { MessErkennung } from './mess-erkennung.js';
import { DiagnoseProtokoll } from './diagnose.js';

// Dienste, auf die die App zugreifen darf (Web Bluetooth verlangt die Liste im Voraus).
// Neben dem seriellen Profil (FFF0) stehen hier Dienste, die nur für die Diagnose gelesen werden.
const UUID_GERAETEINFO = 0x180a;
const UUID_BATTERIE = 0x180f;
const UUID_TESTO_SCHLUESSEL = '000035e0-8eb0-4405-a6aa-800f66d02188'; // offizielle Integrator-Schnittstelle (Freischaltung)
const UUID_TESTO_WERTE_104 = '00005a90-3354-11e8-b467-0ed5f89f718b';  // offizielle Werte-Schnittstelle (testo 104-IR BT)
const UUID_TESTO_WERTE_GRIFF = '00004590-81b7-4047-8773-00dba7a16acd'; // offizielle Werte-Schnittstelle (Saveris-Griff)
const UUID_NORDIC_UART = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';

function diagnoseDienste() {
  const liste = [UUID_GERAETEINFO, UUID_BATTERIE, UUID_TESTO_SCHLUESSEL, UUID_TESTO_WERTE_104,
    UUID_TESTO_WERTE_GRIFF, UUID_NORDIC_UART, 0x2000, 0x2001];
  for (let u = 0xffe0; u <= 0xffff; u++) liste.push(u); // herstellerspezifische 16-Bit-Dienste
  return liste;
}

// Dienste, deren Merkmale in der GATT-Übersicht gelesen werden (reine Info, keine Geräteeinstellungen).
const NUR_LESEN_DIENSTE = ['180a', '180f', UUID_TESTO_SCHLUESSEL];

const START_PAUSE_MS = 400;        // Abstand zwischen den Startbefehlen
const ANTWORT_WARTEN_MS = 6000;    // so lange auf eine Reaktion des Geräts warten
const VERBINDEN_ZEITLIMIT_MS = 20000;
const NEUVERBINDEN_PAUSE_MS = 2500;
const NEUVERBINDEN_VERSUCHE = 48;  // ca. 2 Minuten
const TICK_MS = 500;
const UNKLAR_ABSTAND_MS = 10000;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function fehler(code, text, ursache) {
  const e = new Error(text);
  e.code = code;
  e.eigener = true; // unterscheidet unsere Fehler von DOMException (die ein numerisches .code hat)
  if (ursache) e.cause = ursache;
  return e;
}

function mitZeitlimit(versprechen, ms, was) {
  let timer;
  const limit = new Promise((_, ablehnen) => {
    timer = setTimeout(() => ablehnen(fehler('fehler', `${was}: keine Antwort nach ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([versprechen, limit]).finally(() => clearTimeout(timer));
}

function uuidKurz(uuid) {
  const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i.exec(String(uuid));
  return m ? m[1].toLowerCase() : String(uuid);
}

export class Messgeraet extends EventTarget {
  #geraet = null;        // BluetoothDevice
  #schreib = null;       // Merkmal FFF1
  #melde = null;         // Merkmal FFF2
  #status = 'getrennt';
  #gewolltGetrennt = true;
  #sammler = new FrameSammler();
  #kanaele;
  #erkennung = new MessErkennung();
  #tick = null;
  #startZeit = 0;
  #empfangenSeitStart = 0;
  #antwortenSeitStart = 0;   // Quittungen des Geräts seit den Startbefehlen
  #werteSeitStart = 0;       // Messwert-/Text-Meldungen seit den Startbefehlen
  #crcGut = 0;
  #crcFalsch = 0;
  #verbindungNr = 0;         // zählt jedes verbinden()/trennen()
  #antwortWaechter = null;
  #letztesUnklar = -Infinity;
  #sitzungNr = 0;        // erhöht sich bei jedem Verbindungsaufbau; alte Abläufe erkennen sich als veraltet
  #beiDaten;
  #beiGetrennt;

  /**
   * @param {object} opt
   * @param {object} [opt.bluetooth]  navigator.bluetooth oder ein SimulatorBluetooth
   * @param {object|null} [opt.zuordnung] gespeicherte Kanalzuordnung {tpm, temp, bestaetigt}
   * @param {() => number} [opt.jetzt] Uhr (für Tests)
   */
  constructor({ bluetooth = globalThis.navigator?.bluetooth, zuordnung = null, jetzt = () => Date.now() } = {}) {
    super();
    this.bluetooth = bluetooth;
    this.jetzt = jetzt;
    this.protokoll = new DiagnoseProtokoll();
    this.#kanaele = new KanalZuordnung({ zuordnung });
    this.#beiDaten = (ereignis) => this.#verarbeiteDaten(ereignis);
    this.#beiGetrennt = () => this.#verbindungVerloren();
  }

  static unterstuetzt(bluetooth = globalThis.navigator?.bluetooth) {
    return !!bluetooth && typeof bluetooth.requestDevice === 'function';
  }

  get status() { return this.#status; }
  get geraeteName() { return this.#geraet?.name || (this.#geraet ? 'testo-Messgerät' : null); }
  get istSimulator() { return this.bluetooth?.istSimulator === true; }
  get zuordnung() { return this.#kanaele.zuordnung; }

  setZuordnung(zuordnung) {
    this.#kanaele.setZuordnung(zuordnung);
    this.protokoll.schreibe('info', zuordnung
      ? `Kanalzuordnung gesetzt: TPM = ${zuordnung.tpm}, Temperatur = ${zuordnung.temp}`
      : 'Kanalzuordnung zurückgesetzt');
  }

  letzteWerte() { return this.#kanaele.letzteWerte(); }

  abbruchErledigt(uebernommen) { this.#erkennung.abbruchErledigt(!!uebernommen, this.jetzt()); }

  #sende(typ, detail = {}) { this.dispatchEvent(new CustomEvent(typ, { detail })); }

  #setzeStatus(status, hinweis = null) {
    this.#status = status;
    this.#sende('status', { status, geraeteName: this.geraeteName, hinweis });
  }

  // ---------------------------------------------------------------- verbinden

  /** Muss aus einem Klick heraus aufgerufen werden (Vorgabe des Browsers). */
  async verbinden({ alleGeraete = false } = {}) {
    if (!Messgeraet.unterstuetzt(this.bluetooth)) {
      throw fehler('nicht-unterstuetzt', 'Dieser Browser unterstützt kein Bluetooth.');
    }
    if (this.#status === 'verbinde') return;
    if (this.#geraet) await this.trennen();

    let geraet;
    try {
      geraet = await this.#waehleGeraet(alleGeraete);
    } catch (e) {
      if (e?.name === 'NotFoundError' || /cancel/i.test(e?.message || '')) {
        throw fehler('abgebrochen', 'Kein Messgerät ausgewählt.', e);
      }
      if (e?.name === 'SecurityError' || e?.name === 'NotAllowedError') {
        throw fehler('fehler', 'Bluetooth ist für diese Seite nicht erlaubt. Bitte die Seite über https öffnen und Bluetooth zulassen.', e);
      }
      this.protokoll.schreibe('fehler', `Geräteauswahl fehlgeschlagen: ${e?.name}: ${e?.message}`);
      throw fehler('fehler', 'Die Geräteauswahl konnte nicht geöffnet werden. Ist Bluetooth eingeschaltet?', e);
    }

    this.#geraet = geraet;
    this.#gewolltGetrennt = false;
    this.#verbindungNr++;
    this.#kanaele.neuesGeraet();
    this.#crcGut = 0;
    this.#crcFalsch = 0;
    geraet.addEventListener('gattserverdisconnected', this.#beiGetrennt);
    this.protokoll.schreibe('info', `Gerät gewählt: «${geraet.name ?? '(ohne Namen)'}» id=${geraet.id ?? '?'}`);
    this.#setzeStatus('verbinde');
    try {
      if (await this.#baueSitzungAuf()) this.#setzeStatus('verbunden');
    } catch (e) {
      const abgebrochen = this.#gewolltGetrennt; // der Benutzer hat selbst «Abbrechen» getippt
      this.protokoll.schreibe('fehler', `Verbindungsaufbau fehlgeschlagen: ${e?.name}: ${e?.message}`);
      await this.trennen();
      if (abgebrochen) throw fehler('abgebrochen', 'Verbinden abgebrochen.', e);
      if (e?.eigener) throw e;
      throw fehler('fehler', 'Die Verbindung zum Messgerät ist fehlgeschlagen. Gerät einschalten, testo Smart App schliessen und erneut versuchen.', e);
    }
  }

  async #waehleGeraet(alleGeraete) {
    const optionalServices = [SERVICE_UUID, ...diagnoseDienste()];
    if (alleGeraete) {
      return this.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices });
    }
    const filter = [
      { namePrefix: 'T270' }, { namePrefix: 'testo' }, { namePrefix: 'Testo' }, { namePrefix: 'TESTO' },
      { services: [SERVICE_UUID] },
    ];
    try {
      return await this.bluetooth.requestDevice({
        filters: [...filter, { manufacturerData: [{ companyIdentifier: HERSTELLER_ID_TESTO }] }],
        optionalServices,
      });
    } catch (e) {
      // Ältere Browser kennen den Hersteller-Filter nicht -> ohne ihn noch einmal versuchen.
      // (Der zweite Aufruf gilt in manchen Browsern nicht mehr als Klick und scheitert dann sauber.)
      if (e?.name !== 'TypeError') throw e;
      this.protokoll.schreibe('info', 'Hersteller-Filter nicht unterstützt, suche ohne ihn.');
      return this.bluetooth.requestDevice({ filters: filter, optionalServices });
    }
  }

  async #baueSitzungAuf() {
    const nr = ++this.#sitzungNr;
    const veraltet = () => nr !== this.#sitzungNr || this.#gewolltGetrennt;
    this.#stoppeTimer();
    this.#sammler.zuruecksetzen();
    this.#schreib = null;
    if (this.#melde) this.#melde.removeEventListener('characteristicvaluechanged', this.#beiDaten);
    this.#melde = null;

    const gatt = this.#geraet.gatt;
    this.protokoll.schreibe('info', 'Verbinde mit GATT-Server …');
    const server = await mitZeitlimit(gatt.connect(), VERBINDEN_ZEITLIMIT_MS, 'Verbindungsaufbau');
    if (veraltet()) return false;

    let dienst;
    try {
      dienst = await server.getPrimaryService(SERVICE_UUID);
    } catch (e) {
      this.protokoll.schreibe('fehler', `Dienst FFF0 nicht gefunden: ${e?.name}: ${e?.message}`);
      throw fehler('dienst-fehlt',
        'Das gewählte Gerät bietet die erwartete Messwert-Schnittstelle (Dienst FFF0) nicht an. Bitte in den Einstellungen unter «Diagnose» eine GATT-Übersicht erstellen.', e);
    }
    const schreib = await dienst.getCharacteristic(SCHREIB_UUID);
    const melde = await dienst.getCharacteristic(MELDE_UUID);
    if (veraltet()) return false;

    melde.addEventListener('characteristicvaluechanged', this.#beiDaten);
    // Beim ersten Mal löst dieser Schritt auf dem Handy die Kopplungsanfrage aus; bis sie bestätigt
    // ist, kann er fehlschlagen -> einige Male wiederholen.
    let letzter;
    for (let versuch = 1; versuch <= 4; versuch++) {
      try {
        await melde.startNotifications();
        letzter = null;
        break;
      } catch (e) {
        letzter = e;
        this.protokoll.schreibe('info', `Benachrichtigungen einschalten, Versuch ${versuch}: ${e?.name}: ${e?.message}`);
        await warte(1500);
        if (veraltet()) return false;
        if (!gatt.connected) await mitZeitlimit(gatt.connect(), VERBINDEN_ZEITLIMIT_MS, 'Verbindungsaufbau');
      }
    }
    if (letzter) throw letzter;

    this.#schreib = schreib;
    this.#melde = melde;
    this.protokoll.schreibe('info', 'Benachrichtigungen aktiv (FFF2). Sende Startbefehle …');
    this.#erkennung.neuVerbunden(this.jetzt());
    await this.#sendeStart('fortlaufend');
    if (veraltet()) return false;
    if (!gatt.connected) {
      throw fehler('fehler', 'Die Verbindung zum Messgerät ist beim Aufbau wieder abgebrochen. Bitte erneut verbinden.');
    }

    this.#tick = setInterval(() => {
      const t = this.jetzt();
      this.#verarbeiteZuordnung(this.#kanaele.pruefe(t), t);
      this.#verarbeiteEreignisse(this.#erkennung.tick(t));
    }, TICK_MS);
    this.#ueberwacheAntwort(nr, 'fortlaufend');
    return true;
  }

  async #sendeStart(variante) {
    this.#startZeit = this.jetzt();
    this.#empfangenSeitStart = 0;
    this.#antwortenSeitStart = 0;
    this.#werteSeitStart = 0;
    for (const befehl of startBefehle(variante)) {
      await this.#schreibe(befehl);
      await warte(START_PAUSE_MS);
    }
  }

  async #schreibe(bytes) {
    const c = this.#schreib;
    if (!c) throw fehler('fehler', 'Nicht verbunden.');
    this.protokoll.schreibe('senden', hex(bytes));
    const e = c.properties || {};
    if (typeof c.writeValueWithResponse === 'function' && e.write !== false) {
      await c.writeValueWithResponse(bytes);
    } else if (typeof c.writeValueWithoutResponse === 'function' && e.writeWithoutResponse) {
      await c.writeValueWithoutResponse(bytes);
    } else {
      await c.writeValue(bytes); // ältere Schreibweise (z.B. Bluefy)
    }
  }

  /** Reagiert das Gerät nicht auf die Startbefehle, die zweite beobachtete Variante versuchen. */
  #ueberwacheAntwort(nr, variante) {
    clearTimeout(this.#antwortWaechter);
    this.#antwortWaechter = setTimeout(async () => {
      if (nr !== this.#sitzungNr || this.#status === 'getrennt') return;
      // Angenommen sind die Startbefehle, wenn Messwert-Meldungen kommen oder alle drei quittiert wurden.
      if (this.#werteSeitStart > 0 || this.#antwortenSeitStart >= 3) return;
      if (variante === 'fortlaufend') {
        this.protokoll.schreibe('info', 'Keine Reaktion auf die Startbefehle – versuche Variante mit Sequenznummer 0.');
        try {
          await this.#sendeStart('null');
          this.#ueberwacheAntwort(nr, 'null');
        } catch (e) {
          this.protokoll.schreibe('fehler', `Startbefehle (Variante 0) fehlgeschlagen: ${e?.name}: ${e?.message}`);
        }
        return;
      }
      if (this.#empfangenSeitStart > 0) {
        this.protokoll.schreibe('info', 'Das Gerät hat nicht alle Startbefehle quittiert – warte auf Messwerte.');
        return;
      }
      this.protokoll.schreibe('fehler', 'Das Gerät reagiert nicht auf die Startbefehle.');
      this.#sende('antwortfehlt', {});
    }, ANTWORT_WARTEN_MS);
  }

  // ---------------------------------------------------------------- Daten

  #verarbeiteDaten(ereignis) {
    const sicht = ereignis.target.value;
    if (!sicht) return;
    const bytes = new Uint8Array(sicht.buffer.slice(sicht.byteOffset, sicht.byteOffset + sicht.byteLength));
    const t = this.jetzt();
    this.#empfangenSeitStart += bytes.length;
    this.protokoll.schreibe('empfang', hex(bytes));
    for (const frame of this.#sammler.fuettere(bytes, t)) {
      const n = dekodiere(frame);
      this.#protokolliere(n);
      if (n.art === 'antwort') this.#antwortenSeitStart++;
      else if (n.art === 'werte' || n.art === 'text') this.#werteSeitStart++;
      if (n.art !== 'werte') continue;
      if (!n.crcOk) {
        // Beschädigter Rahmen: nie als Messwert verwenden.
        this.#crcFalsch++;
        if (this.#crcFalsch === 3 && this.#crcGut === 0) {
          this.protokoll.schreibe('fehler', 'Alle Messwert-Rahmen haben eine falsche Prüfsumme – Werte werden nicht übernommen.');
          this.#sende('antwortfehlt', { grund: 'pruefsumme' });
        }
        continue;
      }
      this.#crcGut++;
      this.#verarbeiteZuordnung(this.#kanaele.verarbeite(n, t), t);
    }
  }

  #verarbeiteZuordnung(r, t) {
    if (r.neuErkannt) {
      const grund = r.neuErkannt.ersetzt ? 'Gespeicherte Kanalzuordnung passt nicht zu diesem Gerät – neu erkannt' : 'Kanalzuordnung automatisch erkannt';
      this.protokoll.schreibe('info', `${grund} (${r.neuErkannt.art}): TPM = ${r.neuErkannt.tpm}, Temperatur = ${r.neuErkannt.temp}`);
      this.#sende('zuordnung', { zuordnung: r.neuErkannt });
    }
    if (r.unklar && t - this.#letztesUnklar >= UNKLAR_ABSTAND_MS) {
      this.#letztesUnklar = t;
      this.protokoll.schreibe('info', 'Kanalzuordnung nicht eindeutig – Rückfrage nötig.');
      this.#sende('unklar', { kandidaten: r.unklar });
    }
    if (r.ungueltig) this.#verarbeiteEreignisse(this.#erkennung.ungueltig(t));
    if (r.messwert) this.#verarbeiteEreignisse(this.#erkennung.wert(r.messwert));
  }

  #protokolliere(n) {
    const crc = n.crcOk ? '' : ' (CRC falsch!)';
    if (n.art === 'werte') {
      const werte = n.werte.map((w) => `${w.schluessel}=${Number.isFinite(w.wert) ? +w.wert.toFixed(3) : w.wert}` +
        (w.status != null ? `[0x${w.status.toString(16).padStart(4, '0')}]` : '')).join(' ');
      this.protokoll.schreibe('wert', `${werte}${crc}`);
    } else if (n.art === 'text') {
      this.protokoll.schreibe('wert', `${n.name} = «${n.text}»${crc}`);
    } else if (n.art === 'antwort') {
      this.protokoll.schreibe('info', `Antwort cmd=0x${n.cmd.toString(16)} seq=${n.seq}${n.name ? ` ${n.name}` : ''}${n.text ? ` = «${n.text}»` : ''}${crc}`);
    } else {
      this.protokoll.schreibe('info', `Unbekannter Rahmen cmd=0x${n.cmd.toString(16)} seq=${n.seq}${n.name ? ` name=${n.name}` : ''}${crc}`);
    }
  }

  #verarbeiteEreignisse(ereignisse) {
    for (const e of ereignisse) {
      if (e.typ === 'live') {
        this.#sende('live', { tpm: e.tpm, temp: e.temp });
      } else if (e.typ === 'messung') {
        this.protokoll.schreibe('info', `MESSUNG erkannt (${e.erkennung}): ${e.tpm} % TPM, ${e.temp} °C`);
        this.#sende('messung', { tpm: e.tpm, temp: e.temp, erkennung: e.erkennung, zeit: new Date(e.t), wiederholung: !!e.wiederholung });
      } else if (e.typ === 'bereit') {
        this.#sende('bereit', { abgebrochen: !!e.abgebrochen });
      } else if (e.typ === 'abbruch') {
        this.protokoll.schreibe('info', `Werte abgerissen ohne Endwert: ${e.tpm} % TPM, ${e.temp} °C – Rückfrage.`);
        this.#sende('abbruch', { tpm: e.tpm, temp: e.temp });
      }
    }
  }

  // ---------------------------------------------------------------- trennen / neu verbinden

  #stoppeTimer() {
    clearInterval(this.#tick);
    this.#tick = null;
    clearTimeout(this.#antwortWaechter);
    this.#antwortWaechter = null;
  }

  async trennen() {
    this.#gewolltGetrennt = true;
    this.#verbindungNr++;
    this.#sitzungNr++;
    this.#stoppeTimer();
    const geraet = this.#geraet;
    if (this.#melde) this.#melde.removeEventListener('characteristicvaluechanged', this.#beiDaten);
    this.#melde = null;
    this.#schreib = null;
    this.#geraet = null;
    if (geraet) {
      geraet.removeEventListener('gattserverdisconnected', this.#beiGetrennt);
      try { geraet.gatt?.disconnect(); } catch { /* egal */ } // bricht auch ein noch laufendes Verbinden ab
      this.protokoll.schreibe('info', 'Verbindung getrennt.');
    }
    this.#setzeStatus('getrennt');
  }

  async #verbindungVerloren() {
    // Während des ersten Verbindens behandelt verbinden() den Fehler selbst.
    if (this.#gewolltGetrennt || !this.#geraet || this.#status !== 'verbunden') return;
    const geraet = this.#geraet;
    const verbindung = this.#verbindungNr;
    const fremd = () => this.#gewolltGetrennt || this.#geraet !== geraet || this.#verbindungNr !== verbindung;
    this.#sitzungNr++; // laufende Abläufe der alten Sitzung beenden
    this.#stoppeTimer();
    this.protokoll.schreibe('info', 'Verbindung verloren – verbinde neu …');
    this.#setzeStatus('neuverbinden');
    this.#verarbeiteEreignisse(this.#erkennung.verbindungVerloren(this.jetzt()));
    for (let versuch = 1; versuch <= NEUVERBINDEN_VERSUCHE; versuch++) {
      await warte(NEUVERBINDEN_PAUSE_MS);
      if (fremd()) return; // inzwischen von Hand getrennt/neu verbunden
      try {
        if (!(await this.#baueSitzungAuf())) return;
        this.protokoll.schreibe('info', `Wieder verbunden (Versuch ${versuch}).`);
        this.#setzeStatus('verbunden');
        return;
      } catch (e) {
        this.protokoll.schreibe('info', `Neuverbinden, Versuch ${versuch}: ${e?.name}: ${e?.message}`);
      }
    }
    if (fremd()) return;
    await this.trennen();
    this.#setzeStatus('getrennt', 'Die Verbindung zum Messgerät ging verloren. Bitte erneut verbinden.');
  }

  // ---------------------------------------------------------------- Diagnose

  /** Listet Dienste und Merkmale des verbundenen Geräts auf (nur lesend). */
  async gattUebersicht() {
    const gatt = this.#geraet?.gatt;
    if (!gatt?.connected) throw fehler('fehler', 'Für die GATT-Übersicht muss das Messgerät verbunden sein.');
    const zeilen = [`GATT-Übersicht für «${this.#geraet.name ?? '(ohne Namen)'}»`];
    const text = new TextDecoder();
    let dienste = [];
    try {
      dienste = await gatt.getPrimaryServices();
    } catch (e) {
      zeilen.push(`Dienste konnten nicht gelesen werden: ${e?.name}: ${e?.message}`);
    }
    for (const dienst of dienste) {
      zeilen.push(`Dienst ${uuidKurz(dienst.uuid)}`);
      let merkmale = [];
      try { merkmale = await dienst.getCharacteristics(); } catch (e) { zeilen.push(`  (Merkmale nicht lesbar: ${e?.message})`); }
      for (const m of merkmale) {
        const p = m.properties || {};
        const rechte = ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter((k) => p[k]).join(',');
        let wert = '';
        // Nur ungefährliche Info-Dienste lesen (Geräteinfo, Batterie, Status der Integrator-Schnittstelle).
        const lesbar = p.read && NUR_LESEN_DIENSTE.includes(uuidKurz(dienst.uuid));
        if (lesbar) {
          try {
            const v = await m.readValue();
            const b = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
            const druckbar = b.length > 0 && b.every((x) => x >= 0x20 && x <= 0x7e);
            wert = ` = ${hex(b)}${druckbar ? ` «${text.decode(b)}»` : ''}`;
          } catch (e) {
            wert = ` (nicht lesbar: ${e?.name})`;
          }
        }
        zeilen.push(`  Merkmal ${uuidKurz(m.uuid)} [${rechte}]${wert}`);
      }
    }
    if (!dienste.length) zeilen.push('(keine Dienste sichtbar)');
    const ergebnis = zeilen.join('\n');
    this.protokoll.schreibe('gatt', ergebnis);
    return ergebnis;
  }
}
