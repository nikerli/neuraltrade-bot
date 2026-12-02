// Erkennt aus dem Wertestrom des Messgeräts, wann EINE Messung abgeschlossen ist.
//
// Das Handbuch des testo 270 BT sagt: Die Messung startet automatisch im heissen Öl; sobald der
// Wert stabil ist, zeigt das Gerät «Auto-Hold», hält den Endwert und übermittelt ihn an die App.
// Ob das Gerät dabei nur den Endwert sendet oder laufend Werte, ist nicht dokumentiert.
// Diese Logik kommt deshalb mit allen plausiblen Varianten zurecht:
//
//   'hold'        – das Gerät meldet den Hold-Zustand ausdrücklich
//   'einzelwert'  – genau EIN Wert kommt, danach Ruhe  (Gerät sendet nur den Endwert)
//   'eingefroren' – laufende Werte, die sich nicht mehr ändern (Gerät sendet den gehaltenen Wert weiter)
//   'stabil'      – laufende Live-Werte, die über längere Zeit kaum noch schwanken (Rückfallebene)
//
// Nach einer erkannten Messung ist die Erkennung gesperrt, bis der Fühler aus dem Öl genommen
// wurde, sich die Werte ändern oder (bei Geräten, die nur Einzelwerte senden) nach einer Pause
// ein neuer Wert kommt. So wird derselbe gehaltene Wert nie zweimal gespeichert.
//
// Reine Logik ohne Browser-Abhängigkeit; die Zeit wird immer von aussen übergeben (testbar).

export const STANDARD_OPTIONEN = Object.freeze({
  tpmMin: 0, tpmMax: 40,          // gültiger Messbereich des testo 270 BT
  tempMin: 40, tempMax: 200,
  einzelwertRuheMs: 2500,         // so lange Ruhe nach einem einzelnen Wert -> Endwert
  eingefrorenMs: 4000,            // so lange unveränderte Werte -> Auto-Hold
  eingefrorenMin: 4,              // ... aus mindestens so vielen Meldungen
  stabilMinDauerMs: 20000,        // Rückfallebene frühestens so lange nach dem Eintauchen
  stabilFensterMs: 8000,          // ... wenn die Werte in diesem Fenster
  stabilTpm: 0.5,                 // ... um höchstens so viel schwanken (% TPM)
  stabilTemp: 3,                  // ... und so viel (°C)
  stabilMin: 5,                   // ... bei mindestens so vielen Meldungen
  stromAbstandMs: 2000,           // zwei Werte in diesem Abstand -> Gerät sendet laufend
  neuPauseMs: 5000,               // Einzelwert-Geräte: Pause, nach der ein gleicher Wert als NEUE Messung gilt
  abbruchMs: 6000,                // laufende Werte reissen ab -> Rückfrage statt automatisch speichern
  nachVerbindenMs: 5000,          // so lange nach dem Wiederverbinden wird der alte Wert ignoriert
  gleichToleranz: 0.05,
  entsperrTpm: 1.5,               // im Wertestrom gilt erst eine so grosse Abweichung (% TPM)
  entsperrTemp: 10,               // ... oder so viel (°C) als neuer Tauchgang
});

const BEREIT = 'bereit';
const MISST = 'misst';
const GESPERRT = 'gesperrt';

export class MessErkennung {
  constructor(optionen = {}) {
    this.o = { ...STANDARD_OPTIONEN, ...optionen };
    this.zustand = BEREIT;
    this.fenster = [];          // Werte der laufenden Messung
    this.startT = 0;
    this.letzterT = -Infinity;  // Zeitpunkt des letzten gültigen Werts
    this.gespeichert = null;    // zuletzt gemeldete Messung
    this.stromModus = false;    // true, sobald das Gerät erkennbar laufend Werte sendet
    this.kurzFolge = 0;         // kurze Abstände in Folge
    this.wiederholung = false;
    this.ignoriereGleichBis = -Infinity;
    this.abbruchGemeldet = false;
  }

  /** Verbindung wurde (neu) aufgebaut: laufende Messung verwerfen, gespeicherten Wert kurz ignorieren. */
  neuVerbunden(t) {
    if (this.zustand === MISST) this.zustand = BEREIT;
    this.fenster = [];
    this.abbruchGemeldet = false;
    this.ignoriereGleichBis = t + this.o.nachVerbindenMs;
  }

