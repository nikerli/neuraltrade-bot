// Zugangsschutz: gemeinsamer Zugangscode (ENV ZUGANGSCODE), Sitzungs-Cookie, Anmelde-Bremse.
//
// - Der Server kennt von jeder Sitzung nur den SHA-256-Hash des Tokens (DATA_DIR/sitzungen.json),
//   damit Anmeldungen einen Neustart überleben, ein Dateileck aber keine Cookies verrät.
// - Der Code wird über SHA-256-Digests mit crypto.timingSafeEqual verglichen.
// - Wird der Zugangscode geändert, verfallen alle bestehenden Sitzungen.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import { schreibeAtomar } from './speicher.js';
import { istObjekt } from './fehler.js';

export const COOKIE_NAME = 'fk_sitzung';
export const SITZUNG_MAX_ALTER_S = 15552000; // 180 Tage
export const MAX_FEHLVERSUCHE = 10;
export const FENSTER_MS = 15 * 60 * 1000;
// Zusätzliche Bremse über alle Adressen hinweg (falls jemand die Absender-Adresse fälscht).
// Hoch angesetzt: Die Gesamtgrenze soll nur massenhaftes Raten bremsen. Wäre sie tief, könnte eine
// fremde Person mit wenigen Anfragen pro Minute jede neue Anmeldung des Teams blockieren.
const MAX_FEHLVERSUCHE_GESAMT = 2000;
const MAX_SITZUNGEN = 500;
const MAX_ADRESSEN = 5000;
const TOKEN_MUSTER = /^[0-9a-f]{64}$/;
const DATEI_NAME = 'sitzungen.json';

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest();
const sha256Hex = (text) => sha256(text).toString('hex');

/** Liest den Wert eines Cookies aus der Cookie-Kopfzeile (oder null). */
export function leseCookie(kopfzeile, name) {
  if (typeof kopfzeile !== 'string') return null;
  for (const teil of kopfzeile.split(';')) {
    const i = teil.indexOf('=');
    if (i > 0 && teil.slice(0, i).trim() === name) return teil.slice(i + 1).trim();
  }
  return null;
}

export class Zugang {
  #code;
  #codeDigest;
  #datei;
  #log;
  #sitzungen = new Map();   // Token-Hash (hex) → Erstellzeit in ms
  #versuche = new Map();    // Adresse → Zeitpunkte der Fehlversuche (ms)
  #versucheGesamt = [];
  #codePruefung = null;     // { salz, hash } – erkennt einen geänderten Zugangscode
  #schreibKette = Promise.resolve();

  constructor({ dataDir, zugangscode = '', log = null }) {
    this.#code = typeof zugangscode === 'string' ? zugangscode.trim() : '';
    this.#codeDigest = this.#code ? sha256(this.#code) : null;
    this.#datei = path.join(path.resolve(dataDir), DATEI_NAME);
    this.#log = log ?? { info() {}, warn() {}, fehler() {}, laut() {} };
  }

