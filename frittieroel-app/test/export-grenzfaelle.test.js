// Grenzfälle der Exporte:
// - Zeitraum-Filter exakt an den Tagesgrenzen der Zeitumstellung (Tag mit 23 und mit 25 Stunden),
//   am Schalttag und am Jahreswechsel in Europe/Zurich
// - ein realistischer Bestand (drei Wochen, 60+ Einträge, Überschreitungen, Ölwechsel, lange Namen mit
//   Umlauten): Das PDF wird geometrisch geprüft – kein Text ragt über den Rand, keine zwei Texte auf
//   derselben Zeile überlappen sich, Kopf- und Fusszeile stehen auf jeder Seite. Die Excel-Datei wird
//   auf Spaltenbreiten, Umbruch, echte Datums-/Zeit-Zellen und Hervorhebung geprüft.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

import { baueExportDaten } from '../server/export-daten.js';
import {
  erzeugeXlsx, breiteFuer, KOPF_ZEILE, KOPF_ZEILE_ZUSAMMENFASSUNG, BLATT_EINTRAEGE, BLATT_ZUSAMMENFASSUNG,
  FARBE_UEBERSCHRITTEN, FARBE_OELWECHSEL, SPALTEN,
} from '../server/export-xlsx.js';
import { erzeugePdf } from '../server/export-pdf.js';
import { tagKey, anzahlTage } from '../public/js/shared/zeit.js';

// ---------------------------------------------------------------------------------------------
// Testdaten

const JETZT = new Date('2026-12-01T18:30:00.000Z');
// Die App selbst schreibt nie ein Eszett; Benutzer (z.B. mit deutscher Tastatur) können es aber eingeben.
const ESZETT = String.fromCodePoint(0xdf);

