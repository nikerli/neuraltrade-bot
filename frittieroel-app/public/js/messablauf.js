// Messablauf: Welche Fritteuse ist an der Reihe, wohin gehört ein neuer Messwert, was wird gemeldet?
// Reine Entscheidungslogik ohne Browser-Abhängigkeit (unter node:test geprüft). Die Oberfläche
// (app.js) ruft diese Funktionen auf und kümmert sich um Dialoge, Töne und das Speichern.

import {
  fritteusenStatus, naechsteOffene, istUeberschritten, formatWert, runde1,
  TPM_MIN, TPM_MAX, TEMP_MIN, TEMP_MAX,
} from './shared/status.js';
import { tagKey, formatDatum, fuerDatetimeLocal } from './shared/zeit.js';

/**
 * Fritteuse «an der Reihe»: die von Hand gewählte (sofern sie aktiv ist), sonst die nächste offene.
 * Mit zeiger wird ab der Fritteuse NACH der zuletzt gemessenen gesucht (umlaufend).
 * @returns {string|null} id oder null, wenn alle gemessen sind und keine gewählt wurde
 */
export function anDerReihe(statusListe, { handwahl = null, zeiger = null } = {}) {
  if (handwahl != null && statusListe.some((s) => s.fritteuse.id === handwahl)) return handwahl;
  return naechsteOffene(statusListe, zeiger);
}

/** Quelle einer automatisch übernommenen Messung. */
export function quelleFuer(istSimulator) {
  return istSimulator ? 'simulator' : 'bluetooth';
}

/**
 * Baut den Datensatz für POST /api/messungen aus einem Messwert des Geräts.
 * @param {object} p
 * @param {string} p.id
 * @param {string} p.fritteuseId
 * @param {{tpm:number, temp:number|null, erkennung?:string, zeit:Date}} p.wert
 * @param {'bluetooth'|'simulator'|'manuell'} p.quelle
 * @param {string|null} [p.geraeteName]
 * @param {string} [p.visum]
 */
export function baueMessung({ id, fritteuseId, wert, quelle, geraeteName = null, visum = '' }) {
  const zeit = wert.zeit instanceof Date ? wert.zeit : new Date(wert.zeit);
  const messung = {
    id,
    fritteuseId,
    zeit: zeit.toISOString(),
    tpm: runde1(wert.tpm),
    temp: wert.temp == null || wert.temp === '' ? null : runde1(wert.temp),
    quelle,
  };
  if (wert.erkennung) messung.erkennung = String(wert.erkennung).slice(0, 20);
  if (geraeteName && quelle !== 'manuell') messung.geraet = String(geraeteName).slice(0, 60);
  const v = String(visum || '').trim().slice(0, 12);
  if (v) messung.visum = v;
  return messung;
}

/** Baut den Datensatz für POST /api/oelwechsel. */
export function baueOelwechsel({ id, fritteuseId, zeit, visum = '', bemerkung = '' }) {
  const z = zeit instanceof Date ? zeit : new Date(zeit);
  const oelwechsel = { id, fritteuseId, zeit: z.toISOString() };
  const v = String(visum || '').trim().slice(0, 12);
  const b = String(bemerkung || '').trim().slice(0, 200);
  if (v) oelwechsel.visum = v;
  if (b) oelwechsel.bemerkung = b;
  return oelwechsel;
}

/** '18.5 % TPM · 172.0 °C' (ohne Temperatur: '18.5 % TPM'). */
export function werteText(tpm, temp) {
  const t = `${formatWert(tpm)} % TPM`;
  return temp == null ? t : `${t} · ${formatWert(temp)} °C`;
}

/** Text der Erfolgsmeldung nach dem Speichern. */
export function meldungGespeichert(fritteuseName, messung) {
  return `${fritteuseName} gespeichert: ${werteText(messung.tpm, messung.temp)}`;
}

/** 'Fritteuse 2: 26.5 % TPM – Grenzwert 24.0 % überschritten' */
export function alarmText(fritteuseName, messung) {
  return `${fritteuseName}: ${formatWert(messung.tpm)} % TPM – Grenzwert ${formatWert(messung.grenzwert)} % überschritten`;
}

/** Text des roten Hinweises in der Karte: '26.5 % TPM am 01.12.2026 – Grenzwert 24.0 % überschritten' */
export function warnungText(messung, zeitzone) {
  return `${formatWert(messung.tpm)} % TPM am ${formatDatum(messung.zeit, zeitzone)} – Grenzwert ${formatWert(messung.grenzwert)} % überschritten`;
}

