// Simulator für das Messgerät: verhält sich gegenüber der App wie «navigator.bluetooth» mit einem
// testo-Gerät, das das serielle Profil (Dienst FFF0) spricht.
//
// Zweck: Demo-Modus zum Ausprobieren/Schulen ohne Gerät und automatische Tests des kompletten
// Ablaufs. Der Simulator beweist NICHT, dass ein echter testo 270 BT genau so sendet – die
// Rahmen-Formate stammen von anderen testo-Geräten (siehe testo-protokoll.js).

import {
  SERVICE_UUID, SCHREIB_UUID, MELDE_UUID, CMD, STATUS_KEIN_WERT,
  FrameSammler, baueFrame, baueEinzelwertPush, baueKanallistePush,
} from './testo-protokoll.js';

const voll = (kurz) => `0000${kurz.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

// Kanal-Nummern des Simulators (frei gewählt; die echten Nummern des 270 BT sind unbekannt)
export const SIM_KANAL_TPM = 0x41;
export const SIM_KANAL_TEMP = 0x03;
export const SIM_KANAL_BATTERIE = 0x26;

class SimMerkmal extends EventTarget {
  constructor(uuid, properties, beimSchreiben) {
    super();
    this.uuid = voll(uuid);
    this.properties = properties;
    this.value = null;
    this.meldet = false;
    this.beimSchreiben = beimSchreiben;
  }
  async startNotifications() { this.meldet = true; return this; }
  async stopNotifications() { this.meldet = false; return this; }
  async writeValueWithResponse(daten) { return this.beimSchreiben?.(daten); }
  async writeValueWithoutResponse(daten) { return this.beimSchreiben?.(daten); }
  async writeValue(daten) { return this.beimSchreiben?.(daten); }
  async readValue() { return new DataView(new ArrayBuffer(0)); }
  /** Sendet eine Benachrichtigung an die App. */
  melde(bytes) {
    if (!this.meldet) return;
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

class SimGeraet extends EventTarget {
  constructor(sim, name) {
    super();
    this.sim = sim;
    this.name = name;
    this.id = 'simulator-270bt';
    const geraet = this;
    this.gatt = {
      connected: false,
      device: this,
      async connect() {
        await warte(sim.verzoegerungMs);
        if (sim.verbindenScheitert) throw new DOMException('Simulierter Verbindungsfehler', 'NetworkError');
        this.connected = true;
        sim.abonniert = false;
        return this;
      },
      disconnect() {
        if (!this.connected) return;
        this.connected = false;
        sim.abonniert = false;
        sim.melde.meldet = false;
        geraet.dispatchEvent(new Event('gattserverdisconnected'));
      },
      async getPrimaryService(uuid) {
        if (!this.connected) throw new DOMException('GATT Server is disconnected', 'NetworkError');
        const u = typeof uuid === 'number' ? voll(uuid) : String(uuid).toLowerCase();
        if (u !== voll(SERVICE_UUID)) throw new DOMException('No Services matching UUID', 'NotFoundError');
        return sim.dienst;
      },
      async getPrimaryServices() {
        if (!this.connected) throw new DOMException('GATT Server is disconnected', 'NetworkError');
        return [sim.dienst];
      },
    };
  }
}

export class SimulatorBluetooth {
  istSimulator = true;

  /**
   * @param {object} opt
   * @param {string} opt.name            Gerätename
   * @param {number} opt.verzoegerungMs  künstliche Dauer des Verbindungsaufbaus
   * @param {number} opt.stueckGroesse   Benachrichtigungen werden in Stücke dieser Grösse zerlegt (wie echtes BLE)
   */
  constructor({ name = 'T270BT SN:00000000 (Simulator)', verzoegerungMs = 300, stueckGroesse = 20 } = {}) {
    this.verzoegerungMs = verzoegerungMs;
    this.stueckGroesse = stueckGroesse;
    this.verbindenScheitert = false;
    this.abonniert = false;
    this.empfangeneBefehle = [];   // für Tests: was die App geschrieben hat
    this.laufNr = 0;               // bricht einen laufenden Wertestrom ab
    this.ersteAntwort = true;
    this.eingang = new FrameSammler();
    this.schreib = new SimMerkmal(SCHREIB_UUID, { write: true, writeWithoutResponse: true }, (d) => this.#befehl(d));
    this.melde = new SimMerkmal(MELDE_UUID, { notify: true });
    const sim = this;
    this.dienst = {
      uuid: voll(SERVICE_UUID),
      async getCharacteristic(uuid) {
        const u = typeof uuid === 'number' ? voll(uuid) : String(uuid).toLowerCase();
        if (u === sim.schreib.uuid) return sim.schreib;
        if (u === sim.melde.uuid) return sim.melde;
        throw new DOMException('No Characteristics matching UUID', 'NotFoundError');
      },
      async getCharacteristics() { return [sim.schreib, sim.melde]; },
    };
    this.geraet = new SimGeraet(this, name);
  }

  async getAvailability() { return true; }

  /** Wie navigator.bluetooth.requestDevice – liefert ohne Auswahl-Dialog das simulierte Gerät. */
  async requestDevice() {
    await warte(50);
    return this.geraet;
  }

  get verbunden() { return this.geraet.gatt.connected; }

  // -- Verhalten des simulierten Geräts ---------------------------------------------------------

  #befehl(daten) {
    const bytes = daten instanceof Uint8Array ? daten : new Uint8Array(daten.buffer ?? daten);
    for (const frame of this.eingang.fuettere(bytes, Date.now())) {
      this.empfangeneBefehle.push({ cmd: frame.cmd, seq: frame.seq });
      if (frame.cmd === CMD.ABONNIEREN) this.abonniert = true;
      if (this.ersteAntwort) {
        // Wie beim testo 405i beobachtet: zwei lose Bytes vor der ersten Antwort.
        this.ersteAntwort = false;
        this.melde.melde(Uint8Array.from([0x00, 0x20]));
      }
      this.#sende(baueFrame(CMD.ANTWORT, frame.seq));
    }
  }

  async #sende(frame) {
    for (let i = 0; i < frame.length; i += this.stueckGroesse) {
      this.melde.melde(frame.subarray(i, i + this.stueckGroesse));
      await warte(2);
    }
  }

  #kanalliste(tpm, temp, kein = false) {
    const status = kein ? STATUS_KEIN_WERT : 0x0100;
    return baueKanallistePush('Measurement.Values', [
      { id: SIM_KANAL_TPM, wert: kein ? 0 : tpm, status },
      { id: SIM_KANAL_TEMP, wert: kein ? 0 : temp, status },
      { id: SIM_KANAL_BATTERIE, wert: 87, status: 0 },
    ]);
  }

  // -- Steuerung (Demo-Panel, Tests) --------------------------------------------------------------

  /**
   * Simuliert eine vollständige Messung.
   * @param {object} opt
   * @param {number} opt.tpm   Endwert in % TPM
   * @param {number} opt.temp  Öltemperatur in °C
   * @param {'einzelwert'|'strom'|'benannt'} opt.modus
   *   einzelwert – das Gerät sendet nur den gehaltenen Endwert (eine Kanal-Liste)
   *   strom      – laufende Werte während der Angleichzeit, danach der gehaltene Wert wiederholt
   *   benannt    – Endwert als zwei benannte Einzelwerte ("TPM", "Temperature")
   * @param {number} opt.angleichMs  Dauer der Angleichzeit im Modus 'strom'
   * @param {number} opt.haltenMs    wie lange der gehaltene Wert im Modus 'strom' wiederholt wird
   * @param {number} opt.schrittMs   Abstand der Meldungen im Modus 'strom'
   */
  async simuliereMessung({ tpm = 18.5, temp = 172.0, modus = 'einzelwert', angleichMs = 3000, haltenMs = 6000, schrittMs = 800 } = {}) {
    if (!this.verbunden || !this.abonniert) throw new Error('Simulator: Die App ist nicht verbunden.');
    const lauf = ++this.laufNr;
    tpm = Number(tpm); temp = Number(temp);
    if (modus === 'benannt') {
      await this.#sende(baueEinzelwertPush('TPM', tpm, 0x0200));
      await warte(40);
      await this.#sende(baueEinzelwertPush('Temperature', temp, 0x0100));
      return;
    }
    if (modus === 'strom') {
      const schritte = Math.max(2, Math.round(angleichMs / schrittMs));
      for (let i = 0; i < schritte; i++) {
        if (lauf !== this.laufNr || !this.verbunden) return;
        const anteil = (schritte - i) / schritte;           // 1 -> 0
        const live = { tpm: tpm - 4 * anteil, temp: temp - 25 * anteil };
        await this.#sende(this.#kanalliste(Math.round(live.tpm * 10) / 10, Math.round(live.temp * 10) / 10));
        await warte(schrittMs);
      }
      const ende = Date.now() + haltenMs;
      while (Date.now() < ende) {
        if (lauf !== this.laufNr || !this.verbunden) return;
        await this.#sende(this.#kanalliste(tpm, temp)); // Auto-Hold: derselbe Wert wird wiederholt
        await warte(schrittMs);
      }
      return;
    }
    await this.#sende(this.#kanalliste(tpm, temp));
  }

  /** Der Fühler wird aus dem Öl genommen: das Gerät meldet "kein Messwert". */
  async simuliereHerausziehen() {
    this.laufNr++;
    if (!this.verbunden || !this.abonniert) return;
    await this.#sende(this.#kanalliste(0, 0, true));
  }

  /** Simuliert einen Verbindungsabbruch (Gerät ausser Reichweite / ausgeschaltet). */
  trenneVerbindung() {
    this.laufNr++;
    this.geraet.gatt.disconnect();
  }
}