  /** true, wenn ein Zugangscode gesetzt ist. */
  get aktiv() { return this.#codeDigest !== null; }

  get anzahlSitzungen() { return this.#sitzungen.size; }

  /** Lädt gespeicherte Sitzungen (nur wenn ein Zugangscode aktiv ist). */
  async laden(jetzt = Date.now()) {
    if (!this.aktiv) return;
    let roh = null;
    try {
      roh = JSON.parse(await fs.readFile(this.#datei, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') this.#log.warn(`Sitzungsdatei nicht lesbar (${e.message}) – alle müssen sich neu anmelden.`);
    }
    const pruefung = istObjekt(roh) && istObjekt(roh.codePruefung) ? roh.codePruefung : null;
    const codeUnveraendert = pruefung && typeof pruefung.salz === 'string' && typeof pruefung.hash === 'string'
      && this.#codeFingerabdruck(pruefung.salz) === pruefung.hash;
    if (codeUnveraendert) {
      this.#codePruefung = { salz: pruefung.salz, hash: pruefung.hash };
      for (const s of Array.isArray(roh.sitzungen) ? roh.sitzungen : []) {
        const erstellt = istObjekt(s) ? Date.parse(s.erstelltAm) : NaN;
        if (TOKEN_MUSTER.test(s?.hash ?? '') && erstellt + SITZUNG_MAX_ALTER_S * 1000 > jetzt) {
          this.#sitzungen.set(s.hash, erstellt);
        }
      }
    } else {
      if (roh) this.#log.info('Zugangscode wurde geändert – bestehende Anmeldungen sind ungültig.');
      const salz = crypto.randomBytes(16).toString('hex');
      this.#codePruefung = { salz, hash: this.#codeFingerabdruck(salz) };
      await this.#speichern();
    }
  }

  #codeFingerabdruck(salz) {
    return crypto.scryptSync(this.#code, salz, 32).toString('hex');
  }

  #speichern() {
    const lauf = this.#schreibKette.then(() => schreibeAtomar(this.#datei, `${JSON.stringify({
      version: 1,
      codePruefung: this.#codePruefung,
      sitzungen: [...this.#sitzungen].map(([hash, erstellt]) => ({ hash, erstelltAm: new Date(erstellt).toISOString() })),
    }, null, 1)}\n`));
    this.#schreibKette = lauf.catch((e) => {
      this.#log.fehler(`Sitzungen konnten nicht gespeichert werden: ${e.message}`);
    });
    return this.#schreibKette;
  }

  /** Hash des Sitzungs-Tokens aus dem Cookie – oder null, wenn keine gültige Sitzung besteht. */
  sitzungsHash(req, jetzt = Date.now()) {
    const token = leseCookie(req.headers.cookie, COOKIE_NAME);
    if (!token || !TOKEN_MUSTER.test(token)) return null;
    const hash = sha256Hex(token);
    const erstellt = this.#sitzungen.get(hash);
    if (erstellt === undefined) return null;
    if (erstellt + SITZUNG_MAX_ALTER_S * 1000 <= jetzt) {
      this.#sitzungen.delete(hash);
      return null;
    }
    return hash;
  }

  /** true, wenn die Anfrage auf geschützte Routen zugreifen darf. */
  istAngemeldet(req) {
    return !this.aktiv || this.sitzungsHash(req) !== null;
  }

  /** Vergleicht den eingegebenen Code in konstanter Zeit mit dem Zugangscode. */
  pruefeCode(eingabe) {
    if (!this.aktiv || typeof eingabe !== 'string') return false;
    return crypto.timingSafeEqual(sha256(eingabe.trim()), this.#codeDigest);
  }

  /** Legt eine Sitzung an und gibt das Token (64 Hex-Zeichen) für das Cookie zurück. */
  async neueSitzung(jetzt = Date.now()) {
    const token = crypto.randomBytes(32).toString('hex');
    this.#sitzungen.set(sha256Hex(token), jetzt);
    // Älteste Sitzungen verwerfen, falls es zu viele werden.
    while (this.#sitzungen.size > MAX_SITZUNGEN) {
      this.#sitzungen.delete(this.#sitzungen.keys().next().value);
    }
    await this.#speichern();
    return token;
  }

  /** Beendet die Sitzung der Anfrage. Gibt den Hash der beendeten Sitzung zurück (oder null). */
  async beendeSitzung(req) {
    const hash = this.sitzungsHash(req);
    if (hash === null) return null;
    this.#sitzungen.delete(hash);
    await this.#speichern();
    return hash;
  }

  /** Wert der Set-Cookie-Kopfzeile. token = null löscht das Cookie. */
  cookie(token, sicher) {
    const teile = [
      `${COOKIE_NAME}=${token ?? ''}`,
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
      `Max-Age=${token ? SITZUNG_MAX_ALTER_S : 0}`,
    ];
    if (sicher) teile.push('Secure');
    return teile.join('; ');
  }

  // -------------------------------------------------------------------------------------------
  // Anmelde-Bremse: höchstens 10 Fehlversuche pro 15 Minuten und Adresse

  /** Sekunden, die diese Adresse noch warten muss (0 = darf es versuchen). */
  sperreSekunden(adresse, jetzt = Date.now()) {
    const grenze = jetzt - FENSTER_MS;
    const eigene = (this.#versuche.get(adresse) ?? []).filter((t) => t > grenze);
    if (eigene.length) this.#versuche.set(adresse, eigene); else this.#versuche.delete(adresse);
    this.#versucheGesamt = this.#versucheGesamt.filter((t) => t > grenze);
    let bis = 0;
    if (eigene.length >= MAX_FEHLVERSUCHE) bis = eigene[eigene.length - MAX_FEHLVERSUCHE] + FENSTER_MS;
    if (this.#versucheGesamt.length >= MAX_FEHLVERSUCHE_GESAMT) {
      bis = Math.max(bis, this.#versucheGesamt[this.#versucheGesamt.length - MAX_FEHLVERSUCHE_GESAMT] + FENSTER_MS);
    }
    return bis > jetzt ? Math.ceil((bis - jetzt) / 1000) : 0;
  }

  fehlversuch(adresse, jetzt = Date.now()) {
    const eigene = this.#versuche.get(adresse) ?? [];
    eigene.push(jetzt);
    this.#versuche.set(adresse, eigene.slice(-MAX_FEHLVERSUCHE));
    this.#versucheGesamt.push(jetzt);
    if (this.#versucheGesamt.length > MAX_FEHLVERSUCHE_GESAMT) this.#versucheGesamt.shift();
    if (this.#versuche.size > MAX_ADRESSEN) this.#raeumeVersucheAuf(jetzt);
  }

  /** Nach erfolgreicher Anmeldung zählen die früheren Fehlversuche dieser Adresse nicht mehr. */
  erfolg(adresse) {
    this.#versuche.delete(adresse);
  }

  #raeumeVersucheAuf(jetzt) {
    const grenze = jetzt - FENSTER_MS;
    for (const [adresse, zeiten] of this.#versuche) {
      if (!zeiten.some((t) => t > grenze)) this.#versuche.delete(adresse);
    }
    // Immer noch zu viele (Angriff mit sehr vielen Adressen): die ältesten Einträge verwerfen.
    while (this.#versuche.size > MAX_ADRESSEN) this.#versuche.delete(this.#versuche.keys().next().value);
  }

  /** Wartet auf laufende Schreibvorgänge. */
  async schliessen() {
    await this.#schreibKette;
  }
}
