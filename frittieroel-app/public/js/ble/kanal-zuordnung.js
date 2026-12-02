// Ordnet die vom Messgerät gemeldeten Werte den Grössen "TPM" und "Temperatur" zu.
//
// Weil die Bezeichnungen des testo 270 BT nicht öffentlich dokumentiert sind, arbeitet die
// Zuordnung in drei Stufen:
//   1. gespeicherte Zuordnung (einmal erkannt/bestätigt, gilt danach für alle Handys)
//   2. automatische Erkennung über den Namen (z.B. "TPM", "Temperature")
//   3. automatische Erkennung über die Wertebereiche (TPM 0–40 %, Öltemperatur 40–200 °C) –
//      nur wenn sie EINDEUTIG ist. Sonst meldet die Klasse "unklar" und die App fragt nach.
//
// Passt eine gespeicherte Zuordnung nicht zum verbundenen Gerät (es kommen Messwerte, aber die
// gespeicherten Kanäle bleiben davor und danach stumm), wird nach kurzer Wartezeit neu erkannt –
// sonst kämen still keine Messwerte mehr an (siehe pruefe()). Das Ergebnis gilt wie jede
// automatische Erkennung als unbestätigt; die App lässt es einmal mit der Geräteanzeige vergleichen.
//
// Reine Logik ohne Browser-Abhängigkeit.

import { STATUS_KEIN_WERT } from './testo-protokoll.js';

const NAME_TPM = /(tpm|polar|oil.?qual|fry|fett|oel)/i;
const NAME_TEMP = /temp/i;
const NAME_HOLD = /hold/i;
const NAME_IGNORIEREN = /(batt|akku|rssi|signal|limit|alarm|grenz|ambient|intern|board|device)/i;
// Beim testo 558s sind diese Kanal-Nummern Batteriestände; sie werden nie als Messwert gedeutet.
const BATTERIE_KANAELE = new Set([0x26, 0x27, 0x31]);

const TPM_BEREICH = [0, 40];
const TEMP_BEREICH = [40, 200];

// So lange nach der Wartezeit darf pruefe() eine Beobachtung noch auswerten (träger Zeitgeber im Hintergrund).
const VERFALL_MS = 10000;

const runde1 = (w) => Math.round(w * 10) / 10;
const imBereich = (w, [a, b]) => w >= a && w <= b;

export class KanalZuordnung {
  /**
   * @param {object} opt
   * @param {{tpm: string, temp: string, bestaetigt?: boolean}|null} opt.zuordnung gespeicherte Zuordnung
   * @param {number} opt.frischMs  so lange gilt ein gemeldeter Wert als "aktuell"
   * @param {number} opt.wechselMs so lange müssen fremde Werte ohne die gespeicherten Kanäle
   *                               eintreffen, bevor die Zuordnung neu erkannt wird
   */
  constructor({ zuordnung = null, frischMs = 4000, wechselMs = 2500 } = {}) {
    this.zuordnung = zuordnung && zuordnung.tpm && zuordnung.temp ? { ...zuordnung } : null;
    this.frischMs = frischMs;
    this.wechselMs = wechselMs;
    this.letzte = new Map(); // schluessel -> {schluessel, name, id, wert, status, t}
    this.fremdSeit = null;   // seit wann kommen Werte, aber keiner auf den gespeicherten Kanälen
  }

  setZuordnung(zuordnung) {
    this.zuordnung = zuordnung && zuordnung.tpm && zuordnung.temp ? { ...zuordnung } : null;
    this.fremdSeit = null;
  }

  /** Ein (möglicherweise anderes) Gerät wurde gewählt: alte Beobachtungen vergessen. */
  neuesGeraet() {
    this.letzte.clear();
    this.fremdSeit = null;
  }

  /** Zuletzt gemeldete Werte (für den Dialog "Kanäle zuordnen" und die Diagnose). */
  letzteWerte() {
    return [...this.letzte.values()].sort((a, b) => a.schluessel.localeCompare(b.schluessel));
  }