/** Sofort-Beurteilung mit dem lokal bekannten Grenzwert (das Ergebnis des Servers ersetzt sie). */
export function lokalUeberschritten(tpm, einstellungen) {
  return istUeberschritten(runde1(tpm), Number(einstellungen?.grenzwert));
}

/** Fortschritt des heutigen Tages. */
export function fortschritt(statusListe) {
  const gesamt = statusListe.length;
  const erledigt = statusListe.filter((s) => s.erledigt).length;
  return {
    gesamt,
    erledigt,
    alle: gesamt > 0 && erledigt === gesamt,
    text: gesamt > 0 && erledigt === gesamt
      ? 'Alle Fritteusen sind heute gemessen'
      : `Heute: ${erledigt} von ${gesamt} gemessen`,
  };
}

/**
 * Wandelt den Wert eines Feldes <input type="datetime-local"> (Minuten-Genauigkeit, Ortszeit des
 * Geräts) in einen Zeitpunkt um.
 *   - Ist die laufende Minute gewählt (Normalfall «jetzt»), gilt der genaue aktuelle Zeitpunkt.
 *   - endeDerMinute: Eine frühere Minute zählt bis zu ihrem Ende. So liegt ein Ölwechsel, der in
 *     derselben Minute wie die auslösende Messung erfasst wird, sicher NACH dieser Messung und
 *     hebt die Warnung auf.
 * @returns {{zeit: Date} | {fehler: string}}
 */
export function zeitAusEingabe(eingabe, jetzt = new Date(), { endeDerMinute = false } = {}) {
  const text = String(eingabe || '').slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return { fehler: 'Bitte Datum und Uhrzeit angeben.' };
  if (text === fuerDatetimeLocal(jetzt)) return { zeit: new Date(jetzt.getTime()) };
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) return { fehler: 'Bitte Datum und Uhrzeit angeben.' };
  if (endeDerMinute) d.setSeconds(59, 0);
  if (d.getTime() > jetzt.getTime()) return { fehler: 'Der Zeitpunkt darf nicht in der Zukunft liegen.' };
  if (d.getFullYear() < 2020) return { fehler: 'Der Zeitpunkt liegt zu weit zurück.' };
  return { zeit: d };
}

/**
 * Prüft die Eingaben einer von Hand erfassten Messung.
 * @returns {{tpm: number, temp: number|null} | {fehler: string}}
 */
export function pruefeHandwerte(tpmText, tempText) {
  const zahl = (t) => Number(String(t ?? '').trim().replace(',', '.'));
  const tpmLeer = String(tpmText ?? '').trim() === '';
  const tpm = zahl(tpmText);
  if (tpmLeer || !Number.isFinite(tpm) || tpm < TPM_MIN || tpm > TPM_MAX) {
    return { fehler: `Bitte einen TPM-Wert zwischen ${TPM_MIN} und ${TPM_MAX} % eingeben.` };
  }
  const tempLeer = String(tempText ?? '').trim() === '';
  if (tempLeer) return { tpm: runde1(tpm), temp: null };
  const temp = zahl(tempText);
  if (!Number.isFinite(temp) || temp < TEMP_MIN || temp > TEMP_MAX) {
    return { fehler: `Die Temperatur muss zwischen ${TEMP_MIN} und ${TEMP_MAX} °C liegen (oder leer bleiben).` };
  }
  return { tpm: runde1(tpm), temp: runde1(temp) };
}

// ---------------------------------------------------------------- Kanalzuordnung

/** Zwei Zuordnungen gelten als gleich, wenn sie dieselben Kanäle für TPM und Temperatur nennen. */
export function gleicheZuordnung(a, b) {
  const leer = (z) => !z || !z.tpm || !z.temp;
  if (leer(a) || leer(b)) return leer(a) && leer(b);
  return a.tpm === b.tpm && a.temp === b.temp;
}

/**
 * Muss die Zuordnung nach einer gespeicherten Messung einmal mit der Geräteanzeige verglichen werden?
 * Ja, solange sie nur automatisch erkannt und noch nicht bestätigt ist – und nur für Werte vom Gerät.
 */
export function pruefungNoetig(zuordnung, quelle) {
  if (quelle === 'manuell') return false;
  return !!zuordnung && !zuordnung.bestaetigt;
}

/** 'TPM = …, Temperatur = … (automatisch erkannt)' für die Einstellungen. */
export function zuordnungText(zuordnung) {
  if (!zuordnung || !zuordnung.tpm || !zuordnung.temp) return 'Noch nicht zugeordnet – wird bei der ersten Messung automatisch erkannt.';
  return `TPM = ${zuordnung.tpm}, Temperatur = ${zuordnung.temp} (${zuordnung.bestaetigt ? 'bestätigt' : 'automatisch erkannt'})`;
}

