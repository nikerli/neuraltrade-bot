// Tests der Exporte: gemeinsame Zeilen-/Kennzahlen-Berechnung, Excel-Datei (mit exceljs zurückgelesen)
// und PDF (Aufbau über die unkomprimierten Seiteninhalte geprüft).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

import { baueExportDaten, pruefeZeitraum, ortszeitRechner, MAX_TAGE } from '../server/export-daten.js';
import {
  erzeugeXlsx, xlsxDateiname, KOPF_ZEILE, KOPF_ZEILE_ZUSAMMENFASSUNG, BLATT_EINTRAEGE, BLATT_ZUSAMMENFASSUNG,
  FARBE_UEBERSCHRITTEN, FARBE_OELWECHSEL, SPALTEN, xmlSicher,
} from '../server/export-xlsx.js';
import { erzeugePdf, pdfDateiname, winAnsi } from '../server/export-pdf.js';
import { ApiFehler } from '../server/fehler.js';
import { starteServer } from '../server/server.js';
import { tagKey, formatDatum, formatUhrzeit, zeitTeile } from '../public/js/shared/zeit.js';

// ---------------------------------------------------------------------------------------------
// Testdaten

function daten(felder = {}) {
  return {
    version: 1,
    rev: 1,
    einstellungen: {
      betriebName: 'Restaurant Löwen', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich', grenzwert: 24,
      zeitzone: 'Europe/Zurich', kanalzuordnung: null,
    },
    fritteusen: [
      { id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true },
      { id: 'f2', name: 'Fritteuse 2', reihenfolge: 2, aktiv: true },
      { id: 'f3', name: 'Fritteuse 3', reihenfolge: 3, aktiv: true },
    ],
    messungen: [],
    oelwechsel: [],
    ...felder,
  };
}

let zaehler = 0;
const m = (fritteuseId, zeit, tpm, extra = {}) => ({
  id: `messung-${String(++zaehler).padStart(5, '0')}`, fritteuseId, zeit, tpm, temp: 170.5, grenzwert: 24, ueberschritten: tpm > 24,
  quelle: 'bluetooth', erstelltAm: zeit, ...extra,
});
const o = (fritteuseId, zeit, extra = {}) => ({
  id: `wechsel-${String(++zaehler).padStart(5, '0')}`, fritteuseId, zeit, erstelltAm: zeit, ...extra,
});

/** Kleiner, gemischter Bestand im Dezember 2026 (Winterzeit: Ortszeit = UTC+1). */
function beispiel() {
  return daten({
    messungen: [
      m('f2', '2026-12-01T07:20:00.000Z', 18.5, { visum: 'MK' }),
      m('f1', '2026-12-01T07:14:00.000Z', 26.3, { visum: 'MK' }),                        // überschritten
      m('f3', '2026-12-01T07:25:30.000Z', 21, { temp: null, quelle: 'manuell' }),
      m('f1', '2026-12-02T07:10:00.000Z', 9.5),
      m('f2', '2026-12-02T07:12:00.000Z', 24),                                            // genau Grenzwert: nicht überschritten
      m('f1', '2026-12-02T09:00:00.000Z', 33.3, { quelle: 'simulator' }),                 // Testdaten: nie im Export
      m('f3', '2026-12-02T09:30:00.000Z', 39.9, { geloescht: true, geloeschtAm: '2026-12-02T09:31:00.000Z' }),
    ],
    oelwechsel: [
      o('f1', '2026-12-01T13:05:00.000Z', { visum: 'AB', bemerkung: 'Öl komplett ersetzt' }),
      o('f2', '2026-12-02T13:00:00.000Z', { geloescht: true }),
    ],
  });
}

const JETZT = new Date('2026-12-03T09:41:00.000Z'); // 10:41 Ortszeit

async function liesXlsx(puffer) {
  const mappe = new ExcelJS.Workbook();
  await mappe.xlsx.load(puffer);
  return mappe;
}

const farbeVon = (zelle) => (zelle.fill && zelle.fill.type === 'pattern' && zelle.fill.pattern === 'solid' ? zelle.fill.fgColor.argb : null);

/** Texte aus den (unkomprimierten) Seiteninhalten eines pdfkit-PDFs. */
function pdfTexte(puffer) {
  const roh = puffer.toString('latin1');
  const dekoder = new TextDecoder('windows-1252');
  const texte = [];
  for (const [, inhalt] of roh.matchAll(/\[((?:<[0-9a-fA-F]*>|[-\d.\s])+)\]\s*TJ/g)) {
    const hex = [...inhalt.matchAll(/<([0-9a-fA-F]*)>/g)].map((treffer) => treffer[1]).join('');
    texte.push(dekoder.decode(Buffer.from(hex, 'hex')));
  }
  return texte;
}

const pdfSeiten = (puffer) => (puffer.toString('latin1').match(/\/Type \/Page(?![A-Za-z])/g) ?? []).length;
const anzahl = (text, muster) => (text.match(muster) ?? []).length;
// Füllfarben der hervorgehobenen Zeilen (#fbd3d3 hellrot, #d8e8f8 hellblau) als PDF-Operatoren
const ROT_FUELLUNG = /^0\.9843\d* 0\.8274\d* 0\.8274\d* scn$/gm;
const BLAU_FUELLUNG = /^0\.8470\d* 0\.9098\d* 0\.9725\d* scn$/gm;

// ---------------------------------------------------------------------------------------------
// Zeitraum

