// Datenhaltung: eine JSON-Datei DATA_DIR/daten.json, atomar geschrieben, mit täglichen Backups.
//
// Grundsätze (es geht um Nachweise für die Lebensmittelkontrolle):
// - Der Zustand im Speicher wird erst ersetzt, NACHDEM die Datei sicher auf der Platte liegt
//   (temporäre Datei + fsync + rename). Schlägt das Schreiben fehl, bleibt alles beim Alten.
// - Änderungen laufen strikt nacheinander (Warteschlange), jede erhöht rev um genau 1.
// - Eine defekte Datei wird nie stillschweigend überschrieben, sondern umbenannt.
// - Gelöschte Einträge bleiben mit geloescht: true in der Datei.

import fs from 'node:fs/promises';
import { constants as FS } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { ApiFehler, istObjekt } from './fehler.js';
import {
  standardDaten, standardEinstellungen, standardFritteusen,
  MAX_FRITTEUSEN_GESAMT, MAX_MESSUNGEN, MAX_OELWECHSEL,
} from './validierung.js';
import { istUeberschritten, STANDARD_GRENZWERT, GRENZWERT_MIN, GRENZWERT_MAX } from '../public/js/shared/status.js';
import { tagKey, istGueltigeZeitzone, STANDARD_ZEITZONE } from '../public/js/shared/zeit.js';

export const DATEI_NAME = 'daten.json';
export const BACKUP_ORDNER = 'backups';
export const BACKUPS_BEHALTEN = 60;
const RESTORE_KOPIEN_BEHALTEN = 20;

const TAGES_BACKUP = /^daten-\d{4}-\d{2}-\d{2}\.json$/;
const RESTORE_KOPIE = /^vor-wiederherstellung-.+\.json$/;

const nichtGeloescht = (eintrag) => eintrag.geloescht !== true;

let tmpZaehler = 0;

const warte = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Benennt um und versucht es bei vorübergehenden Sperren nochmals (unter Windows hält z.B. ein
 * Virenscanner die Zieldatei manchmal kurz offen).
 */