  /**
   * Verarbeitet eine dekodierte Nachricht (siehe testo-protokoll.js: dekodiere()).
   * @returns {{
   *   messwert?: {tpm: number, temp: number, t: number, hold: boolean},
   *   ungueltig?: boolean,            // Gerät meldet "kein Messwert" (Fühler nicht im Öl)
   *   neuErkannt?: {tpm: string, temp: string, bestaetigt: false, art: 'name'|'wertebereich'},
   *   unklar?: Array                  // Zuordnung nicht eindeutig -> Benutzer muss wählen
   * }}
   */
  verarbeite(nachricht, t = Date.now()) {
    const ergebnis = {};
    if (!nachricht || nachricht.art !== 'werte' || !nachricht.werte.length) return ergebnis;

    const geaendert = new Set();
    for (const w of nachricht.werte) {
      this.letzte.set(w.schluessel, { ...w, t });
      geaendert.add(w.schluessel);
    }

    if (!this.zuordnung) {
      const erkannt = this.#erkenne(t);
      if (erkannt.zuordnung) {
        this.zuordnung = erkannt.zuordnung;
        ergebnis.neuErkannt = erkannt.zuordnung;
      } else if (erkannt.unklar) {
        ergebnis.unklar = erkannt.unklar;
        return ergebnis;
      } else {
        return ergebnis;
      }
    }

    const { tpm: kTpm, temp: kTemp } = this.zuordnung;
    if (!geaendert.has(kTpm) && !geaendert.has(kTemp)) {
      // Werte nur auf anderen Kanälen. Schweigen die gespeicherten Kanäle schon länger, merken,
      // seit wann das so ist – pruefe() entscheidet dann, ob die Zuordnung zu diesem Gerät passt.
      // Nur wenn die gespeicherten Kanäle an diesem Gerät noch NIE gemeldet wurden: Hat die Zuordnung
      // hier schon Messwerte geliefert, wird sie nie automatisch ersetzt (Zusatzwerte wie Akku oder
      // Sollwert dürfen keine Messung auslösen).
      if (this.fremdSeit == null &&
          this.#zuletztGespeichert() === -Infinity &&
          this.#kandidaten(t).some((e) => geaendert.has(e.schluessel))) {
        this.fremdSeit = t;
      }
      return ergebnis;
    }
    this.fremdSeit = null; // die gespeicherten Kanäle leben -> Zuordnung gehört zu diesem Gerät
    return this.#messwert(ergebnis, t);
  }

  /**
   * Regelmässig aufrufen (Zeitgeber). Erkennt die Zuordnung neu, wenn Messwerte eintreffen, die
   * gespeicherten Kanäle aber seit wechselMs davor und danach stumm sind – die gespeicherte Zuordnung
   * passt dann nicht zu diesem Gerät. Ergebnis wie bei verarbeite().
   */
  pruefe(t = Date.now()) {
    const ergebnis = {};
    if (!this.zuordnung || this.fremdSeit == null) return ergebnis;
    const alter = t - this.fremdSeit;
    if (alter < this.wechselMs) return ergebnis;
    if (alter > this.wechselMs + VERFALL_MS) { this.fremdSeit = null; return ergebnis; } // zu alt (z.B. Handy im Standby)

    const seit = this.fremdSeit;
    const erkannt = this.#erkenne(t, seit);
    this.fremdSeit = null; // jede Beobachtung nur einmal auswerten; neue Werte starten sie neu
    if (erkannt.zuordnung) {
      this.zuordnung = erkannt.zuordnung;
      ergebnis.neuErkannt = { ...erkannt.zuordnung, ersetzt: true };
      return this.#messwert(ergebnis, t);
    }
    if (erkannt.unklar) ergebnis.unklar = erkannt.unklar;
    return ergebnis;
  }