function bestand(felder = {}) {
  return {
    version: 1,
    rev: 1,
    einstellungen: { betriebName: 'Restaurant Löwen', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich', grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null },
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
const o = (fritteuseId, zeit, extra = {}) => ({ id: `wechsel-${String(++zaehler).padStart(5, '0')}`, fritteuseId, zeit, erstelltAm: zeit, ...extra });

const NAME_KURZ = 'Fritteuse 1 – Pommes';                        // 20 Zeichen: soll im PDF auf eine Zeile passen
const NAME_LANG = 'Fritteuse «Gemüse & Frühlingsrollen» h.';     // 39 Zeichen
const NAME_MAX = 'Öl-Fritteuse Süd, Zürcher Fischknusperli';    // 40 Zeichen (Obergrenze)
const BEMERKUNG_LANG = 'Öl komplett gewechselt, Fritteuse gereinigt und Heizstäbe entkalkt; Altöl im Fass für die Entsorgung '
  + '(Abholung Recycling AG am Freitag) – neues Öl: 2 × 10 l High-Oleic-Sonnenblumenöl';

/** Drei Wochen Betrieb (10.11.–01.12.2026) mit festem Zufall: täglich drei Messungen, steigende Werte, Ölwechsel nach Überschreitung. */
function realistischerBestand() {
  let saat = 42;
  const zufall = () => { saat = (saat * 1664525 + 1013904223) % 4294967296; return saat / 4294967296; };
  const visa = ['MM', 'AB', 'Jürg', 'S.K.', undefined];
  const tpm = { f1: 12, f2: 16, f3: 19 };
  const messungen = [];
  const oelwechsel = [];
  for (let tag = 0; tag < 22; tag++) {
    const mitternacht = Date.UTC(2026, 10, 10 + tag);
    for (const id of ['f1', 'f2', 'f3']) {
      if (zufall() < 0.06) continue; // vergessener Tag
      tpm[id] += 0.6 + zufall() * 1.6;
      const zeit = new Date(mitternacht + (6.5 + zufall() * 3) * 3600000);
      const manuell = zufall() < 0.12;
      const wert = Math.round(tpm[id] * 10) / 10;
      messungen.push(m(id, zeit.toISOString(), wert, {
        temp: manuell && zufall() < 0.5 ? null : Math.round((160 + zufall() * 25) * 10) / 10,
        quelle: manuell ? 'manuell' : 'bluetooth', visum: visa[Math.floor(zufall() * visa.length)], geraet: 'testo 270 BT 12345678',
      }));
      if (wert > 24 && zufall() < 0.8) {
        const nummer = oelwechsel.length;
        oelwechsel.push(o(id, new Date(zeit.getTime() + (1 + zufall()) * 3600000).toISOString(), {
          visum: 'MM', bemerkung: nummer % 3 === 0 ? BEMERKUNG_LANG : nummer % 3 === 1 ? 'Öl gewechselt' : undefined,
        }));
        tpm[id] = 5 + zufall() * 3;
      }
    }
  }
  // Einträge, die nie im Export stehen dürfen
  messungen.push(m('f1', '2026-11-20T09:00:00.000Z', 39.9, { quelle: 'simulator' }));
  messungen.push(m('f2', '2026-11-21T09:00:00.000Z', 39.8, { geloescht: true, geloeschtAm: '2026-11-21T09:05:00.000Z' }));
  oelwechsel.push(o('f3', '2026-11-22T09:00:00.000Z', { bemerkung: 'GELÖSCHT', geloescht: true }));
  return bestand({
    einstellungen: {
      betriebName: 'Restaurant Zum Goldenen Löwen – Familie Müller-Bünzli', betriebAdresse: 'Bahnhofstrasse 12a\n8001 Zürich\nTel. 044 123 45 67',
      grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null,
    },
    fritteusen: [
      { id: 'f1', name: NAME_KURZ, reihenfolge: 1, aktiv: true },
      { id: 'f2', name: NAME_LANG, reihenfolge: 2, aktiv: true },
      { id: 'f3', name: NAME_MAX, reihenfolge: 3, aktiv: true },
    ],
    messungen,
    oelwechsel,
  });
}

// ---------------------------------------------------------------------------------------------
// PDF zerlegen: jedes Textstück mit Position, Schrift und Breite

const SEITE_BREITE = 595.28;
const SEITE_HOEHE = 841.89;
const RAND_LINKS = 36;
const RAND_RECHTS = SEITE_BREITE - 36;
const FUSS_AB = 795;     // Grundlinien unterhalb davon gehören zur Fusszeile
const INHALT_BIS = 789;  // Unterkante des Inhalts (Text-Grundlinie)

const messDokument = new PDFDocument({ size: 'A4', margin: 0 });
const breiteVon = (text, schrift, groesse) => messDokument.font(schrift).fontSize(groesse).widthOfString(text);

/**
 * Liest die (unkomprimierten) Seiteninhalte eines pdfkit-PDFs.
 * @returns {Array<Array<{x, y, breite, schrift, groesse, text}>>} pro Seite die Textstücke; y = Grundlinie von oben
 */
function pdfSeiten(puffer) {
  const roh = puffer.toString('latin1');
  const dekoder = new TextDecoder('windows-1252');
  const basisSchrift = new Map([...roh.matchAll(/(\d+) 0 obj\n<<\n\/Type \/Font\n\/BaseFont \/([\w-]+)/g)].map((t) => [t[1], t[2]]));
  const schriften = new Map([...roh.matchAll(/\/(F\d+) (\d+) 0 R/g)].map((t) => [t[1], basisSchrift.get(t[2])]));
  const seiten = [];
  for (const [, inhaltNr] of roh.matchAll(/\/Type \/Page\n[^]*?\/Contents (\d+) 0 R/g)) {
    const objekt = roh.indexOf(`\n${inhaltNr} 0 obj\n`);
    const von = roh.indexOf('stream\n', objekt) + 7;
    const strom = roh.slice(von, roh.indexOf('\nendstream', von));
    const stuecke = [];
    for (const t of strom.matchAll(/BT\n1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\n\/(F\d+) ([\d.]+) Tf\n\[((?:<[0-9a-fA-F]*>|[-\d.\s])+)\] TJ\nET/g)) {
      const hex = [...t[5].matchAll(/<([0-9a-fA-F]*)>/g)].map((teil) => teil[1]).join('');
      const text = dekoder.decode(Buffer.from(hex, 'hex'));
      const schrift = schriften.get(t[3]);
      assert.ok(schrift, `unbekannte Schrift ${t[3]}`);
      stuecke.push({ x: Number(t[1]), y: SEITE_HOEHE - Number(t[2]), schrift, groesse: Number(t[4]), text, breite: breiteVon(text, schrift, Number(t[4])) });
    }
    assert.equal((strom.match(/\bBT\n/g) ?? []).length, stuecke.length, 'jedes Textstück wurde erkannt');
    seiten.push({ stuecke, strom });
  }
  return seiten;
}

const HAUPT_TITEL = ['Datum', 'Uhrzeit', 'Fritteuse', 'Eintrag', 'TPM %', 'Temp. °C', 'Grenzwert %', 'Überschritten', 'Erfassung', 'Visum'];
const ROT_FUELLUNG = /^0\.9843\d* 0\.8274\d* 0\.8274\d* scn$/gm;
const BLAU_FUELLUNG = /^0\.8470\d* 0\.9098\d* 0\.9725\d* scn$/gm;
const anzahl = (text, muster) => (text.match(muster) ?? []).length;

/** Geometrische Grundregeln, die auf jeder Seite jedes Exports gelten müssen. */
function pruefeGeometrie(seiten, hinweis) {
  seiten.forEach(({ stuecke }, index) => {
    const seite = `${hinweis}, Seite ${index + 1}`;
    for (const s of stuecke) {
      const wo = `${seite}: «${s.text}» bei x=${s.x.toFixed(1)} y=${s.y.toFixed(1)} Breite ${s.breite.toFixed(1)}`;
      assert.ok(s.x >= RAND_LINKS - 0.01, `ragt links über den Rand – ${wo}`);
      assert.ok(s.x + s.breite <= RAND_RECHTS + 0.5, `ragt rechts über den Rand – ${wo}`);
      assert.ok(s.y > 30 && s.y < SEITE_HOEHE - 25, `ausserhalb der Seite – ${wo}`);
      assert.ok(!s.text.includes('?') || /\?/.test(hinweis), `nicht darstellbares Zeichen – ${wo}`);
    }
    // Fusszeile: genau zwei Texte unterhalb des Inhalts
    const fuss = stuecke.filter((s) => s.y > FUSS_AB);
    assert.equal(fuss.length, 2, `${seite}: Fusszeile besteht aus genau zwei Texten (${fuss.map((s) => s.text).join(' | ')})`);
    assert.ok(fuss.some((s) => /^Frittieröl-Kontrolle · erstellt am \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/.test(s.text)), `${seite}: Fusszeile links`);
    assert.ok(fuss.some((s) => s.text === `Seite ${index + 1} von ${seiten.length}`), `${seite}: Seitenzahl`);
    for (const s of stuecke) if (s.y <= FUSS_AB) assert.ok(s.y <= INHALT_BIS, `${seite}: «${s.text}» steht im Fussbereich (y=${s.y.toFixed(1)})`);

    // Keine zwei Texte auf derselben Grundlinie dürfen sich überlappen.
    const zeilen = new Map();
    for (const s of stuecke) {
      const schluessel = s.y.toFixed(1);
      if (!zeilen.has(schluessel)) zeilen.set(schluessel, []);
      zeilen.get(schluessel).push(s);
    }
    for (const zeile of zeilen.values()) {
      zeile.sort((a, b) => a.x - b.x);
      for (let i = 1; i < zeile.length; i++) {
        const [links, rechts] = [zeile[i - 1], zeile[i]];
        assert.ok(rechts.x >= links.x + links.breite - 0.6,
          `${seite}: «${links.text}» (bis x=${(links.x + links.breite).toFixed(1)}) überlappt «${rechts.text}» (ab x=${rechts.x.toFixed(1)})`);
      }
    }
    // Zeilen desselben Textblocks stehen untereinander, nie ineinander: Auf gleicher x-Position liegen
    // die Grundlinien mindestens eine Schrifthöhe auseinander.
    const spalten = new Map();
    for (const s of stuecke) {
      const schluessel = s.x.toFixed(1);
      if (!spalten.has(schluessel)) spalten.set(schluessel, []);
      spalten.get(schluessel).push(s);
    }
    for (const spalte of spalten.values()) {
      spalte.sort((a, b) => a.y - b.y);
      for (let i = 1; i < spalte.length; i++) {
        const abstand = spalte[i].y - spalte[i - 1].y;
        assert.ok(abstand >= Math.min(spalte[i].groesse, spalte[i - 1].groesse) * 0.95,
          `${seite}: «${spalte[i - 1].text}» und «${spalte[i].text}» stehen ineinander (Abstand ${abstand.toFixed(1)})`);
      }
    }
    // Tabellenkopf der Haupttabelle: jeder Titel einzeilig, alle auf einer Grundlinie, links nach rechts
    const kopf = HAUPT_TITEL.map((titel) => stuecke.filter((s) => s.text === titel && s.schrift === 'Helvetica-Bold' && s.groesse === 8));
    if (kopf[0].length > 0) {
      const grundlinie = kopf[0].at(-1).y;
      const reihe = HAUPT_TITEL.map((titel, i) => kopf[i].find((s) => Math.abs(s.y - grundlinie) < 0.01));
      assert.ok(reihe.every(Boolean), `${seite}: Tabellenkopf unvollständig oder umbrochen`);
      for (let i = 1; i < reihe.length; i++) assert.ok(reihe[i].x > reihe[i - 1].x, `${seite}: Reihenfolge der Spalten`);
    }
  });
}

test('Selbsttest der Layout-Prüfung: Überlappung, Randüberschreitung und fehlende Fusszeile werden erkannt', () => {
  const fuss = [
    { x: 36, y: 811.3, breite: 150, schrift: 'Helvetica', groesse: 7.5, text: 'Frittieröl-Kontrolle · erstellt am 01.12.2026 19:30' },
    { x: 515, y: 811.3, breite: 44, schrift: 'Helvetica', groesse: 7.5, text: 'Seite 1 von 1' },
  ];
  const stueck = (x, y, breite, text = 'Text') => ({ x, y, breite, schrift: 'Helvetica', groesse: 8.5, text });
  const seite = (...stuecke) => [{ stuecke: [...stuecke, ...fuss], strom: '' }];
  pruefeGeometrie(seite(stueck(36, 100, 50), stueck(86, 100, 50), stueck(36, 110, 50), stueck(509.28, 100, 50)), 'in Ordnung');
  assert.throws(() => pruefeGeometrie(seite(stueck(36, 100, 50), stueck(80, 100, 50)), 'x'), /überlappt/);
  assert.throws(() => pruefeGeometrie(seite(stueck(520, 100, 50)), 'x'), /rechts über den Rand/);
  assert.throws(() => pruefeGeometrie(seite(stueck(30, 100, 50)), 'x'), /links über den Rand/);
  assert.throws(() => pruefeGeometrie(seite(stueck(36, 100, 50), stueck(36, 103, 50)), 'x'), /ineinander/);
  assert.throws(() => pruefeGeometrie(seite(stueck(36, 792, 50)), 'x'), /Fussbereich/);
  assert.throws(() => pruefeGeometrie(seite(stueck(36, 100, 50, 'Imbiss ?')), 'x'), /nicht darstellbares Zeichen/);
  assert.throws(() => pruefeGeometrie([{ stuecke: [stueck(36, 100, 50)], strom: '' }], 'x'), /Fusszeile/);
  assert.throws(() => pruefeGeometrie([{ stuecke: [stueck(36, 100, 50), ...fuss], strom: '' }, { stuecke: [stueck(36, 100, 50), ...fuss], strom: '' }], 'x'), /Seitenzahl/);
  // Tabellenkopf: ein umbrochener Titel fällt auf
  const titel = (text, x, y = 200) => ({ x, y, breite: 20, schrift: 'Helvetica-Bold', groesse: 8, text });
  const kopf = HAUPT_TITEL.map((text, i) => titel(text, 40 + i * 50));
  pruefeGeometrie(seite(...kopf), 'Kopf in Ordnung');
  assert.throws(() => pruefeGeometrie(seite(...kopf.slice(0, 7), titel('Überschritten', 390, 210), ...kopf.slice(8)), 'x'), /Tabellenkopf/);
});

// ---------------------------------------------------------------------------------------------
// Zeitraum-Filter an Tagen mit Zeitumstellung

test('Zeitraum-Filter: exakte Tagesgrenzen am 23-Stunden-Tag, am 25-Stunden-Tag, am Schalttag und zum Jahreswechsel', () => {
  // [Tag, erster Zeitpunkt des Tages (UTC), erster Zeitpunkt des Folgetages (UTC), Stunden]
  const tage = [
    ['2026-03-29', '2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z', 23], // Umstellung auf Sommerzeit
    ['2026-10-25', '2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z', 25], // Umstellung auf Winterzeit
    ['2028-02-29', '2028-02-28T23:00:00.000Z', '2028-02-29T23:00:00.000Z', 24], // Schalttag
    ['2026-12-31', '2026-12-30T23:00:00.000Z', '2026-12-31T23:00:00.000Z', 24], // Silvester
    ['2027-01-01', '2026-12-31T23:00:00.000Z', '2027-01-01T23:00:00.000Z', 24], // Neujahr
    ['2026-07-15', '2026-07-14T22:00:00.000Z', '2026-07-15T22:00:00.000Z', 24], // Hochsommer (UTC+2)
  ];
  for (const [tag, beginn, ende, stunden] of tage) {
    const b = Date.parse(beginn);
    const e = Date.parse(ende);
    assert.equal((e - b) / 3600000, stunden, tag);
    const iso = (ms) => new Date(ms).toISOString();
    const daten = bestand({
      messungen: [
        m('f1', iso(b - 1), 1),          // letzte Millisekunde des Vortags
        m('f1', iso(b), 2),              // 00:00:00.000 Ortszeit
        m('f2', iso(b + 3600000), 3),
        m('f3', iso(Math.floor((b + e) / 2)), 4),
        m('f1', iso(e - 1), 5),          // 23:59:59.999 Ortszeit
        m('f1', iso(e), 6),              // erster Zeitpunkt des Folgetags
      ],
      oelwechsel: [o('f2', iso(b - 1000)), o('f2', iso(b + 1000)), o('f3', iso(e - 1000)), o('f3', iso(e + 1000))],
    });
    const d = baueExportDaten(daten, tag, tag, JETZT);
    assert.deepEqual(d.zeilen.filter((z) => z.art === 'messung').map((z) => z.tpm), [2, 3, 4, 5], `${tag}: Messungen des Tages`);
    assert.equal(d.zeilen.filter((z) => z.art === 'oelwechsel').length, 2, `${tag}: Ölwechsel des Tages`);
    assert.ok(d.zeilen.every((z) => z.tag === tag && z.datum === `${tag.slice(8)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`), tag);
    assert.equal(d.zeilen[0].uhrzeit, '00:00');
    assert.equal(d.zeilen.at(-1).uhrzeit, '23:59');
    assert.ok(d.zeilen.every((z) => z.excelDatum.toISOString() === `${tag}T00:00:00.000Z` && z.excelZeit >= 0 && z.excelZeit < 1), tag);
    assert.equal(d.tageImZeitraum, 1);
    assert.deepEqual(d.gesamt.tageMitMessung, 1);
    // Die Nachbartage erhalten genau die übrigen Einträge – nichts geht zwischen zwei Tagen verloren oder zählt doppelt.
    const vortag = tagKey(new Date(b - 1), 'Europe/Zurich');
    const folgetag = tagKey(new Date(e), 'Europe/Zurich');
    assert.deepEqual(baueExportDaten(daten, vortag, vortag, JETZT).zeilen.map((z) => z.tpm), [null, 1], `${tag}: Vortag`);
    assert.deepEqual(baueExportDaten(daten, folgetag, folgetag, JETZT).zeilen.map((z) => z.tpm), [6, null], `${tag}: Folgetag`);
    const alle = baueExportDaten(daten, vortag, folgetag, JETZT);
    assert.equal(alle.zeilen.length, 10);
    assert.equal(alle.tageImZeitraum, 3);
    assert.equal(alle.gesamt.tageMitMessung, 3);
  }
});

test('Zeitumstellung: doppelte Stunde im Herbst bleibt in richtiger Reihenfolge, Zeitraum zählt Kalendertage', () => {
  // 25.10.2026: 02:30 Ortszeit gibt es zweimal (00:30 UTC in Sommerzeit, 01:30 UTC in Winterzeit)
  const daten = bestand({ messungen: [m('f1', '2026-10-25T01:30:00.000Z', 20), m('f1', '2026-10-25T00:30:00.000Z', 10), m('f2', '2026-10-25T00:59:59.000Z', 15)] });
  const d = baueExportDaten(daten, '2026-10-25', '2026-10-25', JETZT);
  assert.deepEqual(d.zeilen.map((z) => [z.uhrzeit, z.tpm]), [['02:30', 10], ['02:59', 15], ['02:30', 20]], 'nach tatsächlicher Zeit sortiert');
  // Zeiträume über die Umstellung hinweg zählen Kalendertage, nicht 24-Stunden-Blöcke
  for (const [von, bis, tage] of [['2026-03-28', '2026-03-30', 3], ['2026-10-24', '2026-10-26', 3], ['2026-03-01', '2026-03-31', 31], ['2026-10-01', '2026-10-31', 31], ['2028-02-01', '2028-02-29', 29]]) {
    assert.equal(baueExportDaten(daten, von, bis, JETZT).tageImZeitraum, tage, `${von}..${bis}`);
    assert.equal(anzahlTage(von, bis), tage);
  }
  // «Erstellt am» in Ortszeit, auch wenn es in UTC schon/noch ein anderer Tag ist
  assert.equal(baueExportDaten(daten, '2026-10-25', '2026-10-25', new Date('2026-12-31T23:30:00.000Z')).erstelltAmAnzeige, '01.01.2027 00:30');
  assert.equal(baueExportDaten(daten, '2026-10-25', '2026-10-25', new Date('2026-06-30T22:30:00.000Z')).erstelltAmAnzeige, '01.07.2026 00:30');
});

// ---------------------------------------------------------------------------------------------
// Realistischer Bestand

test('Realistischer Bestand: Zeilen, Kennzahlen und Ausschlüsse stimmen', () => {
  const daten = realistischerBestand();
  const d = baueExportDaten(daten, '2026-11-10', '2026-12-01', JETZT);
  const echteMessungen = daten.messungen.filter((x) => x.quelle !== 'simulator' && !x.geloescht);
  const echteWechsel = daten.oelwechsel.filter((x) => !x.geloescht);
  assert.ok(echteMessungen.length >= 60, `mindestens 60 Messungen (sind ${echteMessungen.length})`);
  assert.ok(echteWechsel.length >= 4, `mehrere Ölwechsel (sind ${echteWechsel.length})`);
  assert.ok(echteMessungen.filter((x) => x.ueberschritten).length >= 5, 'mehrere Überschreitungen');
  assert.equal(d.zeilen.length, echteMessungen.length + echteWechsel.length);
  assert.ok(!d.zeilen.some((z) => z.tpm === 39.9 || z.tpm === 39.8 || z.bemerkung === 'GELÖSCHT'));
  for (let i = 1; i < d.zeilen.length; i++) assert.ok(d.zeilen[i].zeitMs >= d.zeilen[i - 1].zeitMs, 'aufsteigend nach Zeit');
  assert.equal(d.tageImZeitraum, 22);
  assert.deepEqual(d.zusammenfassung.map((k) => k.fritteuse), [NAME_KURZ, NAME_LANG, NAME_MAX]);
  assert.equal(d.zusammenfassung.reduce((summe, k) => summe + k.anzahlMessungen, 0), echteMessungen.length);
  assert.equal(d.gesamt.ueberschreitungen, echteMessungen.filter((x) => x.ueberschritten).length);
  assert.equal(d.gesamt.anzahlOelwechsel, echteWechsel.length);
  assert.equal(d.gesamt.hoechsterTpm, Math.max(...echteMessungen.map((x) => x.tpm)));
  for (const k of d.zusammenfassung) assert.ok(k.tageMitMessung <= 22 && k.tageMitMessung === k.anzahlMessungen, 'eine Messung pro Tag und Fritteuse');
});

test('Realistischer Bestand als PDF: nichts ragt über den Rand, nichts überlappt, Kopf und Fuss auf jeder Seite', async () => {
  const d = baueExportDaten(realistischerBestand(), '2026-11-10', '2026-12-01', JETZT);
  const puffer = await erzeugePdf(d, { komprimieren: false });
  assert.equal(puffer.subarray(0, 5).toString('latin1'), '%PDF-');
  const seiten = pdfSeiten(puffer);
  assert.ok(seiten.length >= 3 && seiten.length <= 5, `${seiten.length} Seiten`);
  pruefeGeometrie(seiten, 'realistischer Bestand');

  const alle = seiten.flatMap((s) => s.stuecke);
  const texte = alle.map((s) => s.text);
  // Kopf der ersten Seite
  for (const pflicht of ['Frittieröl-Kontrolle – Nachweis Selbstkontrolle', 'Betrieb:', 'Bahnhofstrasse 12a', '8001 Zürich', 'Tel. 044 123 45 67',
    '10.11.2026 – 01.12.2026', 'Erstellt am 01.12.2026 19:30', 'testo 270 BT (Bluetooth)',
    '24.0 % TPM · gesetzlicher Höchstwert Schweiz: 27 % polare Anteile', 'Zusammenfassung pro Fritteuse', `Messungen und Ölwechsel (${d.zeilen.length} Einträge)`]) {
    assert.ok(seiten[0].stuecke.some((s) => s.text === pflicht), `Seite 1 enthält «${pflicht}»`);
  }
  assert.ok(texte.join(' ').includes('Restaurant Zum Goldenen Löwen – Familie Müller- Bünzli') || texte.includes('Restaurant Zum Goldenen Löwen – Familie Müller-Bünzli'));
  // Tabellenkopf und Fusszeile auf jeder Seite, Folgeseiten mit kleiner Kopfzeile
  seiten.forEach(({ stuecke }, i) => {
    for (const titel of HAUPT_TITEL) assert.ok(stuecke.some((s) => s.text === titel && s.schrift === 'Helvetica-Bold'), `Seite ${i + 1}: Spaltentitel «${titel}»`);
    if (i > 0) assert.ok(stuecke.some((s) => s.text.includes('Müller-Bünzli · 10.11.2026 – 01.12.2026')), `Seite ${i + 1}: Kopfzeile mit Betrieb und Zeitraum`);
  });
  // Jede Zeile ist vorhanden: Datum und Uhrzeit je Eintrag
  for (const z of d.zeilen) {
    assert.ok(alle.some((s) => s.text === z.uhrzeit && alle.some((t) => t.text === z.datum && Math.abs(t.y - s.y) < 0.01 && t.x < s.x)), `${z.datum} ${z.uhrzeit}`);
  }
  assert.equal(texte.filter((t) => /^\d{2}\.\d{2}\.2026$/.test(t)).length, d.zeilen.length, 'eine Datumszelle pro Eintrag');
  // Hervorhebung: eine rote Fläche pro Überschreitung (+ Legende), eine blaue pro Ölwechsel (+ Legende)
  const stroeme = seiten.map((s) => s.strom).join('\n');
  assert.equal(anzahl(stroeme, ROT_FUELLUNG), d.gesamt.ueberschreitungen + 1);
  assert.equal(anzahl(stroeme, BLAU_FUELLUNG), d.gesamt.anzahlOelwechsel + 1);
  assert.equal(texte.filter((t) => t === 'Ja').length, d.gesamt.ueberschreitungen);
  assert.ok(alle.filter((s) => s.text === 'Ja').every((s) => s.schrift === 'Helvetica-Bold'), '«Ja» fett');
  // («Ölwechsel» steht ausserdem einmal als zweite Titelzeile in der Zusammenfassung – dort in Schriftgrösse 8)
  assert.equal(alle.filter((s) => s.text === 'Ölwechsel' && s.groesse === 8.5 && s.schrift === 'Helvetica-Bold').length, d.gesamt.anzahlOelwechsel);
  // Namen: der 20-Zeichen-Name steht überall auf einer Zeile, lange Namen sind vollständig (umbrochen, nie gekürzt)
  const k1 = d.zusammenfassung[0];
  assert.equal(texte.filter((t) => t === NAME_KURZ).length, k1.anzahlMessungen + k1.anzahlOelwechsel + 1, 'kurzer Name nie umbrochen');
  assert.ok(!texte.some((t) => t.includes('…')), 'kein Text wurde mit «…» gekürzt');
  const woerter = new Set(texte.flatMap((t) => t.split(' ')));
  for (const wort of [...NAME_LANG.split(' '), ...NAME_MAX.split(' '), ...BEMERKUNG_LANG.split(/[ -]/)]) assert.ok(woerter.has(wort) || texte.some((t) => t.includes(wort)), `«${wort}» fehlt`);
  // Simulator- und gelöschte Einträge fehlen
  assert.ok(!texte.includes('39.9') && !texte.includes('39.8') && !texte.some((t) => t.includes('GELÖSCHT')));
  // Unterschriftszeilen am Ende, nicht allein auf der letzten Seite
  const letzte = seiten.at(-1).stuecke;
  assert.ok(letzte.some((s) => s.text === 'Ort, Datum') && letzte.some((s) => s.text === 'Unterschrift verantwortliche Person'));
  assert.ok(letzte.some((s) => /^\d{2}\.\d{2}\.2026$/.test(s.text)), 'auf der Seite mit der Unterschrift stehen auch Einträge');
  const unterschriftY = letzte.find((s) => s.text === 'Ort, Datum').y;
  assert.ok(letzte.filter((s) => s.y <= FUSS_AB).every((s) => s.y <= unterschriftY), 'nach der Unterschrift folgt nichts mehr');
});

test('PDF mit extremen Texten und leerem Zeitraum hält dieselben Layout-Regeln ein', async () => {
  const breit = 'W'.repeat(40);
  const daten = bestand({
    einstellungen: {
      betriebName: 'M'.repeat(100), betriebAdresse: `${'W'.repeat(200)}\n${'Strasse '.repeat(20).trim()}\nZeile 3\nZeile 4`,
      grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null,
    },
    fritteusen: [
      { id: 'f1', name: breit, reihenfolge: 1, aktiv: true },
      { id: 'f2', name: 'Fritteuse mit sehr langem Namen bis zur 40', reihenfolge: 2, aktiv: false },
      { id: 'f3', name: 'i', reihenfolge: 3, aktiv: true },
    ],
    messungen: Array.from({ length: 45 }, (_, i) => m(`f${1 + (i % 3)}`, new Date(Date.UTC(2026, 10, 1 + (i % 28), 7, i)).toISOString(), i % 4 === 0 ? 40 : 0, {
      temp: i % 5 === 0 ? null : 200, grenzwert: i % 4 === 0 ? 1 : 40, visum: i % 2 ? 'WWWWWWWWWWWW' : 'Ägypten-Öl12', quelle: i % 3 ? 'bluetooth' : 'manuell',
    })),
    oelwechsel: Array.from({ length: 9 }, (_, i) => o(`f${1 + (i % 3)}`, new Date(Date.UTC(2026, 10, 2 + i, 12)).toISOString(), {
      visum: 'WWWWWWWWWWWW', bemerkung: i % 3 === 0 ? 'W'.repeat(200) : i % 3 === 1 ? `${'Öl '.repeat(66)}Ö` : 'kurz',
    })),
  });
  const d = baueExportDaten(daten, '2026-11-01', '2026-11-30', JETZT);
  const seiten = pdfSeiten(await erzeugePdf(d, { komprimieren: false }));
  assert.ok(seiten.length >= 3);
  pruefeGeometrie(seiten, 'extreme Texte');
  const texte = seiten.flatMap((s) => s.stuecke).map((s) => s.text);
  assert.equal(texte.join('').split('W').length - 1 >= 40 * (15 + 3 + 1), true, 'der breite Name steht vollständig in jeder seiner Zeilen');
  assert.ok(texte.some((t) => t.endsWith('(deaktiviert)')));

  // nicht darstellbare Zeichen werden zu «?», das Layout bleibt in Ordnung
  const fremd = bestand({
    einstellungen: { betriebName: 'Imbiss 北京 🍟 Łódź', betriebAdresse: `Stra${ESZETT}e 1\nΑθήνα`, grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null },
    fritteusen: [{ id: 'f1', name: 'Фритюрница №1 🍟', reihenfolge: 1, aktiv: true }],
    messungen: [m('f1', '2026-11-30T07:00:00.000Z', 25, { visum: '王' })],
    oelwechsel: [o('f1', '2026-11-30T08:00:00.000Z', { bemerkung: 'Öl → neu ✓' })],
  });
  const fremdSeiten = pdfSeiten(await erzeugePdf(baueExportDaten(fremd, '2026-11-30', '2026-11-30', JETZT), { komprimieren: false }));
  pruefeGeometrie(fremdSeiten, 'fremde Zeichen (mit ?)');
  const fremdTexte = fremdSeiten.flatMap((s) => s.stuecke).map((s) => s.text);
  assert.ok(fremdTexte.includes('Imbiss ?? ? ?ód?'));
  assert.ok(fremdTexte.includes(`Stra${ESZETT}e 1`), 'ein Eszett aus Benutzereingaben bleibt erhalten (ist in WinAnsi darstellbar)');
  assert.ok(fremdTexte.includes('Bemerkung: Öl ? neu ?'));

  // leerer Zeitraum: eine Seite, klarer Hinweis, Unterschrift
  const leer = pdfSeiten(await erzeugePdf(baueExportDaten(realistischerBestand(), '2026-10-01', '2026-10-31', JETZT), { komprimieren: false }));
  assert.equal(leer.length, 1);
  pruefeGeometrie(leer, 'leerer Zeitraum');
  const leerTexte = leer[0].stuecke.map((s) => s.text);
  for (const pflicht of ['Keine Einträge im gewählten Zeitraum.', 'Messungen und Ölwechsel (0 Einträge)', '0 / 31', 'Ort, Datum', 'Unterschrift verantwortliche Person']) {
    assert.ok(leerTexte.includes(pflicht), pflicht);
  }

  // ohne Betriebsangaben: Platz zum Ausfüllen von Hand, kein «undefined»
  const ohne = pdfSeiten(await erzeugePdf(baueExportDaten(bestand({ einstellungen: { betriebName: '', betriebAdresse: '', grenzwert: 27, zeitzone: 'Europe/Zurich', kanalzuordnung: null } }), '2026-12-01', '2026-12-01', JETZT), { komprimieren: false }));
  pruefeGeometrie(ohne, 'ohne Betrieb');
  assert.ok(!ohne[0].stuecke.some((s) => /undefined|null|NaN/.test(s.text)));
  assert.ok(ohne[0].stuecke.some((s) => s.text.startsWith('27.0 % TPM')));
});

test('PDF über viele Seiten: Seitenzahlen fortlaufend, Regeln gelten auf jeder Seite', async () => {
  const messungen = [];
  for (let tag = 0; tag < 120; tag++) {
    for (const [i, id] of ['f1', 'f2', 'f3'].entries()) {
      messungen.push(m(id, new Date(Date.UTC(2026, 6, 1 + tag, 6, 10 * i)).toISOString(), 10 + ((tag * 3 + i) % 18), { visum: 'AB' }));
    }
  }
  const d = baueExportDaten(bestand({ messungen }), '2026-07-01', '2026-10-31', JETZT);
  assert.equal(d.zeilen.length, 360);
  const seiten = pdfSeiten(await erzeugePdf(d, { komprimieren: false }));
  assert.ok(seiten.length >= 8 && seiten.length <= 12, `${seiten.length} Seiten für 360 Einträge`);
  pruefeGeometrie(seiten, '360 Einträge');
  assert.equal(seiten.flatMap((s) => s.stuecke).filter((s) => /^\d{2}\.\d{2}\.2026$/.test(s.text)).length, 360);
  // Folgeseiten sind voll genutzt (mindestens 35 Zeilen), nur die letzte darf kürzer sein
  seiten.slice(1, -1).forEach(({ stuecke }, i) => {
    assert.ok(stuecke.filter((s) => /^\d{2}\.\d{2}\.2026$/.test(s.text)).length >= 35, `Seite ${i + 2} ist gut gefüllt`);
  });
  // Die Umstellung auf Winterzeit liegt im Zeitraum: Uhrzeiten bleiben Ortszeit (08:00 im Sommer, 07:00 nach dem 25.10.)
  const uhrzeiten = (datum) => d.zeilen.filter((z) => z.datum === datum).map((z) => z.uhrzeit);
  assert.deepEqual(uhrzeiten('24.10.2026'), ['08:00', '08:10', '08:20']);
  assert.deepEqual(uhrzeiten('25.10.2026'), ['07:00', '07:10', '07:20']);
});

// ---------------------------------------------------------------------------------------------
// Excel

const farbeVon = (zelle) => (zelle.fill && zelle.fill.type === 'pattern' && zelle.fill.pattern === 'solid' ? zelle.fill.fgColor.argb : null);
const zeichen = (text) => Array.from(String(text)).length;

test('Realistischer Bestand als Excel: Namen passen in die Spalte, echte Datums-/Zeit-Zellen, Hervorhebung', async () => {
  const d = baueExportDaten(realistischerBestand(), '2026-11-10', '2026-12-01', JETZT);
  const mappe = new ExcelJS.Workbook();
  await mappe.xlsx.load(await erzeugeXlsx(d));
  assert.deepEqual(mappe.worksheets.map((b) => b.name), [BLATT_EINTRAEGE, BLATT_ZUSAMMENFASSUNG]);

  const blatt = mappe.getWorksheet(BLATT_EINTRAEGE);
  assert.equal(blatt.rowCount, KOPF_ZEILE + d.zeilen.length);
  assert.equal(blatt.autoFilter, `A${KOPF_ZEILE}:K${KOPF_ZEILE + d.zeilen.length}`);
  assert.equal(blatt.views[0].state, 'frozen');
  assert.equal(blatt.views[0].ySplit, KOPF_ZEILE);
  assert.equal(blatt.pageSetup.orientation, 'landscape');
  assert.equal(blatt.pageSetup.fitToWidth, 1);
  assert.equal(blatt.pageSetup.printTitlesRow, `${KOPF_ZEILE}:${KOPF_ZEILE}`);

  // Spaltenbreiten: jede Spalte hat eine ausdrückliche Breite; die Fritteusen-Spalte fasst den längsten Namen
  for (let s = 1; s <= SPALTEN.length; s++) assert.ok(blatt.getColumn(s).width >= 10, `Spalte ${s} hat eine Breite (${blatt.getColumn(s).width})`);
  assert.ok(blatt.getColumn(3).width >= 40 + 3, `Fritteusen-Spalte (${blatt.getColumn(3).width}) fasst 40 Zeichen`);
  assert.ok(blatt.getColumn(3).width <= 48);
  assert.ok(blatt.getRow(KOPF_ZEILE).height >= 28, 'Kopfzeile hoch genug für zwei Zeilen');
  const breiten = SPALTEN.map((_, i) => blatt.getColumn(i + 1).width);
  // Texte passen in ihre Spalte (ausser der Bemerkung, die umbricht)
  for (let n = 1; n <= d.zeilen.length; n++) {
    const zeile = blatt.getRow(KOPF_ZEILE + n);
    for (const s of [3, 4, 8, 9, 10]) {
      const wert = zeile.getCell(s).value;
      if (wert !== null) assert.ok(zeichen(wert) <= breiten[s - 1] - 1, `Zeile ${n}, Spalte ${s}: «${wert}» passt in Breite ${breiten[s - 1]}`);
    }
    assert.equal(zeile.getCell(3).alignment.wrapText, true, 'Fritteuse bricht notfalls um statt abgeschnitten zu werden');
    assert.equal(zeile.getCell(11).alignment.wrapText, true);
    assert.equal(zeile.height, undefined, 'Zeilenhöhe bleibt automatisch (wächst mit umbrochenem Text)');
  }
  SPALTEN.forEach((spalte, i) => assert.ok(zeichen(spalte.titel) <= breiten[i] + 1, `Titel «${spalte.titel}» passt in Breite ${breiten[i]}`));

  // Zellen: echtes Datum (UTC-Mitternacht des lokalen Tages), echte Uhrzeit, Zahlen mit einer Nachkommastelle
  let rot = 0;
  let blau = 0;
  d.zeilen.forEach((z, i) => {
    const zeile = blatt.getRow(KOPF_ZEILE + 1 + i);
    const datum = zeile.getCell(1);
    assert.ok(datum.value instanceof Date, `Zeile ${i + 1}: Datum ist eine Datumszelle`);
    assert.equal(datum.value.toISOString(), `${z.tag}T00:00:00.000Z`);
    assert.equal(datum.numFmt, 'dd.mm.yyyy');
    const uhrzeit = zeile.getCell(2);
    assert.equal(uhrzeit.numFmt, 'hh:mm');
    const [hh, mm] = z.uhrzeit.split(':').map(Number);
    const bruch = uhrzeit.value instanceof Date ? (uhrzeit.value.getTime() % 86400000 + 86400000) % 86400000 / 86400000 : uhrzeit.value;
    assert.ok(Math.abs(bruch - (hh * 60 + mm) / 1440) < 1e-9, `Zeile ${i + 1}: Uhrzeit ${z.uhrzeit}`);
    assert.equal(zeile.getCell(3).value, z.fritteuse);
    assert.equal(zeile.getCell(4).value, z.art === 'messung' ? 'Messung' : 'Ölwechsel');
    if (z.art === 'messung') {
      assert.equal(zeile.getCell(5).value, z.tpm);
      assert.equal(zeile.getCell(5).numFmt, '0.0');
      assert.equal(zeile.getCell(6).value, z.temp);
      assert.equal(zeile.getCell(7).value, 24);
      assert.equal(zeile.getCell(8).value, z.ueberschritten ? 'Ja' : 'Nein');
      assert.equal(zeile.getCell(9).value, z.erfassung);
      assert.ok(['Bluetooth', 'Manuell'].includes(z.erfassung));
    } else {
      assert.deepEqual([5, 6, 7].map((s) => zeile.getCell(s).value), [null, null, null]);
      assert.deepEqual([8, 9].map((s) => zeile.getCell(s).value), ['–', '–']);
      assert.equal(zeile.getCell(11).value, z.bemerkung || null);
    }
    const erwartet = z.ueberschritten ? FARBE_UEBERSCHRITTEN : z.art === 'oelwechsel' ? FARBE_OELWECHSEL : null;
    for (let s = 1; s <= SPALTEN.length; s++) assert.equal(farbeVon(zeile.getCell(s)), erwartet, `Zeile ${i + 1}, Spalte ${s}`);
    if (erwartet === FARBE_UEBERSCHRITTEN) rot += 1;
    if (erwartet === FARBE_OELWECHSEL) blau += 1;
  });
  assert.equal(rot, d.gesamt.ueberschreitungen);
  assert.equal(blau, d.gesamt.anzahlOelwechsel);
  assert.ok(rot >= 5 && blau >= 4);

  // Zusammenfassung: Namen passen, Kopfzeile hoch genug, Zahlen wie im PDF
  const summe = mappe.getWorksheet(BLATT_ZUSAMMENFASSUNG);
  assert.ok(summe.getColumn(1).width >= 40 + 3, `Namensspalte der Zusammenfassung (${summe.getColumn(1).width})`);
  assert.ok(summe.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG).height >= 28);
  const titel = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => summe.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG).getCell(s).value);
  titel.forEach((text, i) => assert.ok(zeichen(text) <= summe.getColumn(i + 1).width, `Titel «${text}» passt in Breite ${summe.getColumn(i + 1).width}`));
  d.zusammenfassung.forEach((k, i) => {
    const zeile = summe.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 1 + i);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((s) => zeile.getCell(s).value),
      [k.fritteuse, k.anzahlMessungen, k.tageMitMessung, 22, k.ueberschreitungen, k.anzahlOelwechsel, k.hoechsterTpm, k.durchschnittTpm]);
  });
  assert.equal(summe.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 4).getCell(1).value, 'Total');
  assert.equal(summe.getRow(KOPF_ZEILE_ZUSAMMENFASSUNG + 4).getCell(2).value, d.gesamt.anzahlMessungen);
});