test('pruefeZeitraum: gültige und ungültige Angaben', () => {
  assert.deepEqual(pruefeZeitraum('2026-12-01', '2026-12-31'), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(pruefeZeitraum('2026-12-01', '2026-12-01'), { von: '2026-12-01', bis: '2026-12-01' });
  assert.deepEqual(pruefeZeitraum('2020-01-01', '2030-02-16'), { von: '2020-01-01', bis: '2030-02-16' }); // genau 3700 Tage
  assert.equal(MAX_TAGE, 3700);
  for (const [von, bis] of [
    [null, null], [undefined, '2026-12-01'], ['2026-12-01', null], ['', ''], ['01.12.2026', '31.12.2026'], ['2026-12-1', '2026-12-31'],
    ['2026-02-30', '2026-03-01'], ['2026-12-01', '2026-13-01'], ['2026-12-02', '2026-12-01'], ['2020-01-01', '2030-02-17'],
    ['2026-12-01T00:00', '2026-12-02'], [20261201, 20261231],
  ]) {
    assert.throws(() => pruefeZeitraum(von, bis), (e) => e instanceof ApiFehler && e.status === 400, `${von}..${bis}`);
  }
});

test('Zeitraum-Filter an den Tagesgrenzen in Europe/Zurich (inkl. 23:30 UTC → nächster lokaler Tag)', () => {
  const bestand = daten({
    messungen: [
      m('f1', '2026-11-30T22:59:59.999Z', 10),   // 30.11. 23:59 Ortszeit
      m('f1', '2026-11-30T23:00:00.000Z', 11),   // 01.12. 00:00 Ortszeit
      m('f2', '2026-11-30T23:30:00.000Z', 12),   // 01.12. 00:30 Ortszeit – in UTC noch der 30.11.!
      m('f1', '2026-12-01T22:59:59.000Z', 13),   // 01.12. 23:59 Ortszeit
      m('f1', '2026-12-01T23:00:00.000Z', 14),   // 02.12. 00:00 Ortszeit
    ],
    oelwechsel: [
      o('f3', '2026-11-30T23:30:00.000Z'),       // 01.12. 00:30 Ortszeit
      o('f3', '2026-12-01T23:30:00.000Z'),       // 02.12. 00:30 Ortszeit
    ],
  });
  const tpmAm = (von, bis) => baueExportDaten(bestand, von, bis, JETZT).zeilen.map((z) => (z.art === 'messung' ? z.tpm : 'W'));
  assert.deepEqual(tpmAm('2026-11-30', '2026-11-30'), [10]);
  assert.deepEqual(tpmAm('2026-12-01', '2026-12-01'), [11, 12, 'W', 13]);
  assert.deepEqual(tpmAm('2026-12-02', '2026-12-02'), [14, 'W']);
  assert.deepEqual(tpmAm('2026-11-30', '2026-12-02'), [10, 11, 12, 'W', 13, 14, 'W']);
  assert.deepEqual(tpmAm('2026-11-01', '2026-11-29'), []);

  const spaet = baueExportDaten(bestand, '2026-12-01', '2026-12-01', JETZT).zeilen.find((z) => z.tpm === 12);
  assert.equal(spaet.datum, '01.12.2026');
  assert.equal(spaet.uhrzeit, '00:30');
  assert.equal(spaet.tag, '2026-12-01');
  assert.equal(spaet.excelDatum.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(spaet.excelZeit, 30 / 1440);
});

test('Zeitraum-Filter: Sommerzeit, Zeitumstellung und andere Zeitzone', () => {
  const bestand = daten({
    messungen: [
      m('f1', '2026-06-30T21:30:00.000Z', 10),   // Sommerzeit (UTC+2): 30.06. 23:30
      m('f1', '2026-06-30T22:30:00.000Z', 11),   // 01.07. 00:30
      m('f1', '2026-03-28T23:30:00.000Z', 12),   // Tag der Umstellung auf Sommerzeit: 29.03. 00:30 (noch UTC+1)
      m('f1', '2026-03-29T21:30:00.000Z', 13),   // 29.03. 23:30 (schon UTC+2)
      m('f1', '2026-03-29T22:30:00.000Z', 14),   // 30.03. 00:30
    ],
  });
  const tpmAm = (d, von, bis = von) => baueExportDaten(d, von, bis, JETZT).zeilen.map((z) => z.tpm);
  assert.deepEqual(tpmAm(bestand, '2026-06-30'), [10]);
  assert.deepEqual(tpmAm(bestand, '2026-07-01'), [11]);
  assert.deepEqual(tpmAm(bestand, '2026-03-29'), [12, 13]);
  assert.deepEqual(tpmAm(bestand, '2026-03-30'), [14]);
  assert.equal(baueExportDaten(bestand, '2026-03-29', '2026-03-29', JETZT).zeilen[1].uhrzeit, '23:30');

  // dieselben Zeitpunkte in einer anderen Betriebs-Zeitzone fallen auf andere Tage
  const newYork = { ...bestand, einstellungen: { ...bestand.einstellungen, zeitzone: 'America/New_York' } };
  assert.deepEqual(tpmAm(newYork, '2026-06-30'), [10, 11]);
  assert.deepEqual(tpmAm(newYork, '2026-07-01'), []);
  // eine ungültige Zeitzone in den Daten führt nicht zum Absturz (es gilt Europe/Zurich)
  const kaputt = { ...bestand, einstellungen: { ...bestand.einstellungen, zeitzone: 'Nirgendwo/Nix' } };
  assert.deepEqual(tpmAm(kaputt, '2026-07-01'), [11]);
  assert.equal(baueExportDaten(kaputt, '2026-07-01', '2026-07-01', JETZT).zeitzone, 'Europe/Zurich');
});

test('Ortszeit im Export ist deckungsgleich mit shared/zeit.js (auch rund um Zeitumstellungen)', () => {
  const starts = ['2026-03-28T18:00:00Z', '2026-10-24T18:00:00Z', '2025-12-31T08:00:00Z', '2024-02-28T18:00:00Z', '2020-01-01T00:00:00Z'];
  for (const zone of ['Europe/Zurich', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland', 'UTC']) {
    const rechne = ortszeitRechner(zone);
    for (const start of starts) {
      for (let i = 0; i < 80; i++) {
        const ms = Date.parse(start) + i * 37 * 60000 + i * 1234;
        const zeit = new Date(ms);
        const lokal = rechne(ms);
        const hinweis = `${zone} ${zeit.toISOString()}`;
        assert.equal(lokal.tag, tagKey(zeit, zone), hinweis);
        assert.equal(lokal.datum, formatDatum(zeit, zone), hinweis);
        assert.equal(lokal.uhrzeit, formatUhrzeit(zeit, zone), hinweis);
        const teile = zeitTeile(zeit, zone);
        assert.equal(lokal.excelDatum.getTime(), Date.UTC(teile.jahr, teile.monat - 1, teile.tag), hinweis);
        assert.equal(lokal.excelZeit, (teile.stunde * 60 + teile.minute) / 1440, hinweis);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Zeilen und Zusammenfassung

test('Zeilen: aufsteigend nach Zeit, alle Felder, ohne Simulator- und gelöschte Einträge', () => {
  const d = baueExportDaten(beispiel(), '2026-12-01', '2026-12-31', JETZT);
  assert.equal(d.zeilen.length, 6);
  assert.deepEqual(d.zeilen.map((z) => `${z.datum} ${z.uhrzeit} ${z.fritteuse} ${z.eintrag}`), [
    '01.12.2026 08:14 Fritteuse 1 Messung',
    '01.12.2026 08:20 Fritteuse 2 Messung',
    '01.12.2026 08:25 Fritteuse 3 Messung',
    '01.12.2026 14:05 Fritteuse 1 Ölwechsel',
    '02.12.2026 08:10 Fritteuse 1 Messung',
    '02.12.2026 08:12 Fritteuse 2 Messung',
  ]);
  assert.ok(!d.zeilen.some((z) => z.tpm === 33.3 || z.tpm === 39.9), 'Simulator- und gelöschte Messungen fehlen');

  const [ueber, , hand, wechsel, , grenze] = d.zeilen;
  assert.deepEqual(
    { art: ueber.art, tpm: ueber.tpm, temp: ueber.temp, grenzwert: ueber.grenzwert, ueberschritten: ueber.ueberschritten, text: ueber.ueberschrittenText, erfassung: ueber.erfassung, visum: ueber.visum, bemerkung: ueber.bemerkung },
    { art: 'messung', tpm: 26.3, temp: 170.5, grenzwert: 24, ueberschritten: true, text: 'Ja', erfassung: 'Bluetooth', visum: 'MK', bemerkung: '' },
  );
  assert.deepEqual([hand.temp, hand.erfassung, hand.ueberschrittenText, hand.visum], [null, 'Manuell', 'Nein', '']);
  assert.deepEqual(
    { art: wechsel.art, tpm: wechsel.tpm, temp: wechsel.temp, grenzwert: wechsel.grenzwert, ueberschritten: wechsel.ueberschritten, text: wechsel.ueberschrittenText, erfassung: wechsel.erfassung, visum: wechsel.visum, bemerkung: wechsel.bemerkung },
    { art: 'oelwechsel', tpm: null, temp: null, grenzwert: null, ueberschritten: null, text: '–', erfassung: '–', visum: 'AB', bemerkung: 'Öl komplett ersetzt' },
  );
  assert.equal(grenze.ueberschrittenText, 'Nein');

  assert.equal(d.zeitraumAnzeige, '01.12.2026 – 31.12.2026');
  assert.equal(d.tageImZeitraum, 31);
  assert.equal(d.erstelltAmAnzeige, '03.12.2026 10:41');
  assert.equal(d.betriebName, 'Restaurant Löwen');
  assert.equal(d.grenzwertAktuell, 24);
});

test('Der Grenzwert-Stempel der Messung zählt, nicht der aktuelle Grenzwert', () => {
  const bestand = beispiel();
  bestand.einstellungen.grenzwert = 15; // nachträglich gesenkt
  const d = baueExportDaten(bestand, '2026-12-01', '2026-12-02', JETZT);
  assert.equal(d.grenzwertAktuell, 15);
  assert.deepEqual(d.zeilen.filter((z) => z.art === 'messung').map((z) => [z.grenzwert, z.ueberschrittenText]), [
    [24, 'Ja'], [24, 'Nein'], [24, 'Nein'], [24, 'Nein'], [24, 'Nein'],
  ]);
});

test('Zusammenfassung pro Fritteuse und Total', () => {
  const bestand = beispiel();
  bestand.fritteusen.push(
    { id: 'f4', name: 'Alte Fritteuse', reihenfolge: 4, aktiv: false },   // deaktiviert, aber mit Eintrag im Zeitraum
    { id: 'f5', name: 'Ganz alte', reihenfolge: 5, aktiv: false },        // deaktiviert, ohne Einträge → nicht aufgeführt
  );
  bestand.messungen.push(m('f4', '2026-12-03T07:00:00.000Z', 30), m('f1', '2026-12-01T16:00:00.000Z', 12.2));
  const d = baueExportDaten(bestand, '2026-12-01', '2026-12-07', JETZT);

  assert.deepEqual(d.zusammenfassung.map((k) => [k.fritteuse, k.aktiv]), [
    ['Fritteuse 1', true], ['Fritteuse 2', true], ['Fritteuse 3', true], ['Alte Fritteuse', false],
  ]);
  const [f1, f2, f3, f4] = d.zusammenfassung;
  assert.deepEqual(
    { n: f1.anzahlMessungen, tage: f1.tageMitMessung, zeitraum: f1.tageImZeitraum, ueber: f1.ueberschreitungen, wechsel: f1.anzahlOelwechsel, max: f1.hoechsterTpm, schnitt: f1.durchschnittTpm },
    { n: 3, tage: 2, zeitraum: 7, ueber: 1, wechsel: 1, max: 26.3, schnitt: 16 }, // (26.3 + 9.5 + 12.2) / 3 = 16.0
  );
  assert.deepEqual([f2.anzahlMessungen, f2.tageMitMessung, f2.ueberschreitungen, f2.anzahlOelwechsel, f2.hoechsterTpm, f2.durchschnittTpm], [2, 2, 0, 0, 24, 21.3]);
  assert.deepEqual([f3.anzahlMessungen, f3.tageMitMessung, f3.hoechsterTpm, f3.durchschnittTpm], [1, 1, 21, 21]);
  assert.deepEqual([f4.anzahlMessungen, f4.ueberschreitungen, f4.hoechsterTpm], [1, 1, 30]);
  assert.deepEqual(
    { n: d.gesamt.anzahlMessungen, tage: d.gesamt.tageMitMessung, zeitraum: d.gesamt.tageImZeitraum, ueber: d.gesamt.ueberschreitungen, wechsel: d.gesamt.anzahlOelwechsel, max: d.gesamt.hoechsterTpm },
    { n: 7, tage: 3, zeitraum: 7, ueber: 2, wechsel: 1, max: 30 },
  );

  // ohne Einträge: aktive Fritteusen stehen trotzdem da (fehlende Messungen fallen auf)
  const leer = baueExportDaten(bestand, '2026-10-01', '2026-10-02', JETZT);
  assert.deepEqual(leer.zeilen, []);
  assert.deepEqual(leer.zusammenfassung.map((k) => [k.fritteuse, k.anzahlMessungen, k.tageMitMessung, k.tageImZeitraum, k.hoechsterTpm, k.durchschnittTpm]), [
    ['Fritteuse 1', 0, 0, 2, null, null], ['Fritteuse 2', 0, 0, 2, null, null], ['Fritteuse 3', 0, 0, 2, null, null],
  ]);
});

// ---------------------------------------------------------------------------------------------
// Excel

test('Excel: Blätter, Titelblock, Kopfzeile, Zeilen mit echten Datums-/Zeit-Zellen und Hervorhebung', async () => {
  const d = baueExportDaten(beispiel(), '2026-12-01', '2026-12-31', JETZT);
  const puffer = await erzeugeXlsx(d);
  assert.ok(Buffer.isBuffer(puffer));
  assert.equal(puffer.subarray(0, 2).toString('latin1'), 'PK');
  const mappe = await liesXlsx(puffer);
  assert.deepEqual(mappe.worksheets.map((b) => b.name), ['Frittieröl-Kontrolle', 'Zusammenfassung']);
  assert.equal(BLATT_EINTRAEGE, 'Frittieröl-Kontrolle');
  assert.equal(BLATT_ZUSAMMENFASSUNG, 'Zusammenfassung');

  const blatt = mappe.getWorksheet(BLATT_EINTRAEGE);
  // Titelblock
  assert.match(blatt.getCell('A1').value, /^Frittieröl-Kontrolle/);
  assert.deepEqual(
    [2, 3, 4, 5].map((z) => [blatt.getCell(z, 1).value, blatt.getCell(z, 3).value]),
    [
      ['Betrieb', 'Restaurant Löwen, Hauptstrasse 1, 8000 Zürich'],
      ['Zeitraum', '01.12.2026 – 31.12.2026'],
      ['Erstellt am', '03.12.2026 10:41'],
      ['Grenzwert aktuell', 24],
    ],
  );
  // Kopfzeile: fett, gefüllt, fixiert, mit Autofilter
  const kopf = blatt.getRow(KOPF_ZEILE);
  assert.deepEqual(
    SPALTEN.map((_, i) => kopf.getCell(i + 1).value),
    ['Datum', 'Uhrzeit', 'Fritteuse', 'Eintrag', 'TPM-Wert (%)', 'Temperatur (°C)', 'Grenzwert (%)', 'Grenzwert überschritten', 'Erfassung', 'Visum', 'Bemerkung'],
  );
  for (let s = 1; s <= SPALTEN.length; s++) {
    assert.equal(kopf.getCell(s).font.bold, true);
    assert.ok(farbeVon(kopf.getCell(s)), 'Kopfzelle ist gefüllt');
  }
  assert.equal(blatt.views[0].state, 'frozen');
  assert.equal(blatt.views[0].ySplit, KOPF_ZEILE);
  assert.equal(blatt.autoFilter, `A${KOPF_ZEILE}:K${KOPF_ZEILE + 6}`);
  assert.ok(blatt.getColumn(3).width >= 20 && blatt.getColumn(11).width >= 40, 'sinnvolle Spaltenbreiten');

  // eine Zeile pro Eintrag
  assert.equal(blatt.rowCount, KOPF_ZEILE + 6);
  const zeile = (n) => blatt.getRow(KOPF_ZEILE + n);
  const werte = (n) => SPALTEN.map((_, i) => zeile(n).getCell(i + 1).value);

  // 1. Zeile: Messung mit überschrittenem Grenzwert
  const erste = werte(1);
  assert.ok(erste[0] instanceof Date, 'Datum ist ein echtes Excel-Datum');
  assert.equal(erste[0].toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(zeile(1).getCell(1).numFmt, 'dd.mm.yyyy');
  assert.equal(zeile(1).getCell(2).numFmt, 'hh:mm');
  // Uhrzeit ist eine echte Excel-Zeit: Bruchteil eines Tages (exceljs liefert ihn als Datum am Tag 0)
  const zeit = erste[1];
  assert.ok(zeit instanceof Date);
  assert.equal(zeit.getUTCHours() * 60 + zeit.getUTCMinutes(), 8 * 60 + 14);
  assert.deepEqual(erste.slice(2), ['Fritteuse 1', 'Messung', 26.3, 170.5, 24, 'Ja', 'Bluetooth', 'MK', null]);
  for (const s of [5, 6, 7]) {
    assert.equal(typeof zeile(1).getCell(s).value, 'number');
    assert.equal(zeile(1).getCell(s).numFmt, '0.0');
  }
  for (let s = 1; s <= SPALTEN.length; s++) assert.equal(farbeVon(zeile(1).getCell(s)), FARBE_UEBERSCHRITTEN, `Spalte ${s} hellrot`);
  assert.equal(zeile(1).getCell(8).font.bold, true);

  // 2. Zeile: normale Messung ohne Hervorhebung
  assert.deepEqual(werte(2).slice(2), ['Fritteuse 2', 'Messung', 18.5, 170.5, 24, 'Nein', 'Bluetooth', 'MK', null]);
  for (let s = 1; s <= SPALTEN.length; s++) assert.equal(farbeVon(zeile(2).getCell(s)), null);

  // 3. Zeile: manuelle Messung ohne Temperatur
  assert.deepEqual(werte(3).slice(2), ['Fritteuse 3', 'Messung', 21, null, 24, 'Nein', 'Manuell', null, null]);

  // 4. Zeile: Ölwechsel hellblau, mit Bemerkung
  const wechsel = werte(4);
  assert.equal(wechsel[0].toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(wechsel[1].getUTCHours() * 60 + wechsel[1].getUTCMinutes(), 14 * 60 + 5);
  assert.deepEqual(wechsel.slice(2), ['Fritteuse 1', 'Ölwechsel', null, null, null, '–', '–', 'AB', 'Öl komplett ersetzt']);
  for (let s = 1; s <= SPALTEN.length; s++) assert.equal(farbeVon(zeile(4).getCell(s)), FARBE_OELWECHSEL, `Spalte ${s} hellblau`);

  // 6. Zeile: genau auf dem Grenzwert → keine Hervorhebung
  assert.deepEqual(werte(6).slice(2, 8), ['Fritteuse 2', 'Messung', 24, 170.5, 24, 'Nein']);
  assert.equal(farbeVon(zeile(6).getCell(1)), null);
  assert.equal(werte(6)[0].toISOString(), '2026-12-02T00:00:00.000Z');

  // Simulator-Wert und gelöschte Messung stehen nirgends
  const alle = [];
  blatt.eachRow((r) => r.eachCell((z) => alle.push(z.value)));
  assert.ok(!alle.includes(33.3) && !alle.includes(39.9));
  assert.notEqual(FARBE_UEBERSCHRITTEN, FARBE_OELWECHSEL);
});

test('Excel: Blatt «Zusammenfassung» mit den Kennzahlen pro Fritteuse', async () => {
  const d = baueExportDaten(beispiel(), '2026-12-01', '2026-12-07', JETZT);
  const blatt = (await liesXlsx(await erzeugeXlsx(d))).getWorksheet(BLATT_ZUSAMMENFASSUNG);
  const zeile = (n) => [1, 2, 3, 4, 5, 6, 7, 8].map((s) => blatt.getRow(n).getCell(s).value);
  assert.deepEqual(zeile(KOPF_ZEILE_ZUSAMMENFASSUNG), [
    'Fritteuse', 'Anzahl Messungen', 'Tage mit Messung', 'Tage im Zeitraum', 'Überschreitungen', 'Anzahl Ölwechsel',
    'Höchster TPM-Wert (%)', 'Durchschnitt TPM (%)',
  ]);
  assert.deepEqual(zeile(KOPF_ZEILE_ZUSAMMENFASSUNG + 1), ['Fritteuse 1', 2, 2, 7, 1, 1, 26.3, 17.9]);
  assert.deepEqual(zeile(KOPF_ZEILE_ZUSAMMENFASSUNG + 2), ['Fritteuse 2', 2, 2, 7, 0, 0, 24, 21.3]);
  assert.deepEqual(zeile(KOPF_ZEILE_ZUSAMMENFASSUNG + 3), ['Fritteuse 3', 1, 1, 7, 0, 0, 21, 21]);
  assert.deepEqual(zeile(KOPF_ZEILE_ZUSAMMENFASSUNG + 4), ['Total', 5, 2, 7, 1, 1, 26.3, 19.9]);
  assert.equal(farbeVon(blatt.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 1).getCell(5)), FARBE_UEBERSCHRITTEN);
  assert.equal(farbeVon(blatt.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 2).getCell(5)), null);
  assert.match(blatt.getCell('B3').value, /01\.12\.2026 – 07\.12\.2026 \(7 Tage\)/);
});

test('Excel: leerer Zeitraum und Texte, die wie Formeln aussehen', async () => {
  const leer = baueExportDaten(beispiel(), '2026-10-01', '2026-10-31', JETZT);
  const blatt = (await liesXlsx(await erzeugeXlsx(leer))).getWorksheet(BLATT_EINTRAEGE);
  assert.equal(blatt.getCell(KOPF_ZEILE + 1, 1).value, 'Keine Einträge im gewählten Zeitraum.');
  assert.equal(blatt.autoFilter, `A${KOPF_ZEILE}:K${KOPF_ZEILE}`);

  // Benutzertexte werden als Text gespeichert, nie als Formel ausgeführt
  const bestand = daten({
    fritteusen: [{ id: 'f1', name: '=1+1', reihenfolge: 1, aktiv: true }],
    oelwechsel: [o('f1', '2026-12-01T10:00:00.000Z', { bemerkung: '=HYPERLINK("http://x")', visum: '@AB' })],
  });
  bestand.einstellungen.betriebName = '';
  bestand.einstellungen.betriebAdresse = '';
  const mappe = await liesXlsx(await erzeugeXlsx(baueExportDaten(bestand, '2026-12-01', '2026-12-01', JETZT)));
  const z = mappe.getWorksheet(BLATT_EINTRAEGE).getRow(KOPF_ZEILE + 1);
  assert.equal(z.getCell(3).value, '=1+1');
  assert.equal(z.getCell(3).type, ExcelJS.ValueType.String);
  assert.equal(z.getCell(11).value, '=HYPERLINK("http://x")');
  assert.equal(z.getCell(11).type, ExcelJS.ValueType.String);
  assert.equal(z.getCell(10).value, '@AB');
  assert.equal(mappe.getWorksheet(BLATT_EINTRAEGE).getCell(2, 3).value, '–', 'ohne Betriebsangaben steht ein Strich');
});

test('Excel und PDF: Steuerzeichen und XML-Sonderzeichen in den Daten machen die Dateien nicht unlesbar', async () => {
  const z = (...codes) => String.fromCodePoint(...codes);
  // So etwas kommt über die API nicht herein (Texte werden bereinigt) – wohl aber über eine von Hand
  // bearbeitete Datendatei. Der Export muss trotzdem eine gültige Datei liefern.
  const bestand = daten({
    fritteusen: [{ id: 'f1', name: `F<1> & "Fisch"${z(0)}${z(0x0b)}${z(0xffff)}`, reihenfolge: 1, aktiv: true }],
    messungen: [m('f1', '2026-12-01T07:00:00.000Z', 25, { visum: `M${z(7)}K` })],
    oelwechsel: [o('f1', '2026-12-01T08:00:00.000Z', { bemerkung: `Zeile 1${z(10)}Zeile 2 ${z(0x1b)}[0m <script>]]>${z(0xd800)}` })],
  });
  bestand.einstellungen.betriebName = `Löwen <b>&'${z(1)}${z(0x1f)}${z(0xfffe)}`;
  const d = baueExportDaten(bestand, '2026-12-01', '2026-12-01', JETZT);

  const mappe = await liesXlsx(await erzeugeXlsx(d)); // wirft bei ungültigem XML
  const blatt = mappe.getWorksheet(BLATT_EINTRAEGE);
  assert.equal(blatt.getCell(2, 3).value, "Löwen <b>&', Hauptstrasse 1, 8000 Zürich");
  assert.equal(blatt.getRow(KOPF_ZEILE + 1).getCell(3).value, 'F<1> & "Fisch"');
  assert.equal(blatt.getRow(KOPF_ZEILE + 1).getCell(10).value, 'MK');
  assert.equal(blatt.getRow(KOPF_ZEILE + 2).getCell(11).value, `Zeile 1${z(10)}Zeile 2 [0m <script>]]>${z(0xfffd)}`);
  assert.equal(mappe.getWorksheet(BLATT_ZUSAMMENFASSUNG).getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 1).getCell(1).value, 'F<1> & "Fisch"');
  assert.equal(xmlSicher(`a${z(0)}b${z(9)}c${z(0xfffe)}${z(0x1f35f)}`), `ab${z(9)}c${z(0x1f35f)}`);
  assert.equal(xmlSicher(12.5), 12.5);
  assert.equal(xmlSicher(null), null);

  const pdf = await erzeugePdf(d, { komprimieren: false });
  assert.equal(pdfSeiten(pdf), 1);
  assert.ok(pdfTexte(pdf).some((t) => t.includes('F<1> & "Fisch"')));
});

// ---------------------------------------------------------------------------------------------
// PDF

test('PDF: beginnt mit %PDF, hat Seiten und enthält alle Pflichtangaben', async () => {
  const d = baueExportDaten(beispiel(), '2026-12-01', '2026-12-31', JETZT);
  const komprimiert = await erzeugePdf(d);
  assert.ok(Buffer.isBuffer(komprimiert));
  assert.equal(komprimiert.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(komprimiert.subarray(-16).toString('latin1'), /%%EOF\s*$/);
  assert.ok(pdfSeiten(komprimiert) > 0);
  assert.equal(pdfSeiten(komprimiert), 1);
  assert.match(komprimiert.toString('latin1'), /\/MediaBox \[0 0 595\.28 841\.89\]/, 'A4 hoch');

  const lesbar = await erzeugePdf(d, { komprimieren: false });
  assert.ok(lesbar.length > komprimiert.length, 'Standard ist komprimiert');
  const texte = pdfTexte(lesbar);
  const alles = texte.join('\n');
  for (const pflicht of [
    'Frittieröl-Kontrolle – Nachweis Selbstkontrolle',
    'Restaurant Löwen', 'Hauptstrasse 1', '8000 Zürich',
    '01.12.2026 – 31.12.2026',
    'Erstellt am 03.12.2026 10:41',
    'testo 270 BT (Bluetooth)',
    '24.0 % TPM · gesetzlicher Höchstwert Schweiz: 27 % polare Anteile',
    'Legende:', 'Ölwechsel erfasst',
    'Zusammenfassung pro Fritteuse',
    'Messungen und Ölwechsel (6 Einträge)',
    'Datum', 'Uhrzeit', 'Fritteuse', 'Eintrag', 'TPM %', 'Temp. °C', 'Grenzwert %', 'Überschritten', 'Erfassung', 'Visum',
    'Bemerkung: Öl komplett ersetzt',
    'Ort, Datum', 'Unterschrift verantwortliche Person',
    'Seite 1 von 1',
    'Frittieröl-Kontrolle · erstellt am 03.12.2026 10:41',
  ]) {
    assert.ok(texte.includes(pflicht), `Text fehlt im PDF: ${pflicht}`);
  }
  assert.ok(texte.some((t) => t.startsWith('Messgerät:')));
  assert.ok(texte.some((t) => t.startsWith('Grenzwert (aktuell):')));
  // Werte der Zeilen
  for (const wert of ['08:14', '26.3', '18.5', '170.5', 'Ja', 'Nein', 'Bluetooth', 'Manuell', 'MK', 'AB', 'Ölwechsel']) {
    assert.ok(texte.includes(wert), `Wert fehlt im PDF: ${wert}`);
  }
  assert.equal(texte.filter((t) => t === 'Ja').length, 1, 'genau eine Überschreitung');
  // Simulator- und gelöschte Einträge kommen nicht vor
  assert.ok(!alles.includes('33.3') && !alles.includes('39.9'));
  assert.ok(!alles.includes(String.fromCodePoint(0xdf)), 'kein Eszett');

  // Hervorhebung: Legende (je 1 Muster) + 1 überschrittene Messung (hellrot) + 1 Ölwechsel (hellblau)
  const roh = lesbar.toString('latin1');
  assert.equal(anzahl(roh, ROT_FUELLUNG), 2);
  assert.equal(anzahl(roh, BLAU_FUELLUNG), 2);
  // fette Schrift wird verwendet (u.a. für «Ja»)
  assert.match(roh, /\/BaseFont \/Helvetica-Bold/);
  assert.match(roh, /\/Lang \(de-CH\)/);
});

test('PDF: leerer Zeitraum zeigt einen klaren Hinweis', async () => {
  const d = baueExportDaten(beispiel(), '2026-10-01', '2026-10-31', JETZT);
  const pdf = await erzeugePdf(d, { komprimieren: false });
  const texte = pdfTexte(pdf);
  assert.ok(texte.includes('Keine Einträge im gewählten Zeitraum.'));
  assert.ok(texte.includes('Messungen und Ölwechsel (0 Einträge)'));
  assert.ok(texte.includes('Seite 1 von 1'));
  assert.ok(texte.includes('Unterschrift verantwortliche Person'));
  assert.equal(pdfSeiten(pdf), 1);
  const roh = pdf.toString('latin1');
  assert.equal(anzahl(roh, ROT_FUELLUNG), 1, 'nur das Muster in der Legende');
  assert.equal(anzahl(roh, BLAU_FUELLUNG), 1);
});

test('PDF: viele Einträge → mehrere Seiten, Tabellenkopf und Fusszeile auf jeder Seite', async () => {
  const messungen = [];
  const oelwechsel = [];
  for (let tag = 0; tag < 60; tag++) {
    for (let f = 1; f <= 3; f++) {
      const zeit = new Date(Date.UTC(2026, 8, 1 + tag, 6, 10 + f)).toISOString();
      const tpm = 10 + ((tag * 3 + f * 5) % 17);
      messungen.push(m(`f${f}`, zeit, tpm, { visum: 'MK' }));
      if (tpm > 24) oelwechsel.push(o(`f${f}`, new Date(Date.UTC(2026, 8, 1 + tag, 13, f)).toISOString(), { bemerkung: tag % 2 ? 'Öl gewechselt, Becken gereinigt' : undefined }));
    }
  }
  messungen.push(m('f1', '2026-09-15T10:00:00.000Z', 35.5, { quelle: 'simulator' }));
  const d = baueExportDaten(daten({ messungen, oelwechsel }), '2026-09-01', '2026-10-31', JETZT);
  const ueberschritten = d.zeilen.filter((z) => z.ueberschritten).length;
  assert.equal(d.zeilen.length, 180 + oelwechsel.length);
  assert.ok(ueberschritten > 5 && oelwechsel.length === ueberschritten);

  const pdf = await erzeugePdf(d, { komprimieren: false });
  const seiten = pdfSeiten(pdf);
  assert.ok(seiten >= 4 && seiten <= 8, `Seitenzahl plausibel: ${seiten}`);
  const texte = pdfTexte(pdf);
  // Tabellenkopf der Haupttabelle auf jeder Seite
  assert.equal(texte.filter((t) => t === 'Uhrzeit').length, seiten);
  assert.equal(texte.filter((t) => t === 'Überschritten').length, seiten);
  // Fusszeile auf jeder Seite, fortlaufend nummeriert
  for (let s = 1; s <= seiten; s++) assert.ok(texte.includes(`Seite ${s} von ${seiten}`), `Seite ${s}`);
  assert.equal(texte.filter((t) => t === 'Frittieröl-Kontrolle · erstellt am 03.12.2026 10:41').length, seiten);
  // Kopfzeile der Folgeseiten nennt Betrieb und Zeitraum
  assert.equal(texte.filter((t) => t === 'Restaurant Löwen · 01.09.2026 – 31.10.2026').length, seiten - 1);
  // jede Zeile ist da: Datum pro Eintrag, «Ja» pro Überschreitung, Unterschrift genau einmal am Ende
  assert.equal(texte.filter((t) => /^\d{2}\.\d{2}\.2026$/.test(t)).length, d.zeilen.length);
  assert.equal(texte.filter((t) => t === 'Ja').length, ueberschritten);
  assert.equal(texte.filter((t) => t === 'Unterschrift verantwortliche Person').length, 1);
  assert.ok(!texte.includes('35.5'), 'Simulator-Messung fehlt');
  const roh = pdf.toString('latin1');
  assert.equal(anzahl(roh, ROT_FUELLUNG), 1 + ueberschritten);
  assert.equal(anzahl(roh, BLAU_FUELLUNG), 1 + oelwechsel.length);
});

test('PDF: die Unterschrift steht nie allein auf einer Seite', async () => {
  /** Texte pro Seite (jede Seite hat genau einen Inhalts-Strom, in Seitenreihenfolge). */
  const seitenTexte = (puffer) => [...puffer.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)]
    .map((treffer) => treffer[1])
    .filter((inhalt) => inhalt.includes(' TJ'))
    .map((inhalt) => pdfTexte(Buffer.from(inhalt, 'latin1')));
  const istDatum = (text) => /^\d{2}\.\d{2}\.2026$/.test(text);

  let mehrseitig = 0;
  for (let n = 0; n <= 75; n++) {
    const messungen = Array.from({ length: n }, (_, i) => m(`f${(i % 3) + 1}`, new Date(Date.UTC(2026, 8, 1 + Math.floor(i / 3), 6, 10 + (i % 3))).toISOString(), 12 + (i % 9)));
    const d = baueExportDaten(daten({ messungen }), '2026-09-01', '2026-09-30', JETZT);
    assert.equal(d.zeilen.length, n);
    const pdf = await erzeugePdf(d, { komprimieren: false });
    const seiten = seitenTexte(pdf);
    assert.equal(seiten.length, pdfSeiten(pdf), `n=${n}`);
    const letzte = seiten.at(-1);
    assert.ok(letzte.includes('Unterschrift verantwortliche Person'), `n=${n}: Unterschrift auf der letzten Seite`);
    assert.ok(letzte.includes(`Seite ${seiten.length} von ${seiten.length}`), `n=${n}`);
    const zeilenAufLetzter = letzte.filter(istDatum).length;
    if (n === 0) assert.ok(letzte.includes('Keine Einträge im gewählten Zeitraum.'));
    else assert.ok(zeilenAufLetzter >= Math.min(3, n), `n=${n}: nur ${zeilenAufLetzter} Zeilen bei der Unterschrift`);
    if (seiten.length > 1) {
      mehrseitig += 1;
      assert.ok(letzte.includes('Uhrzeit'), `n=${n}: Tabellenkopf auch auf der letzten Seite`);
    }
    // keine Zeile geht beim Umbruch verloren oder erscheint doppelt
    assert.equal(seiten.flat().filter(istDatum).length, n, `n=${n}`);
  }
  assert.ok(mehrseitig > 20, 'der Test deckt auch mehrseitige Dokumente ab');
});

test('PDF: Zeichen ausserhalb von WinAnsi werden ersetzt, lange Texte sprengen nichts', async () => {
  const z = (...codes) => String.fromCodePoint(...codes);
  assert.equal(winAnsi(`Öl – «Test» · 24 °C € ${z(0x2026)}`), `Öl – «Test» · 24 °C € ${z(0x2026)}`);
  assert.equal(winAnsi(`Fritteuse ${z(0x1f35f)} ${z(0x6cb9)} ${z(0x15f)}`), 'Fritteuse ? ? ?');
  assert.equal(winAnsi(null), '');
  assert.equal(winAnsi(`a${z(0x09)}b${z(0x07)}c`), 'a b?c');

  const bestand = daten({
    fritteusen: [{ id: 'f1', name: `Fritteuse ${z(0x1f35f)} ${'sehr lang '.repeat(4).trim()}`, reihenfolge: 1, aktiv: true }],
    messungen: [m('f1', '2026-12-01T07:00:00.000Z', 25, { visum: 'WWWWWWWWWWWW' })],
    oelwechsel: [o('f1', '2026-12-01T08:00:00.000Z', { bemerkung: `${'Sehr lange Bemerkung '.repeat(9)}${z(0x6cb9)}`.slice(0, 200), visum: 'MK' })],
  });
  bestand.einstellungen.betriebName = `${'Gasthaus zum sehr langen Namen '.repeat(3)}${z(0x15f)}`;
  bestand.einstellungen.betriebAdresse = '';
  const pdf = await erzeugePdf(baueExportDaten(bestand, '2026-12-01', '2026-12-01', JETZT), { komprimieren: false });
  assert.equal(pdfSeiten(pdf), 1);
  const alles = pdfTexte(pdf).join('\n');
  assert.match(alles, /Fritteuse \?/);
  assert.match(alles, /Bemerkung: Sehr lange Bemerkung/);

  // ganz ohne Betriebsangaben
  bestand.einstellungen.betriebName = '';
  const ohne = await erzeugePdf(baueExportDaten(bestand, '2026-12-01', '2026-12-01', JETZT));
  assert.equal(ohne.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('Dateinamen', () => {
  assert.equal(xlsxDateiname('2026-12-01', '2026-12-31'), 'Frittieroel-Kontrolle_2026-12-01_2026-12-31.xlsx');
  assert.equal(pdfDateiname('2026-12-01', '2026-12-31'), 'Frittieroel-Kontrolle_2026-12-01_2026-12-31.pdf');
});

// ---------------------------------------------------------------------------------------------
// Ende zu Ende über den Server

function hole(url, { methode = 'GET', json } = {}) {
  return new Promise((resolve, reject) => {
    const ziel = new URL(url);
    const daten = json === undefined ? null : Buffer.from(JSON.stringify(json));
    const req = http.request({
      host: ziel.hostname, port: ziel.port, path: ziel.pathname + ziel.search, method: methode, agent: false,
      headers: daten ? { 'Content-Type': 'application/json', 'Content-Length': daten.length } : {},
    }, (res) => {
      const teile = [];
      res.on('data', (teil) => teile.push(teil));
      res.on('end', () => resolve({ status: res.statusCode, kopf: res.headers, puffer: Buffer.concat(teile) }));
    });
    req.on('error', reject);
    req.end(daten ?? undefined);
  });
}

test('Ende zu Ende: über die API erfasste Einträge erscheinen richtig in Excel und PDF', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fk-export-'));
  const server = await starteServer({ port: 0, host: '127.0.0.1', dataDir, still: true, zugangscode: '', env: {} });
  t.after(async () => {
    await server.schliessen();
    await fs.rm(dataDir, { recursive: true, force: true });
  });
  const sende = async (pfad, json, methode = 'POST') => {
    const antwort = await hole(server.url + pfad, { methode, json });
    assert.ok(antwort.status === 200 || antwort.status === 201, `${pfad}: ${antwort.status} ${antwort.puffer}`);
    return JSON.parse(antwort.puffer.toString('utf8'));
  };

  await sende('/api/einstellungen', { betriebName: 'Restaurant Löwen', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich' }, 'PUT');
  // Zeitpunkte in der Vergangenheit (2024), damit der Test unabhängig vom heutigen Datum ist
  await sende('/api/messungen', { id: 'e2e-messung-1', fritteuseId: 'f1', zeit: '2024-11-30T07:14:00.000Z', tpm: 19.5, temp: 172, quelle: 'bluetooth', visum: 'MK' });
  await sende('/api/messungen', { id: 'e2e-messung-2', fritteuseId: 'f2', zeit: '2024-11-30T23:30:00.000Z', tpm: 27.5, temp: 168.2, quelle: 'bluetooth' }); // 01.12. 00:30 Ortszeit
  await sende('/api/messungen', { id: 'e2e-messung-3', fritteuseId: 'f3', zeit: '2024-12-01T07:20:00.000Z', tpm: 12, temp: null, quelle: 'manuell' });
  await sende('/api/messungen', { id: 'e2e-messung-4', fritteuseId: 'f1', zeit: '2024-12-01T07:25:00.000Z', tpm: 38, temp: 180, quelle: 'simulator' });
  await sende('/api/oelwechsel', { id: 'e2e-wechsel-1', fritteuseId: 'f2', zeit: '2024-12-01T09:00:00.000Z', bemerkung: 'nach Überschreitung', visum: 'AB' });
  const geloescht = await sende('/api/messungen', { id: 'e2e-messung-5', fritteuseId: 'f3', zeit: '2024-12-01T10:00:00.000Z', tpm: 31, temp: 170, quelle: 'bluetooth' });
  assert.equal(geloescht.messung.ueberschritten, true);
  await sende('/api/messungen/e2e-messung-5', undefined, 'DELETE');

  // Export nur für den 01.12.2024 (Ortszeit)
  const xlsx = await hole(`${server.url}/api/export.xlsx?von=2024-12-01&bis=2024-12-01`);
  assert.equal(xlsx.status, 200);
  assert.equal(xlsx.kopf['content-disposition'], 'attachment; filename="Frittieroel-Kontrolle_2024-12-01_2024-12-01.xlsx"');
  const blatt = (await liesXlsx(xlsx.puffer)).getWorksheet(BLATT_EINTRAEGE);
  assert.equal(blatt.rowCount, KOPF_ZEILE + 3);
  const zeilen = [1, 2, 3].map((n) => SPALTEN.map((_, i) => blatt.getRow(KOPF_ZEILE + n).getCell(i + 1).value));
  assert.deepEqual(zeilen.map((z) => z.slice(2)), [
    ['Fritteuse 2', 'Messung', 27.5, 168.2, 24, 'Ja', 'Bluetooth', null, null],
    ['Fritteuse 3', 'Messung', 12, null, 24, 'Nein', 'Manuell', null, null],
    ['Fritteuse 2', 'Ölwechsel', null, null, null, '–', '–', 'AB', 'nach Überschreitung'],
  ]);
  // die Messung von 23:30 UTC gehört zum 01.12. und steht um 00:30 Ortszeit
  assert.equal(zeilen[0][0].toISOString(), '2024-12-01T00:00:00.000Z');
  assert.equal(zeilen[0][1].getUTCHours() * 60 + zeilen[0][1].getUTCMinutes(), 30);
  assert.equal(farbeVon(blatt.getRow(KOPF_ZEILE + 1).getCell(1)), FARBE_UEBERSCHRITTEN);
  assert.equal(farbeVon(blatt.getRow(KOPF_ZEILE + 3).getCell(1)), FARBE_OELWECHSEL);

  // am 30.11. steht nur die Morgen-Messung
  const vortag = (await liesXlsx((await hole(`${server.url}/api/export.xlsx?von=2024-11-30&bis=2024-11-30`)).puffer)).getWorksheet(BLATT_EINTRAEGE);
  assert.equal(vortag.rowCount, KOPF_ZEILE + 1);
  assert.equal(vortag.getRow(KOPF_ZEILE + 1).getCell(5).value, 19.5);

  const pdf = await hole(`${server.url}/api/export.pdf?von=2024-11-30&bis=2024-12-01`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.kopf['content-type'], 'application/pdf');
  assert.equal(pdf.kopf['content-disposition'], 'attachment; filename="Frittieroel-Kontrolle_2024-11-30_2024-12-01.pdf"');
  assert.equal(pdf.puffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdfSeiten(pdf.puffer) > 0);
});