  /** Zeitpunkt, zu dem zuletzt einer der gespeicherten Kanäle gemeldet wurde (-Infinity: noch nie). */
  #zuletztGespeichert() {
    const zeit = (k) => this.letzte.get(k)?.t ?? -Infinity;
    return Math.max(zeit(this.zuordnung.tpm), zeit(this.zuordnung.temp));
  }

  #messwert(ergebnis, t) {
    const eTpm = this.letzte.get(this.zuordnung.tpm);
    const eTemp = this.letzte.get(this.zuordnung.temp);
    if (!eTpm || !eTemp) return ergebnis;
    if (Math.abs(eTpm.t - eTemp.t) > this.frischMs) return ergebnis; // Partner fehlt noch / gehört zu einer älteren Messung

    const keinWert = (e) => e.status === STATUS_KEIN_WERT || !Number.isFinite(e.wert);
    if (keinWert(eTpm) || keinWert(eTemp)) {
      ergebnis.ungueltig = true;
      return ergebnis;
    }
    ergebnis.messwert = {
      tpm: runde1(eTpm.wert),
      temp: runde1(eTemp.wert),
      t,
      hold: this.#holdAktiv(t),
    };
    return ergebnis;
  }

  #holdAktiv(t) {
    for (const e of this.letzte.values()) {
      if (NAME_HOLD.test(e.name) && t - e.t <= this.frischMs && Number.isFinite(e.wert) && e.wert >= 1) return true;
    }
    return false;
  }

  /** @param {number|null} seit  nur Werte ab diesem Zeitpunkt (sonst: die letzten frischMs) */
  #kandidaten(t, seit = null) {
    return [...this.letzte.values()].filter((e) =>
      (seit == null ? t - e.t <= this.frischMs : e.t >= seit) &&
      Number.isFinite(e.wert) &&
      e.status !== STATUS_KEIN_WERT &&
      !NAME_HOLD.test(e.schluessel) &&
      !(e.id != null && BATTERIE_KANAELE.has(e.id)) &&
      !(e.id == null && NAME_IGNORIEREN.test(e.name)));
  }

  #erkenne(t, seit = null) {
    const kandidaten = this.#kandidaten(t, seit);
    if (kandidaten.length < 2) return {};

    // Stufe 2: über den Namen (nur benannte Einzelwerte)
    const benannt = kandidaten.filter((e) => e.id == null);
    const tpmNamen = benannt.filter((e) => NAME_TPM.test(e.name) && !NAME_TEMP.test(e.name));
    const tempNamen = benannt.filter((e) => NAME_TEMP.test(e.name));
    if (tpmNamen.length === 1 && tempNamen.length === 1) {
      return { zuordnung: { tpm: tpmNamen[0].schluessel, temp: tempNamen[0].schluessel, bestaetigt: false, art: 'name' } };
    }

    // Stufe 3: über die Wertebereiche – nur bei eindeutigem Ergebnis
    const tpmK = kandidaten.filter((e) => imBereich(e.wert, TPM_BEREICH));
    const tempK = kandidaten.filter((e) => imBereich(e.wert, TEMP_BEREICH));
    if (tpmK.length === 1 && tempK.length === 1 && tpmK[0].schluessel !== tempK[0].schluessel) {
      return { zuordnung: { tpm: tpmK[0].schluessel, temp: tempK[0].schluessel, bestaetigt: false, art: 'wertebereich' } };
    }
    // Mindestens je ein möglicher Kandidat, aber nicht eindeutig -> nachfragen
    if (tpmK.length >= 1 && tempK.length >= 1 && new Set([...tpmK, ...tempK].map((e) => e.schluessel)).size >= 2) {
      return { unklar: kandidaten.map((e) => ({ schluessel: e.schluessel, name: e.name, id: e.id, wert: e.wert })) };
    }
    return {};
  }
}
