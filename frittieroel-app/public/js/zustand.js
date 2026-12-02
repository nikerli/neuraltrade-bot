// Lokaler Zustand der App: letzter Server-Stand, Postausgang (Outbox) für Offline-Erfassung
// und Abgleich über Server-Sent Events.
//
// Der obere Teil besteht aus reinen Funktionen ohne Browser-Abhängigkeit (unter node:test geprüft).
// Die Klasse Zustand bekommt Server-Zugriff und Speicher von aussen (im Browser: api.js und
// localStorage, im Test: Attrappen).

import { istUeberschritten, runde1, STANDARD_GRENZWERT } from './shared/status.js';
import { STANDARD_ZEITZONE } from './shared/zeit.js';

export const SCHLUESSEL_STATE = 'fk_state';
export const SCHLUESSEL_OUTBOX = 'fk_outbox';

// ---------------------------------------------------------------- reine Funktionen

/** Erzeugt eine UUID (v4). crypto.randomUUID gibt es nur in sicheren Kontexten (https/localhost). */
export function neueId(krypto = globalThis.crypto) {
  if (krypto && typeof krypto.randomUUID === 'function') return krypto.randomUUID();
  const b = new Uint8Array(16);
  if (krypto && typeof krypto.getRandomValues === 'function') {
    krypto.getRandomValues(b);
  } else {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  }
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Platzhalter, solange weder Server noch Zwischenspeicher Daten geliefert haben. */
export function leererState() {
  return {
    rev: 0,
    einstellungen: {
      betriebName: '', betriebAdresse: '', grenzwert: STANDARD_GRENZWERT,
      zeitzone: STANDARD_ZEITZONE, kanalzuordnung: null,
    },
    fritteusen: [],
    messungen: [],
    oelwechsel: [],
    server: { zugangscodeAktiv: true, version: '' },
  };
}

/** Prüft grob, ob ein Objekt wie ein State aussieht (Schutz vor defektem Zwischenspeicher). */
export function istState(s) {
  return !!s && typeof s === 'object' && typeof s.rev === 'number' &&
    !!s.einstellungen && typeof s.einstellungen === 'object' &&
    Array.isArray(s.fritteusen) && Array.isArray(s.messungen) && Array.isArray(s.oelwechsel);
}

/** Ersetzt den Eintrag mit derselben id oder hängt ihn an. Gibt immer eine neue Liste zurück. */
export function setzeEin(liste, eintrag) {
  const i = liste.findIndex((x) => x.id === eintrag.id);
  if (i < 0) return liste.concat([eintrag]);
  const neu = liste.slice();
  neu[i] = eintrag;
  return neu;
}

export function entferne(liste, id) {
  return liste.filter((x) => x.id !== id);
}

/** Wendet den Inhalt einer Änderung an (ohne die Revision zu beurteilen). null = unbekannte Änderung. */
export function wendeInhaltAn(state, { typ, aktion, daten }) {
  if (typ === 'messung' || typ === 'oelwechsel') {
    const feld = typ === 'messung' ? 'messungen' : 'oelwechsel';
    if (aktion === 'upsert' && daten && daten.id) return { ...state, [feld]: setzeEin(state[feld], daten) };
    if (aktion === 'loeschen' && daten && daten.id) return { ...state, [feld]: entferne(state[feld], daten.id) };
    return null;
  }
  if (typ === 'einstellungen' && aktion === 'upsert' && daten) return { ...state, einstellungen: daten };
  if (typ === 'fritteusen' && aktion === 'upsert' && Array.isArray(daten)) return { ...state, fritteusen: daten };
  return null;
}

/**
 * Wendet ein SSE-Ereignis «aenderung» auf den Server-Stand an.
 * @returns {{state: object, neuLaden: boolean}}
 *   neuLaden = true: Ereignis passt nicht lückenlos (oder verlangt es ausdrücklich) -> /api/state neu holen.
 */
export function wendeEreignisAn(state, ereignis) {
  if (!ereignis || typeof ereignis.rev !== 'number') return { state, neuLaden: true };
  if (ereignis.typ === 'alles') return { state, neuLaden: true };
  if (ereignis.rev <= state.rev) return { state, neuLaden: false }; // schon im Stand enthalten
  if (ereignis.rev !== state.rev + 1) return { state, neuLaden: true }; // Lücke
  const neu = wendeInhaltAn(state, ereignis);
  if (!neu) return { state, neuLaden: true };
  neu.rev = ereignis.rev;
  return { state: neu, neuLaden: false };
}

/**
 * Baut aus den erfassten Daten den Eintrag, wie ihn der Server anlegen wird – für die sofortige
 * Anzeige. Grenzwert und «überschritten» werden mit den lokal bekannten Einstellungen gestempelt;
 * das Ergebnis des Servers ersetzt den Eintrag später.
 */
export function lokalerEintrag(art, daten, einstellungen, jetzt = new Date()) {
  const erstelltAm = jetzt.toISOString();
  if (art === 'messung') {
    const tpm = runde1(daten.tpm);
    const grenzwert = Number(einstellungen?.grenzwert ?? STANDARD_GRENZWERT);
    return {
      ...daten,
      tpm,
      temp: daten.temp == null ? null : runde1(daten.temp),
      grenzwert,
      ueberschritten: istUeberschritten(tpm, grenzwert),
      erstelltAm,
    };
  }
  return { ...daten, erstelltAm };
}

/** Server-Stand plus noch nicht übertragene Einträge (mit _ausstehend: true markiert). */
export function mitAusstehenden(state, outbox) {
  if (!outbox || !outbox.length) return state;
  const messungen = state.messungen.slice();
  const oelwechsel = state.oelwechsel.slice();
  const mIds = new Set(messungen.map((m) => m.id));
  const oIds = new Set(oelwechsel.map((o) => o.id));
  for (const e of outbox) {
    if (e.art === 'messung' && !mIds.has(e.lokal.id)) {
      messungen.push({ ...e.lokal, _ausstehend: true });
      mIds.add(e.lokal.id);
    } else if (e.art === 'oelwechsel' && !oIds.has(e.lokal.id)) {
      oelwechsel.push({ ...e.lokal, _ausstehend: true });
      oIds.add(e.lokal.id);
    }
  }
  return { ...state, messungen, oelwechsel };
}

/**
 * Was geschieht mit einem Outbox-Eintrag, dessen Übertragung fehlgeschlagen ist?
 *   'behalten'  – später erneut versuchen (kein Netz, Serverfehler, zu viele Anfragen)
 *   'anmelden'  – behalten, aber zuerst ist eine Anmeldung nötig
 *   'verwerfen' – der Server lehnt genau diesen Eintrag ab (z.B. ungültiger Wert)
 */
export function outboxEntscheid(fehler) {
  const status = Number(fehler?.status) || 0;
  if (fehler?.netzwerk || !status) return 'behalten';
  if (status === 401) return 'anmelden';
  // 403 kommt nur von der Herkunftsprüfung des Servers (Einrichtungsfehler), nie vom Eintrag selbst –
  // eine Messung darf deswegen nicht verloren gehen.
  if (status === 403 || status === 408 || status === 425 || status === 429 || status >= 500) return 'behalten';
  // Verwerfen nur, wenn die App selbst den Eintrag ablehnt. Eine Fehlerseite eines Proxys oder des
  // Anbieters (Dienst angehalten, 404/400 als HTML) darf nie eine Messung kosten.
  if (status >= 400) return fehler?.vomServer ? 'verwerfen' : 'behalten';
  return 'behalten';
}

/** Liest die Outbox aus dem Speichertext; defekte Einträge werden übersprungen. */
export function leseOutbox(text) {
  if (!text) return [];
  try {
    const liste = JSON.parse(text);
    if (!Array.isArray(liste)) return [];
    return liste.filter((e) => e && (e.art === 'messung' || e.art === 'oelwechsel') &&
      e.daten && typeof e.daten.id === 'string' && e.lokal && e.lokal.id === e.daten.id);
  } catch {
    return [];
  }
}

/** Anzeige-Status der Synchronisation: 'online' | 'offline' | 'ausstehend'. */
export function syncStatus({ online, ausstehend }) {
  if (ausstehend > 0) return 'ausstehend';
  return online ? 'online' : 'offline';
}

function fehlerMitText(text, ursache) {
  const e = new Error(text);
  e.status = ursache?.status ?? 0;
  e.netzwerk = !!ursache?.netzwerk;
  e.cause = ursache;
  return e;
}

// ---------------------------------------------------------------- Zustand

/**
 * Ereignisse:
 *   'aenderung'  – Daten, Outbox oder Verbindungsstatus haben sich geändert (neu zeichnen)
 *   'verworfen'  – { detail: { art, daten, text } } ein Eintrag wurde vom Server endgültig abgelehnt
 */
export class Zustand extends EventTarget {
  #api;
  #speicher;
  #jetzt;
  #sicht = null;
  #sichtBasis = null;
  #sichtOutbox = null;
  #sendeLauf = null;
  #nochmalSenden = false;
  #laedt = null;
  #nochmalLaden = false;
  #ereignisse = null;
  #takt = null;
  #cacheTimer = null;
  #cacheVerzoegerungMs;
  #wiederholenMs;
  #erreichbarLaeuft = false;
  #cacheGesperrt = false;
  #abgleichMs;
  #letzterAbgleich = 0; // Zeitpunkt (ms), zu dem der Stand zuletzt nachweislich aktuell war

  /**
   * @param {object} opt
   * @param {object} opt.api       Objekt aus api.js (erstelleApi)
   * @param {Storage|null} opt.speicher  localStorage oder Attrappe (getItem/setItem/removeItem)
   * @param {() => Date} [opt.jetzt]
   * @param {number} [opt.wiederholenMs]      Abstand der Wiederholversuche
   * @param {number} [opt.cacheVerzoegerungMs] 0 = Zwischenspeicher sofort schreiben (Tests)
   * @param {number} [opt.abgleichMs]         so lange ohne Lebenszeichen des Ereignis-Kanals -> Stand
   *                                          sicherheitshalber neu laden (0 = nie)
   */
  constructor({ api, speicher = null, jetzt = () => new Date(), wiederholenMs = 15000, cacheVerzoegerungMs = 400, abgleichMs = 120000 } = {}) {
    super();
    this.#api = api;
    this.#speicher = speicher;
    this.#jetzt = jetzt;
    this.#wiederholenMs = wiederholenMs;
    this.#cacheVerzoegerungMs = cacheVerzoegerungMs;
    this.#abgleichMs = abgleichMs;
    this.server = null;       // letzter bekannter Server-Stand (vom Server oder aus dem Zwischenspeicher)
    this.ausCache = false;    // true, solange nur der Zwischenspeicher angezeigt wird
    this.outbox = [];         // [{ art, daten, lokal, versuche }]
    this.online = false;      // letzter Kontakt zum Server war erfolgreich
    this.ereignisseOffen = false;
  }

  get geladen() { return this.server != null; }
  get ausstehend() { return this.outbox.length; }
  get syncStatus() { return syncStatus({ online: this.online, ausstehend: this.outbox.length }); }

  /** Stand für die Anzeige: Server-Stand mit den ausstehenden Einträgen. */
  get state() {
    const basis = this.server ?? leererState();
    if (this.#sicht && this.#sichtBasis === basis && this.#sichtOutbox === this.outbox) return this.#sicht;
    this.#sichtBasis = basis;
    this.#sichtOutbox = this.outbox;
    this.#sicht = mitAusstehenden(basis, this.outbox);
    return this.#sicht;
  }

  istAusstehend(id) {
    return this.outbox.some((e) => e.daten.id === id);
  }

  #melde() { this.dispatchEvent(new Event('aenderung')); }

  #setzeOnline(online) {
    if (this.online === online) return false;
    this.online = online;
    return true;
  }

  /** Merkt sich, dass der Stand gerade nachweislich aktuell ist (frisch geladen oder Ereignis erhalten). */
  #merkeAbgleich() {
    this.#letzterAbgleich = this.#jetzt().getTime();
  }

  // ---------------------------------------------------------- Speicher

  /** Liest Zwischenspeicher und Outbox (beim Start, vor dem ersten Server-Kontakt). */
  ladeCache() {
    this.outbox = leseOutbox(this.#lies(SCHLUESSEL_OUTBOX));
    if (!this.server) {
      try {
        const s = JSON.parse(this.#lies(SCHLUESSEL_STATE) || 'null');
        if (istState(s)) {
          this.server = { ...leererState(), ...s, server: { ...leererState().server, ...(s.server || {}) } };
          this.ausCache = true;
        }
      } catch { /* defekter Zwischenspeicher: ohne ihn starten */ }
    }
    this.#melde();
  }

  /** Outbox neu aus dem Speicher lesen (ein anderes Fenster desselben Browsers hat sie geändert). */
  outboxNeuLesen() {
    this.outbox = leseOutbox(this.#lies(SCHLUESSEL_OUTBOX));
    this.#melde();
  }

  #lies(schluessel) {
    try { return this.#speicher ? this.#speicher.getItem(schluessel) : null; } catch { return null; }
  }

  #schreibeOutbox() {
    if (!this.#speicher) return;
    const text = JSON.stringify(this.outbox);
    try {
      this.#speicher.setItem(SCHLUESSEL_OUTBOX, text);
    } catch {
      // Speicher voll: Die Outbox ist wichtiger als der Zwischenspeicher des Server-Stands.
      try {
        this.#speicher.removeItem(SCHLUESSEL_STATE);
        this.#speicher.setItem(SCHLUESSEL_OUTBOX, text);
      } catch { /* dann bleibt die Outbox nur im Arbeitsspeicher */ }
    }
  }

  #planeCache() {
    if (!this.#speicher) return;
    if (!this.#cacheVerzoegerungMs) { this.cacheJetztSchreiben(); return; }
    if (this.#cacheTimer) return;
    this.#cacheTimer = setTimeout(() => { this.#cacheTimer = null; this.cacheJetztSchreiben(); }, this.#cacheVerzoegerungMs);
    this.#cacheTimer.unref?.();
  }

  /** Beim Abmelden: Die zwischengespeicherten Daten sollen nicht auf dem Gerät liegen bleiben. */
  loescheCache() {
    this.#cacheGesperrt = true;
    if (this.#cacheTimer) clearTimeout(this.#cacheTimer);
    this.#cacheTimer = null;
    try { this.#speicher?.removeItem(SCHLUESSEL_STATE); } catch { /* egal */ }
  }

  cacheJetztSchreiben() {
    if (!this.#speicher || !this.server || this.ausCache || this.#cacheGesperrt) return;
    const schreibe = (state) => this.#speicher.setItem(SCHLUESSEL_STATE, JSON.stringify(state));
    try {
      schreibe(this.server);
    } catch {
      // Speicher voll: nur die jüngsten Einträge behalten (reicht für «Heute» und die Warnungen).
      try {
        const juengste = (liste, n) => liste.slice().sort((a, b) => (a.zeit < b.zeit ? 1 : -1)).slice(0, n);
        schreibe({ ...this.server, messungen: juengste(this.server.messungen, 500), oelwechsel: juengste(this.server.oelwechsel, 200) });
      } catch {
        try { this.#speicher.removeItem(SCHLUESSEL_STATE); } catch { /* egal */ }
      }
    }
  }

  // ---------------------------------------------------------- Server-Stand

  #setzeServer(state) {
    this.server = state;
    this.ausCache = false;
    this.#planeCache();
  }

  /**
   * Holt /api/state. Laufen mehrere Aufrufe gleichzeitig, wird nach dem laufenden genau einmal neu geladen.
   * @returns {Promise<boolean>} true bei Erfolg
   */
  ladeState() {
    if (this.#laedt) {
      this.#nochmalLaden = true;
      return this.#laedt;
    }
    this.#laedt = (async () => {
      let ok = false;
      let aelter = 0;
      try {
        do {
          this.#nochmalLaden = false;
          const state = await this.#api.state();
          if (!istState(state)) throw fehlerMitText('Der Server hat unerwartete Daten geliefert.');
          // Wettlauf: Während die Anfrage unterwegs war, kam über den Ereignis-Kanal schon eine neuere
          // Änderung an. Die ältere Antwort darf sie nicht wieder überschreiben -> einmal neu holen.
          // (Bleibt die Revision auch dann kleiner, wurde der Server zurückgesetzt: dann gilt sein Stand.)
          if (this.server && !this.ausCache && state.rev < this.server.rev && aelter < 1) {
            aelter += 1;
            this.#nochmalLaden = true;
            continue;
          }
          // Unverändert (gleiche Revision)? Dann denselben Stand behalten – so zeichnet die Oberfläche
          // beim regelmässigen Auffrischen nichts neu und kein Antippen geht verloren.
          if (!this.#istUnveraendert(state)) this.#setzeServer(state);
          this.#setzeOnline(true);
          this.#merkeAbgleich();
          ok = true;
          this.#melde();
        } while (this.#nochmalLaden);
      } catch (e) {
        ok = false;
        if (e?.netzwerk || (e?.status ?? 0) >= 500) this.#setzeOnline(false);
        this.#melde();
      } finally {
        this.#laedt = null;
      }
      if (ok) this.sendeAusstehende();
      return ok;
    })();
    return this.#laedt;
  }

  /**
   * Entspricht ein frisch geladener Stand dem vorhandenen? Jede Änderung auf dem Server erhöht die
   * Revision; Einstellungen und Server-Angaben werden zusätzlich verglichen, weil sie sich bei einem
   * Neustart des Servers (andere Umgebungsvariablen) ohne neue Revision ändern können.
   */
  #istUnveraendert(state) {
    const alt = this.server;
    if (!alt || this.ausCache || alt.rev !== state.rev) return false;
    return alt.messungen.length === state.messungen.length &&
      alt.oelwechsel.length === state.oelwechsel.length &&
      JSON.stringify(alt.einstellungen) === JSON.stringify(state.einstellungen) &&
      JSON.stringify(alt.fritteusen) === JSON.stringify(state.fritteusen) &&
      JSON.stringify(alt.server ?? null) === JSON.stringify(state.server ?? null);
  }

  /** Übernimmt das Ergebnis einer eigenen Änderung, falls es nicht schon über SSE angekommen ist. */
  #uebernehme(rev, aenderung) {
    if (!this.server) return;
    if (typeof rev === 'number' && rev <= this.server.rev) return; // schon enthalten
    const neu = wendeInhaltAn(this.server, aenderung);
    if (!neu) return;
    if (typeof rev === 'number' && rev === this.server.rev + 1) neu.rev = rev;
    this.#setzeServer(neu);
  }

  // ---------------------------------------------------------- Ereignisse (SSE)

  verbindeEreignisse() {
    this.trenneEreignisse();
    if (typeof this.#api.oeffneEreignisse !== 'function') return;
    this.#ereignisse = this.#api.oeffneEreignisse({
      aufBereit: (daten) => {
        this.ereignisseOffen = true;
        this.#setzeOnline(true);
        // Nach jedem (Wieder-)Verbinden neu laden – ausser der Stand ist nachweislich aktuell.
        // (Ein neu gestarteter Server kann bei gleicher Nummer andere Daten haben: Instanz vergleichen.)
        const andereInstanz = !!daten?.instanz && daten.instanz !== this.server?.server?.instanz;
        if (!this.server || this.ausCache || andereInstanz || typeof daten?.rev !== 'number' || daten.rev !== this.server.rev) {
          this.ladeState();
        } else {
          this.#merkeAbgleich();
          this.sendeAusstehende();
        }
        this.#melde();
      },
      aufAenderung: (ereignis) => {
        if (!this.server || this.ausCache) { this.ladeState(); return; }
        const { state, neuLaden } = wendeEreignisAn(this.server, ereignis);
        if (neuLaden) { this.ladeState(); return; }
        this.#merkeAbgleich(); // der Ereignis-Kanal lebt
        if (state !== this.server) {
          this.#setzeServer(state);
          this.#melde();
        }
      },
      aufFehler: () => {
        this.ereignisseOffen = false;
        this.#pruefeErreichbar();
      },
    });
  }

  /**
   * Der Ereignis-Kanal meldet einen Fehler: Ist nur der Kanal gestört (dann hilft das regelmässige
   * Neuladen) oder ist der Server gar nicht erreichbar (dann «offline» anzeigen)?
   */
  async #pruefeErreichbar() {
    if (this.#erreichbarLaeuft) return;
    this.#erreichbarLaeuft = true;
    let erreichbar = false;
    try {
      if (typeof this.#api.gesund === 'function') {
        await this.#api.gesund();
        erreichbar = true;
      }
    } catch (e) {
      erreichbar = !e?.netzwerk && (e?.status ?? 0) > 0 && (e?.status ?? 0) < 500;
    } finally {
      this.#erreichbarLaeuft = false;
    }
    if (this.ereignisseOffen) return; // inzwischen wieder verbunden
    if (this.#setzeOnline(erreichbar)) this.#melde();
  }

  trenneEreignisse() {
    if (this.#ereignisse) {
      try { this.#ereignisse.schliessen(); } catch { /* egal */ }
    }
    this.#ereignisse = null;
    this.ereignisseOffen = false;
  }

  /** Lädt den Stand, öffnet den Ereignis-Kanal und startet die regelmässigen Wiederholversuche. */
  async starte() {
    const ok = await this.ladeState();
    this.verbindeEreignisse();
    this.stoppe(true);
    this.#takt = setInterval(() => this.pruefeVerbindung(), this.#wiederholenMs);
    this.#takt.unref?.();
    return ok;
  }

  stoppe(nurTakt = false) {
    if (this.#takt) clearInterval(this.#takt);
    this.#takt = null;
    if (!nurTakt) this.trenneEreignisse();
  }

  /** Der Browser meldet, dass das Gerät keine Netzverbindung mehr hat. */
  meldeOffline() {
    if (this.#setzeOnline(false)) this.#melde();
  }

  /**
   * Holt den Stand in jedem Fall neu (z.B. wenn die App wieder sichtbar wird) und öffnet den
   * Ereignis-Kanal wieder, falls der Browser ihn endgültig geschlossen hat.
   * @returns {Promise<boolean>} true bei Erfolg
   */
  async auffrischen() {
    const ok = await this.ladeState();
    // Der Browser gibt einen endgültig geschlossenen Ereignis-Kanal nicht von selbst wieder auf.
    if (ok && !this.ereignisseOffen && (!this.#ereignisse || this.#ereignisse.geschlossen?.())) {
      this.verbindeEreignisse();
    }
    return ok;
  }

  /**
   * Regelmässig und bei «wieder online»: Ausstehendes senden; ohne offenen Ereignis-Kanal neu laden.
   * Sicherheitsnetz: Ein Ereignis-Kanal kann unbemerkt tot sein (WLAN-Wechsel, Handy war im
   * Ruhezustand) – der Browser meldet das oft erst nach Minuten. Kam längere Zeit kein Lebenszeichen,
   * wird der Stand deshalb trotz «offenem» Kanal neu geladen.
   */
  async pruefeVerbindung() {
    const langeStill = this.#abgleichMs > 0 && this.#jetzt().getTime() - this.#letzterAbgleich > this.#abgleichMs;
    if (!this.ereignisseOffen || !this.online || langeStill) return this.auffrischen();
    await this.sendeAusstehende();
    return true;
  }

  // ---------------------------------------------------------- Erfassen (optimistisch, offline-sicher)

  #erfasse(art, daten) {
    const lokal = lokalerEintrag(art, daten, this.state.einstellungen, this.#jetzt());
    this.outbox = this.outbox.concat([{ art, daten, lokal, versuche: 0 }]);
    this.#schreibeOutbox();
    this.#melde();
    this.sendeAusstehende();
    return lokal;
  }

  /** @returns {object} die Messung, wie sie sofort angezeigt wird */
  erfasseMessung(daten) { return this.#erfasse('messung', daten); }

  erfasseOelwechsel(daten) { return this.#erfasse('oelwechsel', daten); }

  /** Überträgt die Outbox der Reihe nach. Bricht beim ersten Verbindungsproblem ab (später erneut). */
  sendeAusstehende() {
    if (this.#sendeLauf) {
      // Läuft schon: danach noch einmal nachsehen; wer wartet, wartet auf denselben Lauf.
      this.#nochmalSenden = true;
      return this.#sendeLauf;
    }
    this.#sendeLauf = this.#sende();
    return this.#sendeLauf;
  }

  async #sende() {
    // Erst nach der Rückgabe des Versprechens beginnen: Sonst könnte ein Lauf ohne Wartepunkt
    // (leere Outbox) schon beendet sein, bevor sendeAusstehende() ihn sich gemerkt hat.
    await null;
    try {
      do {
        this.#nochmalSenden = false;
        while (this.outbox.length) {
          const eintrag = this.outbox[0];
          let antwort;
          try {
            antwort = eintrag.art === 'messung'
              ? await this.#api.messungAnlegen(eintrag.daten)
              : await this.#api.oelwechselAnlegen(eintrag.daten);
          } catch (e) {
            const entscheid = outboxEntscheid(e);
            if (entscheid === 'verwerfen') {
              this.#entferneAusOutbox(eintrag.daten.id);
              this.dispatchEvent(new CustomEvent('verworfen', {
                detail: { art: eintrag.art, daten: eintrag.daten, text: e?.message || 'Der Server hat den Eintrag abgelehnt.' },
              }));
              this.#melde();
              continue;
            }
            eintrag.versuche = (eintrag.versuche || 0) + 1;
            if (e?.netzwerk || (e?.status ?? 0) >= 500) this.#setzeOnline(false);
            this.#melde();
            return; // später erneut versuchen
          }
          this.#setzeOnline(true);
          const satz = eintrag.art === 'messung' ? antwort?.messung : antwort?.oelwechsel;
          // Reihenfolge: erst in den Server-Stand übernehmen, dann aus der Outbox nehmen – so
          // verschwindet der Eintrag nie kurz aus der Anzeige.
          if (satz && satz.id) {
            if (this.server && typeof antwort.rev === 'number' && antwort.rev <= this.server.rev) {
              // schon über SSE angekommen
            } else if (this.server) {
              const neu = wendeInhaltAn(this.server, { typ: eintrag.art, aktion: 'upsert', daten: satz });
              if (typeof antwort.rev === 'number' && antwort.rev === this.server.rev + 1) neu.rev = antwort.rev;
              this.#setzeServer(neu);
            }
          }
          this.#entferneAusOutbox(eintrag.daten.id);
          this.#melde();
        }
      } while (this.#nochmalSenden);
    } finally {
      this.#sendeLauf = null;
    }
  }

  #entferneAusOutbox(id) {
    this.outbox = this.outbox.filter((e) => e.daten.id !== id);
    this.#schreibeOutbox();
  }

  // ---------------------------------------------------------- Änderungen, die eine Verbindung brauchen

  async #mitVerbindung(aufruf) {
    try {
      const antwort = await aufruf();
      this.#setzeOnline(true);
      return antwort;
    } catch (e) {
      if (e?.netzwerk) {
        this.#setzeOnline(false);
        this.#melde();
        throw fehlerMitText('Keine Verbindung zum Server. Diese Änderung ist nur mit Verbindung möglich.', e);
      }
      throw e;
    }
  }

  async aendereMessung(id, fritteuseId) {
    const a = await this.#mitVerbindung(() => this.#api.messungAendern(id, { fritteuseId }));
    if (a?.messung) this.#uebernehme(a.rev, { typ: 'messung', aktion: 'upsert', daten: a.messung });
    this.#melde();
    return a?.messung;
  }

  async loescheMessung(id) {
    const a = await this.#mitVerbindung(() => this.#api.messungLoeschen(id));
    this.#uebernehme(a?.rev, { typ: 'messung', aktion: 'loeschen', daten: { id } });
    this.#melde();
  }

  async loescheOelwechsel(id) {
    const a = await this.#mitVerbindung(() => this.#api.oelwechselLoeschen(id));
    this.#uebernehme(a?.rev, { typ: 'oelwechsel', aktion: 'loeschen', daten: { id } });
    this.#melde();
  }

  async speichereEinstellungen(teil) {
    const a = await this.#mitVerbindung(() => this.#api.einstellungenSpeichern(teil));
    if (a?.einstellungen) this.#uebernehme(a.rev, { typ: 'einstellungen', aktion: 'upsert', daten: a.einstellungen });
    this.#melde();
    return a?.einstellungen;
  }

  async speichereFritteusen(fritteusen) {
    const a = await this.#mitVerbindung(() => this.#api.fritteusenSpeichern(fritteusen));
    if (Array.isArray(a?.fritteusen)) this.#uebernehme(a.rev, { typ: 'fritteusen', aktion: 'upsert', daten: a.fritteusen });
    this.#melde();
    return a?.fritteusen;
  }

  async stelleWiederHer(backupText) {
    const a = await this.#mitVerbindung(() => this.#api.wiederherstellen(backupText));
    await this.ladeState();
    return a;
  }
}