// Status «kein Messwert» und Kanäle/Namen, die nie ein Messwert sind (wie in ble/testo-protokoll.js
// und ble/kanal-zuordnung.js – hier wiederholt, weil dieses Modul ohne die Bluetooth-Schicht testbar bleibt).
const STATUS_KEIN_WERT = 0x0800;
const KEIN_MESSKANAL = new Set([0x26, 0x27, 0x31]);
const KEIN_MESSNAME = /(batt|akku|rssi|signal|limit|alarm|grenz|ambient|intern|board|device|hold)/i;

/**
 * Sicherheitsnetz: Sendet das Messgerät offensichtlich Messwerte, während die gespeicherte
 * Kanalzuordnung Kanäle nennt, die dieses Gerät gar nicht meldet? Dann käme still nie eine Messung an.
 *
 * true nur, wenn
 *   - keiner der beiden zugeordneten Kanäle seit dem Start je gemeldet wurde UND
 *   - gerade frische, gültige Werte im TPM-Bereich und im Temperaturbereich auf anderen Kanälen ankommen.
 *
 * @param {Array<{schluessel:string, name?:string, id?:number|null, wert:number, status?:number, t:number}>} letzteWerte
 *        geraet.letzteWerte()
 * @param {{tpm:string, temp:string}|null} zuordnung  Zuordnung, mit der das Messgerät gerade arbeitet
 * @param {number} jetzt     Zeit in ms
 * @param {number} [frischMs]
 */
export function zuordnungVerfehlt(letzteWerte, zuordnung, jetzt, frischMs = 4000) {
  if (!zuordnung || !zuordnung.tpm || !zuordnung.temp) return false;
  const alle = Array.isArray(letzteWerte) ? letzteWerte : [];
  if (alle.some((w) => w.schluessel === zuordnung.tpm || w.schluessel === zuordnung.temp)) return false;
  const frisch = alle.filter((w) =>
    jetzt - w.t <= frischMs &&
    Number.isFinite(w.wert) &&
    w.status !== STATUS_KEIN_WERT &&
    !(w.id != null && KEIN_MESSKANAL.has(w.id)) &&
    !(w.id == null && KEIN_MESSNAME.test(String(w.name ?? w.schluessel))));
  const tpm = frisch.filter((w) => w.wert >= TPM_MIN && w.wert <= TPM_MAX);
  const temp = frisch.filter((w) => w.wert >= TEMP_MIN && w.wert <= TEMP_MAX);
  return tpm.length >= 1 && temp.length >= 1 &&
    new Set([...tpm, ...temp].map((w) => w.schluessel)).size >= 2;
}

// ---------------------------------------------------------------- Ablauf

/**
 * Merkt sich die Handwahl und die zuletzt gemessene Fritteuse.
 * Beides gilt nur für den laufenden Tag (Betriebs-Zeitzone) und wird nicht gespeichert.
 */
export class Messablauf {
  #tag = null;

  /** @param {{jetzt?: () => Date}} [opt] */
  constructor({ jetzt = () => new Date() } = {}) {
    this.jetzt = jetzt;
    this.handwahl = null; // von Hand gewählte Fritteuse
    this.zeiger = null;   // zuletzt gemessene Fritteuse (ab der nächsten wird weitergesucht)
  }

  #pruefeTag(state) {
    const tag = tagKey(this.jetzt(), state.einstellungen?.zeitzone);
    if (tag !== this.#tag) {
      this.#tag = tag;
      this.handwahl = null;
      this.zeiger = null;
    }
  }

  statusListe(state) {
    return fritteusenStatus(state, this.jetzt());
  }

  /** id der Fritteuse an der Reihe oder null. */
  aktuelle(state) {
    this.#pruefeTag(state);
    return anDerReihe(this.statusListe(state), this);
  }

  /** Der Benutzer tippt eine Fritteuse an. */
  waehle(state, fritteuseId) {
    this.#pruefeTag(state);
    this.handwahl = fritteuseId;
  }

  /**
   * Wohin gehört ein neuer Messwert?
   * @returns {{aktion: 'speichern', fritteuseId: string} | {aktion: 'zuordnen'}}
   */
  entscheide(state) {
    const fritteuseId = this.aktuelle(state);
    return fritteuseId == null ? { aktion: 'zuordnen' } : { aktion: 'speichern', fritteuseId };
  }

  /** Nach dem Speichern: Handwahl aufheben, ab der gemessenen Fritteuse weitersuchen. */
  nachMessung(state, fritteuseId) {
    this.#pruefeTag(state);
    this.handwahl = null;
    this.zeiger = fritteuseId;
  }
}