test('Excel: Breite der Fritteusen-Spalte richtet sich nach dem längsten Namen (mit Unter- und Obergrenze)', async () => {
  assert.equal(breiteFuer([], 24, 48), 24);
  assert.equal(breiteFuer(['Fritteuse 1', 'Fritteuse 2'], 24, 48), 24, 'kurze Namen: Mindestbreite');
  assert.equal(breiteFuer(['x'.repeat(40)], 24, 48), 47);
  assert.equal(breiteFuer(['x'.repeat(200)], 24, 48), 48, 'Obergrenze');
  assert.equal(breiteFuer(['🍟'.repeat(30)], 24, 48), 36, 'zählt Zeichen, nicht UTF-16-Einheiten');
  assert.equal(breiteFuer([null, undefined, 7], 24, 48), 24);

  const breiteBei = async (namen) => {
    const daten = bestand({
      fritteusen: namen.map((name, i) => ({ id: `f${i + 1}`, name, reihenfolge: i + 1, aktiv: i !== 1 })),
      messungen: namen.map((_, i) => m(`f${i + 1}`, '2026-11-30T07:00:00.000Z', 20)),
    });
    const mappe = new ExcelJS.Workbook();
    await mappe.xlsx.load(await erzeugeXlsx(baueExportDaten(daten, '2026-11-30', '2026-11-30', JETZT)));
    return [mappe.getWorksheet(BLATT_EINTRAEGE).getColumn(3).width, mappe.getWorksheet(BLATT_ZUSAMMENFASSUNG).getColumn(1).width];
  };
  assert.deepEqual(await breiteBei(['Fritteuse 1', 'Fritteuse 2', 'Fritteuse 3']), [24, 31]); // «Fritteuse 2 (deaktiviert)» braucht 31
  const [eintraege, zusammenfassung] = await breiteBei([NAME_KURZ, NAME_MAX, 'F3']);
  assert.equal(eintraege, 47);
  assert.ok(zusammenfassung >= zeichen(`${NAME_MAX} (deaktiviert)`) + 3, `Zusammenfassung fasst den Namen samt «(deaktiviert)» (${zusammenfassung})`);
  // leerer Zeitraum: Mindestbreiten, kein Absturz
  const mappe = new ExcelJS.Workbook();
  await mappe.xlsx.load(await erzeugeXlsx(baueExportDaten(bestand(), '2026-11-30', '2026-11-30', JETZT)));
  assert.equal(mappe.getWorksheet(BLATT_EINTRAEGE).getColumn(3).width, 24);
  assert.equal(mappe.getWorksheet(BLATT_EINTRAEGE).getColumn(2).width, 10, 'Uhrzeit hat eine ausdrückliche Breite');
});