  #gueltig(w) {
    const { tpmMin, tpmMax, tempMin, tempMax } = this.o;
    return Number.isFinite(w.tpm) && Number.isFinite(w.temp) &&
      w.tpm >= tpmMin && w.tpm <= tpmMax && w.temp >= tempMin && w.temp <= tempMax;
  }

  #gleich(a, b) {
    return Math.abs(a.tpm - b.tpm) <= this.o.gleichToleranz && Math.abs(a.temp - b.temp) <= this.o.gleichToleranz;
  }

  #abschliessen(wert, erkennung, t) {
    this.zustand = GESPERRT;
    this.gespeichert = { tpm: wert.tpm, temp: wert.temp, t };
    this.fenster = [];
    this.abbruchGemeldet = false;
    const ereignis = { typ: 'messung', tpm: wert.tpm, temp: wert.temp, erkennung, t };
    // Gleicher Wert wie die vorige Messung nach einer Pause: neue Messung oder Wiederholung des
    // Geräts? Das lässt sich nicht unterscheiden – die App fragt nach.
    if (this.wiederholung) ereignis.wiederholung = true;
    this.wiederholung = false;
    return [ereignis];
  }

  #beginne(wert) {
    this.zustand = MISST;
    this.fenster = [wert];
    this.startT = wert.t;
    this.abbruchGemeldet = false;
    this.wiederholung = false;
  }

  /** Verbindung abgerissen: eine laufende Messung verwerfen, eine abgeschlossene bleibt gesperrt. */
  verbindungVerloren(t) {
    return this.zustand === MISST ? this.ungueltig(t) : [];
  }

  /** Weicht der Wert klar vom gespeicherten ab (mehr als Rauschen)? */
  #klarAnders(wert) {
    return Math.abs(wert.tpm - this.gespeichert.tpm) > this.o.entsperrTpm ||
      Math.abs(wert.temp - this.gespeichert.temp) > this.o.entsperrTemp;
  }

  /**
   * Neuer Wert vom Gerät.
   * @param {{tpm:number, temp:number, t:number, hold?:boolean}} wert
   * @returns {Array<{typ:'live'|'messung'|'bereit'|'abbruch', tpm?:number, temp?:number, erkennung?:string, wiederholung?:boolean, t:number}>}
   */
  wert(wert) {
    if (!this.#gueltig(wert)) return this.ungueltig(wert.t);
    const abstand = wert.t - this.letzterT;
    this.letzterT = wert.t;
    // Laufender Wertestrom: erst nach mehreren kurzen Abständen in Folge; eine lange Pause hebt ihn auf.
    if (abstand >= 0 && abstand <= this.o.stromAbstandMs) this.kurzFolge++;
    else if (abstand >= this.o.neuPauseMs) this.kurzFolge = 0;
    this.stromModus = this.kurzFolge >= 2;

    // Ein noch offenes Fenster zuerst abschliessen, falls der Zeitgeber (tick) zu spät kam.
    let vorab = [];
    if (this.zustand === MISST && this.fenster.length) {
      const letzter = this.fenster[this.fenster.length - 1];
      const ruhe = wert.t - letzter.t;
      const alleGleich = this.fenster.every((w) => this.#gleich(w, letzter));
      if (alleGleich && ruhe >= this.o.einzelwertRuheMs) {
        vorab = this.#abschliessen(letzter, 'einzelwert', letzter.t);
      } else if (ruhe >= this.o.abbruchMs) {
        this.zustand = BEREIT; // alter, abgerissener Strom: verwerfen
        this.fenster = [];
      }
    }

    if (this.zustand === GESPERRT) {
      let wiederholung = false;
      if (this.#gleich(wert, this.gespeichert)) {
        const neueEinzelmessung = !this.stromModus && abstand >= this.o.neuPauseMs && wert.t >= this.ignoriereGleichBis;
        if (!neueEinzelmessung) return vorab; // derselbe gehaltene Wert wird wiederholt
        wiederholung = true;
      } else if ((this.stromModus || wert.hold) && abstand < this.o.neuPauseMs && !this.#klarAnders(wert)) {
        return vorab; // Rauschen um den gespeicherten Wert: derselbe Tauchgang
      }
      this.#beginne(wert);
      this.wiederholung = wiederholung;
    } else if (this.zustand === BEREIT) {
      this.#beginne(wert);
    } else {
      this.fenster.push(wert);
      if (this.fenster.length > 600) this.fenster.splice(0, this.fenster.length - 600);
    }

    const ereignisse = vorab.concat([{ typ: 'live', tpm: wert.tpm, temp: wert.temp, t: wert.t }]);
    if (wert.hold) return ereignisse.concat(this.#abschliessen(wert, 'hold', wert.t));

    const o = this.o;
    // eingefroren: die jüngsten Werte sind über eingefrorenMs hinweg unverändert
    let i = this.fenster.length - 1;
    while (i > 0 && this.#gleich(this.fenster[i - 1], wert)) i--;
    const lauf = this.fenster.length - i;
    if (lauf >= o.eingefrorenMin && wert.t - this.fenster[i].t >= o.eingefrorenMs) {
      return ereignisse.concat(this.#abschliessen(wert, 'eingefroren', wert.t));
    }

    // stabil (Rückfallebene): lange genug im Öl und kaum noch Schwankung
    if (wert.t - this.startT >= o.stabilMinDauerMs) {
      const f = this.fenster.filter((w) => wert.t - w.t <= o.stabilFensterMs);
      if (f.length >= o.stabilMin && wert.t - f[0].t >= o.stabilFensterMs * 0.8) {
        const tpms = f.map((w) => w.tpm).sort((a, b) => a - b);
        const temps = f.map((w) => w.temp);
        const spanneTpm = tpms[tpms.length - 1] - tpms[0];
        const spanneTemp = Math.max(...temps) - Math.min(...temps);
        if (spanneTpm <= o.stabilTpm && spanneTemp <= o.stabilTemp) {
          const median = tpms[Math.floor(tpms.length / 2)];
          return ereignisse.concat(this.#abschliessen({ tpm: median, temp: wert.temp }, 'stabil', wert.t));
        }
      }
    }
    return ereignisse;
  }

  /** Gerät meldet "kein Messwert" (Fühler nicht im Öl / ausserhalb des Messbereichs). */
  ungueltig(t) {
    if (this.zustand === BEREIT) return [];
    const abgebrochen = this.zustand === MISST;
    this.zustand = BEREIT;
    this.fenster = [];
    this.abbruchGemeldet = false;
    return [{ typ: 'bereit', abgebrochen, t }];
  }

  /** Regelmässig aufrufen (z.B. alle 500 ms), damit Pausen erkannt werden. */
  tick(t) {
    if (this.zustand !== MISST || !this.fenster.length) return [];
    const letzter = this.fenster[this.fenster.length - 1];
    const ruhe = t - letzter.t;
    const alleGleich = this.fenster.every((w) => this.#gleich(w, letzter));
    if (alleGleich && ruhe >= this.o.einzelwertRuheMs) {
      // Es kam nur ein Wert (ggf. wiederholt) und dann nichts mehr: das ist der gehaltene Endwert.
      return this.#abschliessen(letzter, 'einzelwert', letzter.t);
    }
    if (!alleGleich && ruhe >= this.o.abbruchMs && !this.abbruchGemeldet) {
      // Laufende Werte sind abgerissen, ohne dass ein Endwert erkennbar war.
      // Nicht automatisch speichern – die App fragt nach.
      this.abbruchGemeldet = true;
      return [{ typ: 'abbruch', tpm: letzter.tpm, temp: letzter.temp, t }];
    }
    return [];
  }

  /** Der Benutzer hat den abgerissenen Wert übernommen (true) oder verworfen (false). */
  abbruchErledigt(uebernommen, t) {
    if (this.zustand !== MISST) return;
    const letzter = this.fenster[this.fenster.length - 1];
    if (uebernommen && letzter) {
      this.zustand = GESPERRT;
      this.gespeichert = { tpm: letzter.tpm, temp: letzter.temp, t };
    } else {
      this.zustand = BEREIT;
    }
    this.fenster = [];
    this.abbruchGemeldet = false;
  }
}