async function benenneUm(von, nach) {
  for (let versuch = 1; ; versuch++) {
    try {
      await fs.rename(von, nach);
      return;
    } catch (e) {
      if (versuch >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await warte(40 * versuch);
    }
  }
}

/** Schreibt eine Datei so, dass sie nach einem Absturz entweder ganz alt oder ganz neu ist. */
export async function schreibeAtomar(datei, inhalt) {
  const tmp = `${datei}.tmp-${process.pid}-${Date.now()}-${tmpZaehler++}`;
  let handle = null;
  try {
    handle = await fs.open(tmp, 'w', 0o600);
    await handle.writeFile(inhalt, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await benenneUm(tmp, datei);
  } catch (e) {
    if (handle) await handle.close().catch(() => {});
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  // Verzeichniseintrag sichern (nicht auf jedem Dateisystem möglich → Fehler ignorieren).
  try {
    const ordner = await fs.open(path.dirname(datei), 'r');
    try { await ordner.sync(); } finally { await ordner.close(); }
  } catch { /* ohne Verzeichnis-fsync weiter */ }
}

/** Kopiert eine Datei vollständig (tmp + fsync + rename), damit nie ein halbes Backup liegen bleibt. */
async function kopiereSicher(quelle, ziel) {
  const tmp = `${ziel}.tmp-${process.pid}-${tmpZaehler++}`;
  try {
    await fs.copyFile(quelle, tmp);
    const handle = await fs.open(tmp, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
    await benenneUm(tmp, ziel);
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** Ein Eintrag pro Zeile: gültiges JSON, aber auch von Hand lesbar und vergleichbar. */
export function serialisiere(daten) {
  const liste = (eintraege) => (eintraege.length
    ? `[\n${eintraege.map((e) => JSON.stringify(e)).join(',\n')}\n]`
    : '[]');
  return '{\n'
    + '"version":1,\n'
    + `"rev":${daten.rev},\n`
    + `"einstellungen":${JSON.stringify(daten.einstellungen)},\n`
    + `"fritteusen":${liste(daten.fritteusen)},\n`
    + `"messungen":${liste(daten.messungen)},\n`
    + `"oelwechsel":${liste(daten.oelwechsel)}\n`
    + '}\n';
}

function friere(daten) {
  for (const liste of [daten.fritteusen, daten.messungen, daten.oelwechsel]) {
    for (const eintrag of liste) Object.freeze(eintrag);
    Object.freeze(liste);
  }
  if (daten.einstellungen.kanalzuordnung) Object.freeze(daten.einstellungen.kanalzuordnung);
  Object.freeze(daten.einstellungen);
  return Object.freeze(daten);
}

const istZeit = (wert) => typeof wert === 'string' && wert.length <= 40 && !Number.isNaN(Date.parse(wert));
const istZahl = (wert) => typeof wert === 'number' && Number.isFinite(wert);

/**
 * Prüft die geladene Datei auf die Grundform, auf die sich Server und App verlassen.
 * Bewusst nachsichtiger als die Backup-Prüfung: die eigene Datei soll nicht wegen einer
 * Kleinigkeit als defekt gelten. Wirft bei Verstössen einen Error (→ Datei gilt als defekt).
 */
export function pruefeGeladeneDaten(roh) {
  const defekt = (text) => new Error(text);
  if (!istObjekt(roh)) throw defekt('Inhalt ist kein JSON-Objekt');
  if (roh.version !== 1) throw defekt(`unbekannte Version ${JSON.stringify(roh.version)}`);
  if (!Number.isSafeInteger(roh.rev) || roh.rev < 0) throw defekt('rev fehlt oder ist ungültig');
  for (const feld of ['fritteusen', 'messungen', 'oelwechsel']) {
    if (!Array.isArray(roh[feld])) throw defekt(`«${feld}» ist keine Liste`);
  }

  const e = istObjekt(roh.einstellungen) ? roh.einstellungen : {};
  const standard = standardEinstellungen();
  const kanal = e.kanalzuordnung;
  const einstellungen = {
    betriebName: typeof e.betriebName === 'string' ? e.betriebName : standard.betriebName,
    betriebAdresse: typeof e.betriebAdresse === 'string' ? e.betriebAdresse : standard.betriebAdresse,
    grenzwert: istZahl(e.grenzwert) && e.grenzwert >= GRENZWERT_MIN && e.grenzwert <= GRENZWERT_MAX
      ? e.grenzwert : STANDARD_GRENZWERT,
    zeitzone: istGueltigeZeitzone(e.zeitzone) ? e.zeitzone : STANDARD_ZEITZONE,
    kanalzuordnung: istObjekt(kanal) && typeof kanal.tpm === 'string' && typeof kanal.temp === 'string'
      ? { ...kanal, bestaetigt: kanal.bestaetigt === true }
      : null,
  };

  const ids = new Set();
  let fritteusen = roh.fritteusen.map((f, i) => {
    if (!istObjekt(f) || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string' || ids.has(f.id)) {
      throw defekt(`Fritteuse ${i + 1} ist ungültig`);
    }
    ids.add(f.id);
    return { id: f.id, name: f.name, reihenfolge: istZahl(f.reihenfolge) ? f.reihenfolge : i + 1, aktiv: f.aktiv !== false };
  });
  if (fritteusen.length === 0) fritteusen = standardFritteusen();

  const messungIds = new Set();
  const messungen = roh.messungen.map((m, i) => {
    if (!istObjekt(m) || typeof m.id !== 'string' || !m.id || messungIds.has(m.id)
      || typeof m.fritteuseId !== 'string' || !istZeit(m.zeit) || !istZahl(m.tpm)
      || !(m.temp === null || m.temp === undefined || istZahl(m.temp)) || !istZahl(m.grenzwert)) {
      throw defekt(`Messung ${i + 1} ist ungültig`);
    }
    messungIds.add(m.id);
    return {
      ...m,
      temp: m.temp ?? null,
      ueberschritten: typeof m.ueberschritten === 'boolean' ? m.ueberschritten : istUeberschritten(m.tpm, m.grenzwert),
    };
  });

  const wechselIds = new Set();
  const oelwechsel = roh.oelwechsel.map((o, i) => {
    if (!istObjekt(o) || typeof o.id !== 'string' || !o.id || wechselIds.has(o.id)
      || typeof o.fritteuseId !== 'string' || !istZeit(o.zeit)) {
      throw defekt(`Ölwechsel ${i + 1} ist ungültig`);
    }
    wechselIds.add(o.id);
    return { ...o };
  });

  return { version: 1, rev: roh.rev, einstellungen, fritteusen, messungen, oelwechsel };
}

const dateiStempel = (datum = new Date()) => datum.toISOString().replace(/[:.]/g, '-');

export class Speicher {
  #ordner;
  #datei;
  #backupOrdner;
  #log;
  #zeitzoneVorgabe;       // ausdrücklich konfigurierte Zeitzone (Option/ENV) oder null
  #daten = null;
  #kette = Promise.resolve();
  #hoerer = new Set();
  #backupTag = null;
  #clientDaten = null;
  #geschlossen = false;
  /** Pfad der beim Start als defekt umbenannten Datei (sonst null). */
  defekteDatei = null;
  /** Was beim Start nach einer defekten Datei geschah: { art: 'aus-backup', backupTag } | { art: 'leer' } | null. */
  startHinweis = null;

  constructor({ dataDir, zeitzone = null, log = null }) {
    this.#ordner = path.resolve(dataDir);
    this.#datei = path.join(this.#ordner, DATEI_NAME);
    this.#backupOrdner = path.join(this.#ordner, BACKUP_ORDNER);
    this.#zeitzoneVorgabe = istGueltigeZeitzone(zeitzone) ? zeitzone : null;
    this.#log = log ?? { info() {}, warn() {}, fehler() {}, laut() {} };
  }

  /** Öffnet (oder erstellt) den Datenspeicher. */
  static async oeffne(optionen) {
    const speicher = new Speicher(optionen);
    await speicher.#laden();
    return speicher;
  }

  get datei() { return this.#datei; }
  get backupOrdner() { return this.#backupOrdner; }

  /** Vollständige Daten inkl. gelöschter Einträge (eingefroren – nicht verändern). */
  get daten() { return this.#daten; }
  get rev() { return this.#daten.rev; }

  /** Daten, wie sie an die Clients gehen: ohne gelöschte Einträge. */
  clientDaten() {
    if (!this.#clientDaten) {
      const d = this.#daten;
      this.#clientDaten = {
        rev: d.rev,
        einstellungen: d.einstellungen,
        fritteusen: d.fritteusen,
        messungen: d.messungen.filter(nichtGeloescht),
        oelwechsel: d.oelwechsel.filter(nichtGeloescht),
      };
    }
    return this.#clientDaten;
  }

  /** Inhalt für GET /api/backup: die komplette Datendatei. */
  backupText() { return serialisiere(this.#daten); }

  /** Meldet jede gespeicherte Änderung: fn({ rev, typ, aktion, daten }). Gibt eine Abmelde-Funktion zurück. */
  beiAenderung(fn) {
    this.#hoerer.add(fn);
    return () => this.#hoerer.delete(fn);
  }

  // -------------------------------------------------------------------------------------------
  // Laden

  async #laden() {
    await fs.mkdir(this.#ordner, { recursive: true });
    await this.#entferneTmpDateien();

    let text = null;
    try {
      text = await fs.readFile(this.#datei, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`Datendatei ${this.#datei} ist nicht lesbar: ${e.message}`, { cause: e });
    }

    let daten = null;
    let neuSchreiben = false;
    if (text === null) {
      daten = standardDaten(this.#zeitzoneVorgabe ?? STANDARD_ZEITZONE);
      neuSchreiben = true;
      this.#log.info(`Keine Datendatei vorhanden – starte mit 3 Fritteusen und Grenzwert ${STANDARD_GRENZWERT} %.`);
    } else {
      try {
        // Ein Byte-Order-Mark am Anfang (manche Editoren unter Windows setzen eines beim Speichern)
        // macht die Datei nicht defekt – sonst stünde die App nach einem Blick in die Datei leer da.
        daten = pruefeGeladeneDaten(JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text));
      } catch (e) {
        await this.#sichereDefekteDatei(e);
        // Lieber das jüngste gültige Tages-Backup laden als leer starten: höchstens ein Tag fehlt,
        // Warnungen und Einstellungen bleiben erhalten.
        const ausBackup = await this.#ladeJuengstesBackup();
        if (ausBackup) {
          daten = ausBackup.daten;
          this.startHinweis = { art: 'aus-backup', backupTag: ausBackup.tag };
          this.#log.laut(`Geladen wurde das Tages-Backup vom ${ausBackup.tag}. Spätere Einträge fehlen.`);
        } else {
          daten = standardDaten(this.#zeitzoneVorgabe ?? STANDARD_ZEITZONE);
          this.startHinweis = { art: 'leer' };
          // Kein Tages-Backup aus dem leeren Stand anlegen.
          this.#backupTag = tagKey(new Date(), daten.einstellungen.zeitzone);
        }
        neuSchreiben = true;
      }
    }

    if (this.#zeitzoneVorgabe && daten.einstellungen.zeitzone !== this.#zeitzoneVorgabe) {
      daten.einstellungen = { ...daten.einstellungen, zeitzone: this.#zeitzoneVorgabe };
      neuSchreiben = true;
    }

    this.#daten = friere(daten);
    if (neuSchreiben) {
      try {
        await schreibeAtomar(this.#datei, serialisiere(this.#daten));
      } catch (e) {
        throw new Error(`Datenverzeichnis ${this.#ordner} ist nicht beschreibbar: ${e.message}`, { cause: e });
      }
    }
    await this.#taeglichesBackup();
  }

  /** Jüngstes Tages-Backup, das sich fehlerfrei lesen lässt (oder null). */
  async #ladeJuengstesBackup() {
    let namen = [];
    try {
      namen = (await fs.readdir(this.#backupOrdner)).filter((n) => TAGES_BACKUP.test(n)).sort().reverse();
    } catch { return null; }
    for (const name of namen) {
      try {
        const text = await fs.readFile(path.join(this.#backupOrdner, name), 'utf8');
        return { daten: pruefeGeladeneDaten(JSON.parse(text)), tag: name.slice(6, 16) };
      } catch { /* nächstes versuchen */ }
    }
    return null;
  }

  async #entferneTmpDateien() {
    try {
      for (const name of await fs.readdir(this.#ordner)) {
        if (name.startsWith(`${DATEI_NAME}.tmp-`)) await fs.rm(path.join(this.#ordner, name), { force: true });
      }
    } catch { /* nur Aufräumen */ }
  }

  async #sichereDefekteDatei(ursache) {
    const ziel = path.join(this.#ordner, `daten.defekt-${dateiStempel()}.json`);
    try {
      await fs.rename(this.#datei, ziel);
    } catch (e) {
      // Ohne Umbenennen würde die defekte Datei überschrieben – dann lieber gar nicht starten.
      throw new Error(`Defekte Datendatei ${this.#datei} konnte nicht gesichert werden: ${e.message}`, { cause: e });
    }
    this.defekteDatei = ziel;
    let neuestes = null;
    try {
      neuestes = (await fs.readdir(this.#backupOrdner)).filter((n) => TAGES_BACKUP.test(n)).sort().pop() ?? null;
    } catch { /* kein Backup-Ordner */ }
    this.#log.laut(
      'DATENDATEI DEFEKT!',
      `Grund: ${ursache.message}`,
      `Die defekte Datei wurde NICHT überschrieben, sondern gesichert als: ${ziel}`,
      neuestes
        ? `Neuestes Tages-Backup: ${path.join(this.#backupOrdner, neuestes)}`
        : 'Es ist kein Tages-Backup vorhanden.',
      'Wiederherstellen: in der App unter Einstellungen > Daten > «Backup wiederherstellen» die Backup-Datei einspielen.',
    );
  }

  // -------------------------------------------------------------------------------------------
  // Backups

  async #taeglichesBackup(jetzt = new Date()) {
    const tag = tagKey(jetzt, this.#daten.einstellungen.zeitzone);
    if (tag === this.#backupTag) return;
    try {
      await fs.mkdir(this.#backupOrdner, { recursive: true });
      const ziel = path.join(this.#backupOrdner, `daten-${tag}.json`);
      let vorhanden = true;
      try { await fs.access(ziel, FS.F_OK); } catch { vorhanden = false; }
      if (!vorhanden) {
        await kopiereSicher(this.#datei, ziel);
        this.#log.info(`Tages-Backup erstellt: ${ziel}`);
      }
      this.#backupTag = tag;
      await this.#raeumeAuf(TAGES_BACKUP, BACKUPS_BEHALTEN);
    } catch (e) {
      // Ein fehlgeschlagenes Backup darf das Erfassen von Messungen nicht verhindern.
      this.#log.fehler(`Tages-Backup fehlgeschlagen: ${e.message}`);
    }
  }

  async #raeumeAuf(muster, behalten) {
    const namen = (await fs.readdir(this.#backupOrdner)).filter((n) => muster.test(n)).sort();
    for (const name of namen.slice(0, Math.max(0, namen.length - behalten))) {
      await fs.rm(path.join(this.#backupOrdner, name), { force: true });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Änderungen

  /**
   * Führt eine Änderung aus. berechne(daten) liefert
   *   { antwort }                              – nichts geändert (z.B. Eintrag existiert schon)
   *   { daten, antwort, ereignis, vorher? }    – neue Daten; vorher() läuft vor dem Schreiben
   * oder wirft einen ApiFehler. Ergebnis: { ...antwort, rev, neu }.
   */
  #aendere(berechne) {
    const lauf = this.#kette.then(async () => {
      if (this.#geschlossen) throw new ApiFehler(503, 'Der Server wird gerade beendet. Bitte erneut versuchen.');
      const alt = this.#daten;
      const ergebnis = berechne(alt);
      if (!ergebnis.daten) return { ...ergebnis.antwort, rev: alt.rev, neu: false };

      const neu = friere({ ...ergebnis.daten, version: 1, rev: alt.rev + 1 });
      await this.#taeglichesBackup();
      try {
        if (ergebnis.vorher) await ergebnis.vorher();
        await schreibeAtomar(this.#datei, serialisiere(neu));
      } catch (e) {
        this.#log.fehler(`Speichern fehlgeschlagen (${this.#datei}): ${e.message}`);
        throw new ApiFehler(500, 'Die Daten konnten nicht gespeichert werden. Bitte erneut versuchen.');
      }
      this.#daten = neu;
      this.#clientDaten = null;

      const ereignis = { rev: neu.rev, ...ergebnis.ereignis };
      for (const fn of this.#hoerer) {
        try { fn(ereignis); } catch (e) { this.#log.fehler(`Fehler beim Verteilen einer Änderung: ${e.message}`); }
      }
      return { ...ergebnis.antwort, rev: neu.rev, neu: true };
    });
    this.#kette = lauf.catch(() => {});
    return lauf;
  }

  static #pruefeFritteuse(daten, fritteuseId) {
    if (!daten.fritteusen.some((f) => f.id === fritteuseId)) throw new ApiFehler(400, 'Unbekannte Fritteuse.');
  }

  /** @param eingabe geprüfte Felder aus pruefeMessungEingabe() */
  messungAnlegen(eingabe, jetzt = new Date()) {
    return this.#aendere((d) => {
      const vorhanden = d.messungen.find((m) => m.id === eingabe.id);
      if (vorhanden) {
        if (vorhanden.geloescht) throw new ApiFehler(410, 'Diese Messung wurde gelöscht.');
        return { antwort: { messung: vorhanden } };
      }
      Speicher.#pruefeFritteuse(d, eingabe.fritteuseId);
      if (d.messungen.length >= MAX_MESSUNGEN) throw new ApiFehler(507, 'Der Speicher für Messungen ist voll.');
      // Grenzwert und Überschreitung werden hier – und nur hier – festgehalten.
      const grenzwert = d.einstellungen.grenzwert;
      const messung = {
        id: eingabe.id, fritteuseId: eingabe.fritteuseId, zeit: eingabe.zeit,
        tpm: eingabe.tpm, temp: eingabe.temp,
        grenzwert, ueberschritten: istUeberschritten(eingabe.tpm, grenzwert),
        quelle: eingabe.quelle,
      };
      for (const feld of ['erkennung', 'geraet', 'visum']) if (eingabe[feld]) messung[feld] = eingabe[feld];
      messung.erstelltAm = jetzt.toISOString();
      return {
        daten: { ...d, messungen: [...d.messungen, messung] },
        antwort: { messung },
        ereignis: { typ: 'messung', aktion: 'upsert', daten: messung },
      };
    });
  }

  /** Ordnet eine Messung einer anderen Fritteuse zu. */
  messungAendern(id, { fritteuseId }, jetzt = new Date()) {
    return this.#aendere((d) => {
      const index = d.messungen.findIndex((m) => m.id === id && nichtGeloescht(m));
      if (index < 0) throw new ApiFehler(404, 'Messung nicht gefunden.');
      Speicher.#pruefeFritteuse(d, fritteuseId);
      const alt = d.messungen[index];
      if (alt.fritteuseId === fritteuseId) return { antwort: { messung: alt } };
      const messung = { ...alt, fritteuseId, geaendertAm: jetzt.toISOString() };
      const messungen = d.messungen.slice();
      messungen[index] = messung;
      return {
        daten: { ...d, messungen },
        antwort: { messung },
        ereignis: { typ: 'messung', aktion: 'upsert', daten: messung },
      };
    });
  }

  messungLoeschen(id, jetzt = new Date()) {
    return this.#loesche('messungen', 'messung', 'Messung nicht gefunden.', id, jetzt);
  }

  /** @param eingabe geprüfte Felder aus pruefeOelwechselEingabe() */
  oelwechselAnlegen(eingabe, jetzt = new Date()) {
    return this.#aendere((d) => {
      const vorhanden = d.oelwechsel.find((o) => o.id === eingabe.id);
      if (vorhanden) {
        if (vorhanden.geloescht) throw new ApiFehler(410, 'Dieser Ölwechsel wurde gelöscht.');
        return { antwort: { oelwechsel: vorhanden } };
      }
      Speicher.#pruefeFritteuse(d, eingabe.fritteuseId);
      if (d.oelwechsel.length >= MAX_OELWECHSEL) throw new ApiFehler(507, 'Der Speicher für Ölwechsel ist voll.');
      const oelwechsel = { id: eingabe.id, fritteuseId: eingabe.fritteuseId, zeit: eingabe.zeit };
      for (const feld of ['visum', 'bemerkung']) if (eingabe[feld]) oelwechsel[feld] = eingabe[feld];
      if (eingabe.test === true) oelwechsel.test = true;
      oelwechsel.erstelltAm = jetzt.toISOString();
      return {
        daten: { ...d, oelwechsel: [...d.oelwechsel, oelwechsel] },
        antwort: { oelwechsel },
        ereignis: { typ: 'oelwechsel', aktion: 'upsert', daten: oelwechsel },
      };
    });
  }

  oelwechselLoeschen(id, jetzt = new Date()) {
    return this.#loesche('oelwechsel', 'oelwechsel', 'Ölwechsel nicht gefunden.', id, jetzt);
  }

  /** Löschen heisst: als gelöscht markieren. Der Eintrag bleibt in der Datei. */
  #loesche(liste, typ, nichtGefunden, id, jetzt) {
    return this.#aendere((d) => {
      const index = d[liste].findIndex((e) => e.id === id && nichtGeloescht(e));
      if (index < 0) throw new ApiFehler(404, nichtGefunden);
      const eintraege = d[liste].slice();
      eintraege[index] = { ...eintraege[index], geloescht: true, geloeschtAm: jetzt.toISOString() };
      return {
        daten: { ...d, [liste]: eintraege },
        antwort: { ok: true },
        ereignis: { typ, aktion: 'loeschen', daten: { id } },
      };
    });
  }

  /** @param teil geprüfte Felder aus pruefeEinstellungenEingabe() */
  einstellungenAendern(teil) {
    return this.#aendere((d) => {
      const einstellungen = { ...d.einstellungen, ...teil, zeitzone: d.einstellungen.zeitzone };
      return {
        daten: { ...d, einstellungen },
        antwort: { einstellungen },
        ereignis: { typ: 'einstellungen', aktion: 'upsert', daten: einstellungen },
      };
    });
  }

  /** @param liste geprüfte Liste aus pruefeFritteusenEingabe(): Reihenfolge = Anzeigereihenfolge */
  fritteusenSetzen(liste) {
    return this.#aendere((d) => {
      const bisher = new Map(d.fritteusen.map((f) => [f.id, f]));
      const vergeben = new Set(bisher.keys());
      const gesehen = new Set();
      const fritteusen = [];
      for (const eintrag of liste) {
        const alt = eintrag.id !== undefined ? bisher.get(eintrag.id) : undefined;
        if (alt) {
          if (gesehen.has(alt.id)) throw new ApiFehler(400, `Die Fritteuse «${eintrag.name}» kommt doppelt in der Liste vor.`);
          gesehen.add(alt.id);
          fritteusen.push({ id: alt.id, name: eintrag.name, reihenfolge: 0, aktiv: eintrag.aktiv ?? alt.aktiv });
        } else {
          let id;
          do { id = `f${crypto.randomBytes(5).toString('hex')}`; } while (vergeben.has(id));
          vergeben.add(id);
          fritteusen.push({ id, name: eintrag.name, reihenfolge: 0, aktiv: eintrag.aktiv ?? true });
        }
      }
      // Fritteusen, die in der Liste fehlen: entfernen – ausser es gibt Einträge dazu.
      const mitEintraegen = new Set();
      for (const e of d.messungen) if (nichtGeloescht(e)) mitEintraegen.add(e.fritteuseId);
      for (const e of d.oelwechsel) if (nichtGeloescht(e)) mitEintraegen.add(e.fritteuseId);
      const fehlende = d.fritteusen
        .filter((f) => !gesehen.has(f.id) && mitEintraegen.has(f.id))
        .sort((a, b) => a.reihenfolge - b.reihenfolge);
      for (const f of fehlende) fritteusen.push({ id: f.id, name: f.name, reihenfolge: 0, aktiv: false });

      if (!fritteusen.some((f) => f.aktiv)) throw new ApiFehler(400, 'Mindestens eine Fritteuse muss aktiv bleiben.');
      if (fritteusen.length > MAX_FRITTEUSEN_GESAMT) throw new ApiFehler(400, 'Zu viele Fritteusen.');
      fritteusen.forEach((f, i) => { f.reihenfolge = i + 1; });
      return {
        daten: { ...d, fritteusen },
        antwort: { fritteusen },
        ereignis: { typ: 'fritteusen', aktion: 'upsert', daten: fritteusen },
      };
    });
  }

  /**
   * Spielt ein geprüftes Backup ein (siehe pruefeBackup()). Die bisherigen Daten werden vorher
   * in den Backup-Ordner kopiert; gelingt das nicht, wird nichts verändert.
   */
  wiederherstellen(backup) {
    return this.#aendere((d) => {
      // Die Zeitzone gehört zum Betrieb/Server und lässt sich in der App nicht ändern: nie aus der Datei übernehmen.
      const zeitzone = this.#zeitzoneVorgabe ?? d.einstellungen.zeitzone ?? backup.einstellungen.zeitzone;
      return {
        daten: {
          einstellungen: { ...backup.einstellungen, zeitzone },
          fritteusen: backup.fritteusen,
          messungen: backup.messungen,
          oelwechsel: backup.oelwechsel,
        },
        antwort: { ok: true },
        ereignis: { typ: 'alles', aktion: 'neu-laden', daten: null },
        vorher: async () => {
          await fs.mkdir(this.#backupOrdner, { recursive: true });
          const ziel = path.join(this.#backupOrdner, `vor-wiederherstellung-${dateiStempel()}-rev${d.rev}.json`);
          await kopiereSicher(this.#datei, ziel);
          this.#log.info(`Bisherige Daten vor der Wiederherstellung gesichert: ${ziel}`);
          await this.#raeumeAuf(RESTORE_KOPIE, RESTORE_KOPIEN_BEHALTEN).catch(() => {});
        },
      };
    });
  }

  /** Wartet auf laufende Schreibvorgänge und nimmt danach keine Änderungen mehr an. */
  async schliessen() {
    this.#geschlossen = true;
    await this.#kette;
  }
}
