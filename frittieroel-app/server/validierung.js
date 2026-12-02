// Prüfung und Bereinigung aller Eingaben (HTTP-Bodies und Backup-Dateien).
// Reine Funktionen ohne Dateizugriff; ungültige Eingaben lösen einen ApiFehler(400) aus.

import { ApiFehler, istObjekt } from './fehler.js';
import {
  istUeberschritten, runde1,
  GRENZWERT_MIN, GRENZWERT_MAX, STANDARD_GRENZWERT, TPM_MIN, TPM_MAX, TEMP_MIN, TEMP_MAX,
} from '../public/js/shared/status.js';
import { istTagKey, istGueltigeZeitzone, STANDARD_ZEITZONE } from '../public/js/shared/zeit.js';

export const QUELLEN = Object.freeze(['bluetooth', 'manuell', 'simulator']);

export const MAX_LAENGE = Object.freeze({
  visum: 12, bemerkung: 200, geraet: 60, erkennung: 20,
  fritteuseName: 40, betriebName: 100, betriebAdresse: 200, adressZeilen: 4,
  kanal: 200, kanalArt: 40,
});
export const MAX_FRITTEUSEN = 20;          // pro Liste, die der Benutzer verwaltet
export const MAX_FRITTEUSEN_GESAMT = 100;  // inkl. deaktivierter Fritteusen mit alten Einträgen
export const MAX_MESSUNGEN = 200000;
export const MAX_OELWECHSEL = 50000;

export const FRUEHESTE_ZEIT_MS = Date.UTC(2020, 0, 1);
export const ZUKUNFT_TOLERANZ_MS = 10 * 60 * 1000;

const EINTRAG_ID = /^[A-Za-z0-9_-]{8,64}$/;
const FRITTEUSE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const istEintragId = (wert) => typeof wert === 'string' && EINTRAG_ID.test(wert);
export const istFritteuseId = (wert) => typeof wert === 'string' && FRITTEUSE_ID.test(wert);

const fehler = (text) => new ApiFehler(400, text);

// ---------------------------------------------------------------------------------------------
// Texte

// Die Zeichenklassen werden aus Codepunkten gebaut, damit im Quelltext keine unsichtbaren Zeichen stehen.
const hex = (code) => `\\u{${code.toString(16)}}`;
const zeichenklasse = (...teile) => teile.map((t) => (Array.isArray(t) ? `${hex(t[0])}-${hex(t[1])}` : hex(t))).join('');

// Leerraum aller Art wird zu einem normalen Leerzeichen.
const LEERRAUM = new RegExp(`[${zeichenklasse(0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0xa0, 0x1680, [0x2000, 0x200a], 0x2028, 0x2029, 0x202f, 0x205f, 0x3000)}]`, 'gu');
// Steuerzeichen sowie unsichtbare Format-/Richtungszeichen werden entfernt.
const UNSICHTBAR = new RegExp(`[${zeichenklasse([0x00, 0x1f], [0x7f, 0x9f], 0xad, [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x206f], [0xfdd0, 0xfdef], 0xfeff, [0xfff9, 0xfffb], 0xfffe, 0xffff)}]`, 'gu');
const ZEILENENDE = new RegExp(`\\r\\n|[${zeichenklasse(0x0a, 0x0d, 0x85, 0x2028, 0x2029)}]`, 'u');

function einzeilig(text) {
  return text.replace(LEERRAUM, ' ').replace(UNSICHTBAR, '').replace(/ {2,}/g, ' ').trim();
}

/** Entfernt Steuerzeichen, vereinheitlicht Leerraum und schneidet Ränder ab. */
export function bereinigeText(wert, { zeilen = false } = {}) {
  let text = String(wert).toWellFormed().normalize('NFC');
  if (zeilen) return text.split(ZEILENENDE).map(einzeilig).filter(Boolean).join('\n');
  text = einzeilig(text);
  return text;
}

const laenge = (text) => Array.from(text).length;

/**
 * Liest ein Textfeld aus einem Objekt.
 * @returns {string|undefined} bereinigter Text; undefined, wenn das Feld fehlt (oder null ist)
 */
