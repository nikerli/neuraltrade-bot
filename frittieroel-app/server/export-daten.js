// Gemeinsame Grundlage für Excel- und PDF-Export: Zeitraum prüfen, Zeilen und Zusammenfassung berechnen.
//
// In den Export kommen alle nicht gelöschten Messungen und Ölwechsel, deren Kalendertag in der
// Zeitzone des Betriebs im Zeitraum von..bis (beide inklusive) liegt. Testdaten des Simulators
// (quelle: 'simulator') werden nie exportiert.

import { ApiFehler } from './fehler.js';
import {
  formatDatum, formatUhrzeit, istTagKey, anzahlTage, tagKeyAnzeige, STANDARD_ZEITZONE, istGueltigeZeitzone,
} from '../public/js/shared/zeit.js';
import { runde1 } from '../public/js/shared/status.js';

export const MAX_TAGE = 3700;
export const KEIN_WERT = '–';

const ERFASSUNG = Object.freeze({ bluetooth: 'Bluetooth', manuell: 'Manuell' });

/** Prüft die Parameter von/bis (JJJJ-MM-TT). Wirft ApiFehler(400). */
export function pruefeZeitraum(von, bis) {
  if (!istTagKey(von) || !istTagKey(bis)) {
    throw new ApiFehler(400, 'Bitte «von» und «bis» als Datum im Format JJJJ-MM-TT angeben.');
  }
  if (von > bis) throw new ApiFehler(400, 'Das Datum «von» darf nicht nach «bis» liegen.');
  if (anzahlTage(von, bis) > MAX_TAGE) {
    throw new ApiFehler(400, `Der Zeitraum darf höchstens ${MAX_TAGE} Tage umfassen.`);
  }
  return { von, bis };
}

/**
 * Liefert eine Funktion ms → Wanduhr-Angaben in der Zeitzone des Betriebs.
 * Ergebnis ist deckungsgleich mit tagKey()/formatDatum()/formatUhrzeit() aus shared/zeit.js
 * (durch einen Test abgesichert), kommt aber mit EINEM Formatierer für alle Einträge aus –
 * wichtig bei Exporten über Jahre mit vielen tausend Zeilen.
 */
export function ortszeitRechner(zeitzone) {
  const formatierer = new Intl.DateTimeFormat('en-CA', {
    timeZone: zeitzone,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23',
  });
  return (ms) => {
    const t = {};
    for (const teil of formatierer.formatToParts(ms)) if (teil.type !== 'literal') t[teil.type] = teil.value;
    return {
      tag: `${t.year}-${t.month}-${t.day}`,
      datum: `${t.day}.${t.month}.${t.year}`,
      uhrzeit: `${t.hour}:${t.minute}`,
      // Für Excel: Datum als UTC-Mitternacht des lokalen Kalendertags, Uhrzeit als Bruchteil eines Tages.
      excelDatum: new Date(Date.UTC(Number(t.year), Number(t.month) - 1, Number(t.day))),
      excelZeit: (Number(t.hour) * 60 + Number(t.minute)) / 1440,
    };
  };
}

const nachZeit = (a, b) => (a.zeitMs - b.zeitMs) || (a.art === b.art ? 0 : a.art === 'messung' ? -1 : 1);

/**
 * Berechnet alles, was die beiden Exporte brauchen.
 * @param daten  vollständige Daten des Speichers (inkl. gelöschter Einträge)
 * @returns {{
 *   von, bis, vonAnzeige, bisAnzeige, tageImZeitraum, zeitzone,
 *   betriebName, betriebAdresse, grenzwertAktuell, erstelltAm: Date, erstelltAmAnzeige,
 *   zeilen: Array, zusammenfassung: Array, gesamt: object
 * }}
 */
export function baueExportDaten(daten, von, bis, jetzt = new Date()) {
  const zeitzone = istGueltigeZeitzone(daten.einstellungen.zeitzone) ? daten.einstellungen.zeitzone : STANDARD_ZEITZONE;
  const fritteusen = new Map(daten.fritteusen.map((f) => [f.id, f]));
  const nameVon = (id) => fritteusen.get(id)?.name ?? `Unbekannt (${id})`;
  const ortszeit = ortszeitRechner(zeitzone);

  /** Gemeinsame Felder einer Zeile – oder null, wenn der Eintrag nicht in den Export gehört. */
  const basis = (eintrag) => {
    if (eintrag.geloescht === true) return null;
    const zeitMs = Date.parse(eintrag.zeit);
    if (Number.isNaN(zeitMs)) return null;
    const lokal = ortszeit(zeitMs);
    if (lokal.tag < von || lokal.tag > bis) return null;
    return {
      id: eintrag.id,
      zeit: eintrag.zeit,
      zeitMs,
      ...lokal,
      fritteuseId: eintrag.fritteuseId,
      fritteuse: nameVon(eintrag.fritteuseId),
      visum: eintrag.visum ?? '',
    };
  };

  const zeilen = [];
  for (const m of daten.messungen) {
    if (m.quelle === 'simulator') continue;
    const gemeinsam = basis(m);
    if (!gemeinsam) continue;
    zeilen.push({
      ...gemeinsam,
      art: 'messung',
      eintrag: 'Messung',
      tpm: m.tpm,
      temp: m.temp ?? null,
      grenzwert: m.grenzwert,
      ueberschritten: m.ueberschritten === true,
      ueberschrittenText: m.ueberschritten === true ? 'Ja' : 'Nein',
      erfassung: ERFASSUNG[m.quelle] ?? KEIN_WERT,
      bemerkung: '',
    });
  }
  for (const o of daten.oelwechsel) {
    if (o.test === true) continue; // im Demo-Modus erfasst
    const gemeinsam = basis(o);
    if (!gemeinsam) continue;
    zeilen.push({
      ...gemeinsam,
      art: 'oelwechsel',
      eintrag: 'Ölwechsel',
      tpm: null,
      temp: null,
      grenzwert: null,
      ueberschritten: null,
      ueberschrittenText: KEIN_WERT,
      erfassung: KEIN_WERT,
      bemerkung: o.bemerkung ?? '',
    });
  }
  zeilen.sort(nachZeit);

  const tageImZeitraum = anzahlTage(von, bis);
  const zusammenfassung = baueZusammenfassung(daten.fritteusen, zeilen, tageImZeitraum);

  return {
    von,
    bis,
    vonAnzeige: tagKeyAnzeige(von),
    bisAnzeige: tagKeyAnzeige(bis),
    zeitraumAnzeige: `${tagKeyAnzeige(von)} – ${tagKeyAnzeige(bis)}`,
    tageImZeitraum,
    zeitzone,
    betriebName: daten.einstellungen.betriebName ?? '',
    betriebAdresse: daten.einstellungen.betriebAdresse ?? '',
    grenzwertAktuell: daten.einstellungen.grenzwert,
    erstelltAm: jetzt,
    erstelltAmAnzeige: `${formatDatum(jetzt, zeitzone)} ${formatUhrzeit(jetzt, zeitzone)}`,
    zeilen,
    zusammenfassung: zusammenfassung.proFritteuse,
    gesamt: zusammenfassung.gesamt,
  };
}

function kennzahlen(zeilen) {
  const messungen = zeilen.filter((z) => z.art === 'messung');
  const werte = messungen.map((z) => z.tpm);
  return {
    anzahlMessungen: messungen.length,
    tageMitMessung: new Set(messungen.map((z) => z.tag)).size,
    ueberschreitungen: messungen.filter((z) => z.ueberschritten).length,
    anzahlOelwechsel: zeilen.length - messungen.length,
    hoechsterTpm: werte.length ? werte.reduce((max, w) => (w > max ? w : max), -Infinity) : null,
    // in ganzen Zehnteln rechnen: sonst rundet die Gleitkomma-Summe gelegentlich um 0.1 falsch
    durchschnittTpm: werte.length ? Math.round(werte.reduce((summe, w) => summe + Math.round(w * 10), 0) / werte.length) / 10 : null,
  };
}

/**
 * Kennzahlen pro Fritteuse: alle aktiven Fritteusen (auch ohne Einträge – so fallen fehlende
 * Messungen auf) sowie deaktivierte, die im Zeitraum Einträge haben.
 */
function baueZusammenfassung(fritteusen, zeilen, tageImZeitraum) {
  const proId = new Map();
  for (const z of zeilen) {
    if (!proId.has(z.fritteuseId)) proId.set(z.fritteuseId, []);
    proId.get(z.fritteuseId).push(z);
  }
  const sortiert = fritteusen.slice().sort((a, b) => (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0));
  const proFritteuse = [];
  for (const f of sortiert) {
    const eigene = proId.get(f.id) ?? [];
    proId.delete(f.id);
    if (f.aktiv === false && eigene.length === 0) continue;
    proFritteuse.push({ fritteuseId: f.id, fritteuse: f.name, aktiv: f.aktiv !== false, tageImZeitraum, ...kennzahlen(eigene) });
  }
  // Einträge zu Fritteusen, die es nicht mehr gibt (sollte nicht vorkommen), nicht verschweigen.
  for (const [id, eigene] of proId) {
    proFritteuse.push({ fritteuseId: id, fritteuse: eigene[0].fritteuse, aktiv: false, tageImZeitraum, ...kennzahlen(eigene) });
  }
  const gesamt = { fritteuse: 'Total', tageImZeitraum, ...kennzahlen(zeilen) };
  return { proFritteuse, gesamt };
}