function textFeld(objekt, feld, { max, bezeichnung, pflicht = false, abschneiden = false, zeilen = false }) {
  const roh = objekt[feld];
  if (roh === undefined || roh === null) {
    if (pflicht) throw fehler(`${bezeichnung} fehlt.`);
    return undefined;
  }
  if (typeof roh !== 'string') throw fehler(`${bezeichnung} muss ein Text sein.`);
  if (roh.length > 20000) throw fehler(`${bezeichnung} ist zu lang.`);
  let text = bereinigeText(roh, { zeilen });
  if (laenge(text) > max) {
    if (!abschneiden) throw fehler(`${bezeichnung} darf höchstens ${max} Zeichen lang sein.`);
    text = Array.from(text).slice(0, max).join('').trim();
  }
  if (pflicht && text === '') throw fehler(`${bezeichnung} fehlt.`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// Zeitpunkte

const ISO_MUSTER = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Liest einen ISO-8601-Zeitpunkt MIT Zeitzonenangabe (Z oder ±hh:mm).
 * @returns {number|null} Millisekunden seit 1970 oder null, wenn ungültig
 */
export function leseIsoZeit(wert) {
  if (typeof wert !== 'string' || wert.length > 40) return null;
  const m = ISO_MUSTER.exec(wert);
  if (!m) return null;
  const [, jahr, monat, tag, stunde, minute, sekunde = '0', bruch = '', zone] = m;
  if (!istTagKey(`${jahr}-${monat}-${tag}`) || +jahr < 1970 || +stunde > 23 || +minute > 59 || +sekunde > 59) return null;
  let versatzMin = 0;
  if (zone !== 'Z') {
    const zh = Number(zone.slice(1, 3));
    const zm = Number(zone.slice(4, 6));
    if (zh > 14 || zm > 59) return null;
    versatzMin = (zone[0] === '-' ? -1 : 1) * (zh * 60 + zm);
  }
  const ms = Date.UTC(+jahr, +monat - 1, +tag, +stunde, +minute, +sekunde, Number((bruch + '000').slice(0, 3)))
    - versatzMin * 60000;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Prüft einen Zeitpunkt und gibt ihn normalisiert als ISO-String in UTC zurück.
 * @param {number} jetztMs  aktuelle Zeit; null = keine Zukunftsprüfung (gespeicherte Daten)
 * @param {object} [opt]
 * @param {boolean} [opt.begrenzen]  Zeitpunkte in der Zukunft auf die Server-Zeit setzen statt ablehnen.
 *   So geht keine Messung verloren, nur weil die Uhr eines Handys vorgeht.
 */
export function pruefeZeit(wert, jetztMs, bezeichnung = 'Der Zeitpunkt', { begrenzen = false } = {}) {
  const ms = leseIsoZeit(wert);
  if (ms === null) {
    throw fehler(`${bezeichnung} ist ungültig (erwartet: ISO-Format mit Zeitzone, z.B. 2026-12-01T07:14:00.000Z).`);
  }
  if (ms < FRUEHESTE_ZEIT_MS) throw fehler(`${bezeichnung} liegt vor dem 01.01.2020.`);
  if (jetztMs !== null && begrenzen && ms > jetztMs) return new Date(jetztMs).toISOString();
  if (jetztMs !== null && ms > jetztMs + ZUKUNFT_TOLERANZ_MS) throw fehler(`${bezeichnung} liegt in der Zukunft.`);
  return new Date(ms).toISOString();
}

// ---------------------------------------------------------------------------------------------
// Zahlen und Kennungen

function pruefeZahl(wert, min, max, bezeichnung, einheit) {
  if (typeof wert !== 'number' || !Number.isFinite(wert)) throw fehler(`${bezeichnung} muss eine Zahl sein.`);
  const gerundet = runde1(wert);
  if (gerundet < min || gerundet > max) {
    throw fehler(`${bezeichnung} muss zwischen ${min} und ${max} ${einheit} liegen.`);
  }
  return gerundet === 0 ? 0 : gerundet; // kein "-0"
}

function pruefeEintragId(wert) {
  if (!istEintragId(wert)) {
    throw fehler('Die Kennung (id) ist ungültig: 8 bis 64 Zeichen aus A–Z, a–z, 0–9, «_» und «-».');
  }
  return wert;
}

function pruefeFritteuseIdForm(wert) {
  if (wert === undefined || wert === null || wert === '') throw fehler('Die Fritteuse fehlt.');
  if (!istFritteuseId(wert)) throw fehler('Unbekannte Fritteuse.');
  return wert;
}

function optionaleTexte(ziel, quelle, felder) {
  for (const [feld, optionen] of felder) {
    const text = textFeld(quelle, feld, optionen);
    if (text) ziel[feld] = text;
  }
}

const VISUM = ['visum', { max: MAX_LAENGE.visum, bezeichnung: 'Das Visum' }];
const BEMERKUNG = ['bemerkung', { max: MAX_LAENGE.bemerkung, bezeichnung: 'Die Bemerkung' }];
// Gerätename und Erkennungsart kommen vom Messgerät, nicht vom Benutzer: lieber kürzen als eine
// Messung deswegen ablehnen.
const GERAET = ['geraet', { max: MAX_LAENGE.geraet, bezeichnung: 'Der Gerätename', abschneiden: true }];
const ERKENNUNG = ['erkennung', { max: MAX_LAENGE.erkennung, bezeichnung: 'Die Erkennungsart', abschneiden: true }];

// ---------------------------------------------------------------------------------------------
// Eingaben der API

/** Body von POST /api/messungen → geprüfte Felder (ohne grenzwert/ueberschritten/erstelltAm). */
export function pruefeMessungEingabe(body, jetztMs = Date.now()) {
  const id = pruefeEintragId(body.id);
  const fritteuseId = pruefeFritteuseIdForm(body.fritteuseId);
  const zeit = pruefeZeit(body.zeit, jetztMs, 'Der Zeitpunkt der Messung', { begrenzen: true });
  if (!QUELLEN.includes(body.quelle)) {
    throw fehler('Die Quelle muss «bluetooth», «manuell» oder «simulator» sein.');
  }
  const tpm = pruefeZahl(body.tpm, TPM_MIN, TPM_MAX, 'Der TPM-Wert', '%');
  let temp = null;
  if (body.temp === undefined || body.temp === null) {
    if (body.quelle !== 'manuell') throw fehler('Die Temperatur fehlt.');
  } else {
    temp = pruefeZahl(body.temp, TEMP_MIN, TEMP_MAX, 'Die Temperatur', '°C');
  }
  const messung = { id, fritteuseId, zeit, tpm, temp, quelle: body.quelle };
  optionaleTexte(messung, body, [ERKENNUNG, GERAET, VISUM]);
  return messung;
}

/** Body von PATCH /api/messungen/:id */
export function pruefeMessungAenderung(body) {
  return { fritteuseId: pruefeFritteuseIdForm(body.fritteuseId) };
}

/** Body von POST /api/oelwechsel */
export function pruefeOelwechselEingabe(body, jetztMs = Date.now()) {
  const oelwechsel = {
    id: pruefeEintragId(body.id),
    fritteuseId: pruefeFritteuseIdForm(body.fritteuseId),
    zeit: pruefeZeit(body.zeit, jetztMs, 'Der Zeitpunkt des Ölwechsels', { begrenzen: true }),
  };
  if (body.test === true) oelwechsel.test = true; // im Demo-Modus erfasst: zählt nicht, wird nicht exportiert
  optionaleTexte(oelwechsel, body, [VISUM, BEMERKUNG]);
  return oelwechsel;
}

function pruefeGrenzwert(wert) {
  return pruefeZahl(wert, GRENZWERT_MIN, GRENZWERT_MAX, 'Der Grenzwert', '%');
}

function pruefeKanalzuordnung(wert) {
  if (wert === null) return null;
  if (!istObjekt(wert)) throw fehler('Die Kanalzuordnung ist ungültig.');
  // Die Schlüssel stammen vom Messgerät und werden nur verglichen – deshalb unverändert übernehmen.
  for (const feld of ['tpm', 'temp']) {
    if (typeof wert[feld] !== 'string' || wert[feld].length < 1 || wert[feld].length > MAX_LAENGE.kanal) {
      throw fehler('Die Kanalzuordnung ist ungültig (tpm und temp müssen Kanal-Bezeichnungen sein).');
    }
  }
  if (wert.tpm === wert.temp) throw fehler('TPM und Temperatur müssen unterschiedliche Kanäle sein.');
  if (wert.bestaetigt !== undefined && typeof wert.bestaetigt !== 'boolean') {
    throw fehler('Die Kanalzuordnung ist ungültig (bestaetigt muss true oder false sein).');
  }
  const zuordnung = { tpm: wert.tpm, temp: wert.temp, bestaetigt: wert.bestaetigt === true };
  const art = textFeld(wert, 'art', { max: MAX_LAENGE.kanalArt, bezeichnung: 'Die Art der Zuordnung', abschneiden: true });
  if (art) zuordnung.art = art;
  return zuordnung;
}

const BETRIEB_NAME = { max: MAX_LAENGE.betriebName, bezeichnung: 'Der Name des Betriebs' };
const BETRIEB_ADRESSE = { max: MAX_LAENGE.betriebAdresse, bezeichnung: 'Die Adresse des Betriebs', zeilen: true };

function pruefeAdresse(objekt) {
  const adresse = textFeld(objekt, 'betriebAdresse', { ...BETRIEB_ADRESSE, pflicht: false });
  if (adresse !== undefined && adresse.split('\n').length > MAX_LAENGE.adressZeilen) {
    throw fehler(`Die Adresse des Betriebs darf höchstens ${MAX_LAENGE.adressZeilen} Zeilen haben.`);
  }
  return adresse;
}

/** Body von PUT /api/einstellungen → nur die tatsächlich angegebenen, geprüften Felder. */
export function pruefeEinstellungenEingabe(body) {
  const teil = {};
  if (body.betriebName !== undefined) {
    if (typeof body.betriebName !== 'string') throw fehler('Der Name des Betriebs muss ein Text sein.');
    teil.betriebName = textFeld(body, 'betriebName', BETRIEB_NAME);
  }
  if (body.betriebAdresse !== undefined) {
    if (typeof body.betriebAdresse !== 'string') throw fehler('Die Adresse des Betriebs muss ein Text sein.');
    teil.betriebAdresse = pruefeAdresse(body);
  }
  if (body.grenzwert !== undefined) teil.grenzwert = pruefeGrenzwert(body.grenzwert);
  if (body.kanalzuordnung !== undefined) teil.kanalzuordnung = pruefeKanalzuordnung(body.kanalzuordnung);
  if (Object.keys(teil).length === 0) {
    throw fehler('Keine Änderung angegeben (erlaubt: betriebName, betriebAdresse, grenzwert, kanalzuordnung).');
  }
  return teil;
}

/** Body von PUT /api/fritteusen → [{ id?, name, aktiv? }] in Anzeigereihenfolge. */
export function pruefeFritteusenEingabe(body) {
  const liste = body.fritteusen;
  if (!Array.isArray(liste)) throw fehler('«fritteusen» muss eine Liste sein.');
  if (liste.length === 0) throw fehler('Mindestens eine Fritteuse ist nötig.');
  if (liste.length > MAX_FRITTEUSEN) throw fehler(`Höchstens ${MAX_FRITTEUSEN} Fritteusen sind möglich.`);
  return liste.map((eintrag, i) => {
    if (!istObjekt(eintrag)) throw fehler(`Fritteuse ${i + 1} ist ungültig.`);
    const name = textFeld(eintrag, 'name', {
      max: MAX_LAENGE.fritteuseName, bezeichnung: `Der Name der Fritteuse ${i + 1}`, pflicht: true,
    });
    if (eintrag.id !== undefined && eintrag.id !== null && typeof eintrag.id !== 'string') {
      throw fehler(`Fritteuse ${i + 1}: Die Kennung (id) ist ungültig.`);
    }
    if (eintrag.aktiv !== undefined && typeof eintrag.aktiv !== 'boolean') {
      throw fehler(`Fritteuse ${i + 1}: «aktiv» muss true oder false sein.`);
    }
    // Eine Kennung, die formal nicht passt, ist dem Server sicher unbekannt → neue Fritteuse.
    return { id: istFritteuseId(eintrag.id) ? eintrag.id : undefined, name, aktiv: eintrag.aktiv };
  });
}

/** Body von POST /api/login */
export function pruefeLoginEingabe(body) {
  if (typeof body.code !== 'string' || body.code.trim() === '') throw fehler('Bitte den Zugangscode eingeben.');
  if (body.code.length > 200) throw fehler('Der Zugangscode ist zu lang.');
  return body.code.trim();
}

// ---------------------------------------------------------------------------------------------
// Standardwerte

export function standardEinstellungen(zeitzone = STANDARD_ZEITZONE) {
  return {
    betriebName: '',
    betriebAdresse: '',
    grenzwert: STANDARD_GRENZWERT,
    zeitzone: istGueltigeZeitzone(zeitzone) ? zeitzone : STANDARD_ZEITZONE,
    kanalzuordnung: null,
  };
}

export function standardFritteusen() {
  return [1, 2, 3].map((n) => ({ id: `f${n}`, name: `Fritteuse ${n}`, reihenfolge: n, aktiv: true }));
}

export function standardDaten(zeitzone) {
  return {
    version: 1,
    rev: 0,
    einstellungen: standardEinstellungen(zeitzone),
    fritteusen: standardFritteusen(),
    messungen: [],
    oelwechsel: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Backup-Datei (POST /api/restore): streng prüfen, damit nie Unbrauchbares eingespielt wird.

function optionaleZeit(ziel, quelle, feld) {
  if (quelle[feld] === undefined || quelle[feld] === null) return;
  ziel[feld] = pruefeZeit(quelle[feld], null, `Das Feld «${feld}»`);
}

function geloeschtFelder(ziel, quelle) {
  if (quelle.geloescht === undefined || quelle.geloescht === false) return;
  if (quelle.geloescht !== true) throw fehler('«geloescht» muss true oder false sein.');
  ziel.geloescht = true;
  optionaleZeit(ziel, quelle, 'geloeschtAm');
}

function pruefeGespeicherteMessung(roh) {
  if (!istObjekt(roh)) throw fehler('kein Objekt.');
  const eingabe = pruefeMessungEingabe(roh, null);
  if (typeof roh.grenzwert !== 'number') throw fehler('Der Grenzwert fehlt.');
  const grenzwert = pruefeGrenzwert(roh.grenzwert);
  const messung = {
    id: eingabe.id, fritteuseId: eingabe.fritteuseId, zeit: eingabe.zeit, tpm: eingabe.tpm, temp: eingabe.temp,
    grenzwert, ueberschritten: istUeberschritten(eingabe.tpm, grenzwert), quelle: eingabe.quelle,
  };
  for (const feld of ['erkennung', 'geraet', 'visum']) if (eingabe[feld]) messung[feld] = eingabe[feld];
  messung.erstelltAm = roh.erstelltAm === undefined || roh.erstelltAm === null
    ? eingabe.zeit
    : pruefeZeit(roh.erstelltAm, null, 'Das Feld «erstelltAm»');
  optionaleZeit(messung, roh, 'geaendertAm');
  geloeschtFelder(messung, roh);
  return messung;
}

function pruefeGespeichertenOelwechsel(roh) {
  if (!istObjekt(roh)) throw fehler('kein Objekt.');
  const oelwechsel = pruefeOelwechselEingabe(roh, null);
  oelwechsel.erstelltAm = roh.erstelltAm === undefined || roh.erstelltAm === null
    ? oelwechsel.zeit
    : pruefeZeit(roh.erstelltAm, null, 'Das Feld «erstelltAm»');
  geloeschtFelder(oelwechsel, roh);
  return oelwechsel;
}

function pruefeListe(liste, art, pruefer, fritteuseIds) {
  const ids = new Set();
  return liste.map((roh, i) => {
    let eintrag;
    try {
      eintrag = pruefer(roh);
      if (ids.has(eintrag.id)) throw fehler('Die Kennung (id) kommt doppelt vor.');
      // Gelöschte Einträge dürfen auf eine inzwischen entfernte Fritteuse zeigen.
      if (!eintrag.geloescht && !fritteuseIds.has(eintrag.fritteuseId)) throw fehler('Unbekannte Fritteuse.');
    } catch (e) {
      if (e instanceof ApiFehler) throw fehler(`Backup ungültig (${art} ${i + 1}): ${e.message}`);
      throw e;
    }
    ids.add(eintrag.id);
    return eintrag;
  });
}

function pruefeGespeicherteFritteusen(liste) {
  if (liste.length === 0) throw fehler('Backup ungültig: Es ist keine Fritteuse enthalten.');
  if (liste.length > MAX_FRITTEUSEN_GESAMT) throw fehler('Backup ungültig: zu viele Fritteusen.');
  const ids = new Set();
  const fritteusen = liste.map((roh, i) => {
    if (!istObjekt(roh) || !istFritteuseId(roh.id) || ids.has(roh.id)) {
      throw fehler(`Backup ungültig (Fritteuse ${i + 1}): Die Kennung (id) fehlt, ist ungültig oder doppelt.`);
    }
    ids.add(roh.id);
    let name;
    try {
      name = textFeld(roh, 'name', { max: MAX_LAENGE.fritteuseName, bezeichnung: 'Der Name', pflicht: true });
    } catch (e) {
      throw fehler(`Backup ungültig (Fritteuse ${i + 1}): ${e.message}`);
    }
    const reihenfolge = typeof roh.reihenfolge === 'number' && Number.isFinite(roh.reihenfolge) ? roh.reihenfolge : i + 1;
    return { id: roh.id, name, reihenfolge, aktiv: roh.aktiv !== false, index: i };
  });
  if (!fritteusen.some((f) => f.aktiv)) throw fehler('Backup ungültig: Es ist keine aktive Fritteuse enthalten.');
  return fritteusen
    .sort((a, b) => a.reihenfolge - b.reihenfolge || a.index - b.index)
    .map((f, i) => ({ id: f.id, name: f.name, reihenfolge: i + 1, aktiv: f.aktiv }));
}

function pruefeGespeicherteEinstellungen(roh) {
  if (!istObjekt(roh)) throw fehler('Backup ungültig: Die Einstellungen fehlen.');
  try {
    const e = standardEinstellungen();
    const name = textFeld(roh, 'betriebName', BETRIEB_NAME);
    if (name !== undefined) e.betriebName = name;
    const adresse = pruefeAdresse(roh);
    if (adresse !== undefined) e.betriebAdresse = adresse;
    if (roh.grenzwert !== undefined) e.grenzwert = pruefeGrenzwert(roh.grenzwert);
    e.zeitzone = istGueltigeZeitzone(roh.zeitzone) ? roh.zeitzone : null; // null = Wert des Servers behalten
    if (roh.kanalzuordnung !== undefined) e.kanalzuordnung = pruefeKanalzuordnung(roh.kanalzuordnung);
    return e;
  } catch (e) {
    if (e instanceof ApiFehler) throw fehler(`Backup ungültig (Einstellungen): ${e.message}`);
    throw e;
  }
}

/**
 * Prüft eine komplette Backup-Datei.
 * @returns {{ einstellungen, fritteusen, messungen, oelwechsel }} bereinigte Daten
 *          (einstellungen.zeitzone ist null, wenn das Backup keine gültige Zeitzone enthält)
 */
export function pruefeBackup(roh, jetztMs = Date.now()) {
  if (!istObjekt(roh)) throw fehler('Die Datei ist kein gültiges Backup der Frittieröl-Kontrolle.');
  if (roh.version !== 1) throw fehler('Die Datei ist kein gültiges Backup der Frittieröl-Kontrolle (Version unbekannt).');
  for (const feld of ['fritteusen', 'messungen', 'oelwechsel']) {
    if (!Array.isArray(roh[feld])) throw fehler(`Backup ungültig: «${feld}» fehlt.`);
  }
  if (roh.messungen.length > MAX_MESSUNGEN || roh.oelwechsel.length > MAX_OELWECHSEL) {
    throw fehler('Backup ungültig: zu viele Einträge.');
  }
  const einstellungen = pruefeGespeicherteEinstellungen(roh.einstellungen);
  const fritteusen = pruefeGespeicherteFritteusen(roh.fritteusen);
  const fritteuseIds = new Set(fritteusen.map((f) => f.id));
  const messungen = pruefeListe(roh.messungen, 'Messung', pruefeGespeicherteMessung, fritteuseIds);
  const oelwechsel = pruefeListe(roh.oelwechsel, 'Ölwechsel', pruefeGespeichertenOelwechsel, fritteuseIds);
  // Einträge in der Zukunft liessen sich in der App nie mehr ausgleichen (eine Warnung bliebe für immer).
  const zuSpaet = new Date(jetztMs + ZUKUNFT_TOLERANZ_MS).toISOString();
  if ([...messungen, ...oelwechsel].some((e) => e.zeit > zuSpaet)) {
    throw fehler('Backup ungültig: Es enthält Einträge mit einem Zeitpunkt in der Zukunft.');
  }
  return { einstellungen, fritteusen, messungen, oelwechsel };
}
