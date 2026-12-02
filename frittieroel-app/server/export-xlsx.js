// Excel-Export (exceljs): Blatt «Frittieröl-Kontrolle» mit allen Einträgen und Blatt «Zusammenfassung».
// Die Zahlen kommen aus export-daten.js (dieselbe Grundlage wie das PDF).

import ExcelJS from 'exceljs';
import { KEIN_WERT } from './export-daten.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const BLATT_EINTRAEGE = 'Frittieröl-Kontrolle';
export const BLATT_ZUSAMMENFASSUNG = 'Zusammenfassung';
/** Zeile mit den Spaltentiteln auf dem Blatt «Frittieröl-Kontrolle»; die Einträge beginnen darunter. */
export const KOPF_ZEILE = 7;
/** Zeile mit den Spaltentiteln auf dem Blatt «Zusammenfassung». */
export const KOPF_ZEILE_ZUSAMMENFASSUNG = 5;

export const FARBE_UEBERSCHRITTEN = 'FFFFD6D6'; // hellrot
export const FARBE_OELWECHSEL = 'FFDCEBFA';     // hellblau
const FARBE_KOPF = 'FF2F3B4B';
const FARBE_LINIE = 'FFBFBFBF';
const FARBE_WARNTEXT = 'FFB00020';

export const SPALTEN = Object.freeze([
  { titel: 'Datum', breite: 12, format: 'dd.mm.yyyy', ausrichtung: 'left' },
  // Breite 9 wäre der exceljs-Standard und würde gar nicht in die Datei geschrieben – deshalb 10.
  { titel: 'Uhrzeit', breite: 10, format: 'hh:mm', ausrichtung: 'left' },
  // Mindestbreite; die tatsächliche Breite richtet sich nach dem längsten Namen (siehe breiteFuer()).
  { titel: 'Fritteuse', breite: 24, umbruch: true },
  { titel: 'Eintrag', breite: 12 },
  { titel: 'TPM-Wert (%)', breite: 14, format: '0.0', ausrichtung: 'right' },
  { titel: 'Temperatur (°C)', breite: 16, format: '0.0', ausrichtung: 'right' },
  { titel: 'Grenzwert (%)', breite: 15, format: '0.0', ausrichtung: 'right' },
  { titel: 'Grenzwert überschritten', breite: 24, ausrichtung: 'center' },
  { titel: 'Erfassung', breite: 12 },
  { titel: 'Visum', breite: 14 },
  { titel: 'Bemerkung', breite: 48, umbruch: true },
]);

const SPALTEN_ZUSAMMENFASSUNG = Object.freeze([
  { titel: 'Fritteuse', breite: 30 },
  { titel: 'Anzahl Messungen', breite: 18, ausrichtung: 'right' },
  { titel: 'Tage mit Messung', breite: 18, ausrichtung: 'right' },
  { titel: 'Tage im Zeitraum', breite: 18, ausrichtung: 'right' },
  { titel: 'Überschreitungen', breite: 18, ausrichtung: 'right' },
  { titel: 'Anzahl Ölwechsel', breite: 18, ausrichtung: 'right' },
  { titel: 'Höchster TPM-Wert (%)', breite: 24, format: '0.0', ausrichtung: 'right' },
  { titel: 'Durchschnitt TPM (%)', breite: 24, format: '0.0', ausrichtung: 'right' },
]);

const FRITTEUSE_BREITE_MAX = 48;
const FRITTEUSE_BREITE_MAX_ZUSAMMENFASSUNG = 60;

/**
 * Spaltenbreite (in Excel-Zeichenbreiten), in die der längste der Texte auf eine Zeile passt.
 * Ohne das würden lange Fritteusen-Namen in der Tabelle abgeschnitten angezeigt.
 */
export function breiteFuer(texte, min, max) {
  let laengste = 0;
  for (const text of texte) laengste = Math.max(laengste, Array.from(String(text ?? '')).length);
  return Math.min(max, Math.max(min, Math.ceil(laengste * 1.1) + 3));
}

/**
 * Entfernt Zeichen, die in XML 1.0 nicht erlaubt sind (Steuerzeichen, einzelne Surrogate, U+FFFE/U+FFFF).
 * Ein einziges solches Zeichen würde die ganze Excel-Datei unlesbar machen.
 */
export function xmlSicher(wert) {
  if (typeof wert !== 'string') return wert;
  let ergebnis = '';
  for (const zeichen of wert.toWellFormed()) {
    const code = zeichen.codePointAt(0);
    const erlaubt = code === 0x09 || code === 0x0a || code === 0x0d
      || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000;
    if (erlaubt) ergebnis += zeichen;
  }
  return ergebnis;
}

const fuellung = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const rahmen = () => {
  const linie = { style: 'thin', color: { argb: FARBE_LINIE } };
  return { top: linie, left: linie, bottom: linie, right: linie };
};

function betriebText(d) {
  const teile = [d.betriebName, ...String(d.betriebAdresse).split('\n')].map((t) => t.trim()).filter(Boolean);
  return teile.length ? xmlSicher(teile.join(', ')) : KEIN_WERT;
}

function schreibeKopfzeile(blatt, zeilenNr, spalten) {
  const zeile = blatt.getRow(zeilenNr);
  spalten.forEach((spalte, i) => {
    const zelle = zeile.getCell(i + 1);
    zelle.value = spalte.titel;
    zelle.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    zelle.fill = fuellung(FARBE_KOPF);
    zelle.alignment = { vertical: 'middle', horizontal: spalte.ausrichtung ?? 'left', wrapText: true };
    zelle.border = rahmen();
  });
  zeile.height = 30; // Platz für zweizeilige Titel, falls die Schrift des Geräts breiter läuft
}

/** Titelblock: fette Bezeichnung in A:B, Wert in C bis zur letzten Spalte. */
function schreibeTitelzeile(blatt, zeilenNr, bezeichnung, wert, letzteSpalte, format = null) {
  blatt.mergeCells(zeilenNr, 1, zeilenNr, 2);
  blatt.mergeCells(zeilenNr, 3, zeilenNr, letzteSpalte);
  const links = blatt.getCell(zeilenNr, 1);
  links.value = bezeichnung;
  links.font = { bold: true };
  const rechts = blatt.getCell(zeilenNr, 3);
  rechts.value = wert;
  rechts.alignment = { horizontal: 'left' };
  if (format) rechts.numFmt = format;
}

function druckEinstellungen(blatt, d, kopfZeile) {
  blatt.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: `${kopfZeile}:${kopfZeile}`,
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  blatt.headerFooter.oddFooter = `&L&8Frittieröl-Kontrolle · erstellt am ${d.erstelltAmAnzeige}&R&8Seite &P von &N`;
}

function blattEintraege(mappe, d) {
  const blatt = mappe.addWorksheet(BLATT_EINTRAEGE, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: KOPF_ZEILE, topLeftCell: `A${KOPF_ZEILE + 1}`, activeCell: `A${KOPF_ZEILE + 1}` }],
  });
  const letzteSpalte = SPALTEN.length;
  SPALTEN.forEach((spalte, i) => { blatt.getColumn(i + 1).width = spalte.breite; });
  blatt.getColumn(3).width = breiteFuer(d.zeilen.map((z) => z.fritteuse), SPALTEN[2].breite, FRITTEUSE_BREITE_MAX);

  blatt.mergeCells(1, 1, 1, letzteSpalte);
  const titel = blatt.getCell(1, 1);
  titel.value = 'Frittieröl-Kontrolle – Nachweis Selbstkontrolle';
  titel.font = { bold: true, size: 14 };
  blatt.getRow(1).height = 24;
  schreibeTitelzeile(blatt, 2, 'Betrieb', betriebText(d), letzteSpalte);
  schreibeTitelzeile(blatt, 3, 'Zeitraum', d.zeitraumAnzeige, letzteSpalte);
  schreibeTitelzeile(blatt, 4, 'Erstellt am', d.erstelltAmAnzeige, letzteSpalte);
  schreibeTitelzeile(blatt, 5, 'Grenzwert aktuell', d.grenzwertAktuell, letzteSpalte, '0.0" % TPM"');

  schreibeKopfzeile(blatt, KOPF_ZEILE, SPALTEN);

  let zeilenNr = KOPF_ZEILE;
  for (const z of d.zeilen) {
    zeilenNr += 1;
    const zeile = blatt.getRow(zeilenNr);
    const werte = [
      z.excelDatum, z.excelZeit, z.fritteuse, z.eintrag, z.tpm, z.temp, z.grenzwert,
      z.ueberschrittenText, z.erfassung, z.visum || null, z.bemerkung || null,
    ];
    const farbe = z.ueberschritten ? FARBE_UEBERSCHRITTEN : z.art === 'oelwechsel' ? FARBE_OELWECHSEL : null;
    SPALTEN.forEach((spalte, i) => {
      const zelle = zeile.getCell(i + 1);
      zelle.value = xmlSicher(werte[i]);
      if (spalte.format) zelle.numFmt = spalte.format;
      zelle.alignment = { vertical: 'top', horizontal: spalte.ausrichtung ?? 'left', wrapText: spalte.umbruch === true };
      zelle.border = rahmen();
      if (farbe) zelle.fill = fuellung(farbe);
    });
    if (z.ueberschritten) {
      zeile.getCell(5).font = { bold: true };
      zeile.getCell(8).font = { bold: true, color: { argb: FARBE_WARNTEXT } };
    }
    if (z.art === 'oelwechsel') zeile.getCell(4).font = { bold: true };
  }

  if (d.zeilen.length === 0) {
    zeilenNr += 1;
    blatt.mergeCells(zeilenNr, 1, zeilenNr, letzteSpalte);
    const hinweis = blatt.getCell(zeilenNr, 1);
    hinweis.value = 'Keine Einträge im gewählten Zeitraum.';
    hinweis.font = { italic: true };
    blatt.autoFilter = { from: { row: KOPF_ZEILE, column: 1 }, to: { row: KOPF_ZEILE, column: letzteSpalte } };
  } else {
    blatt.autoFilter = { from: { row: KOPF_ZEILE, column: 1 }, to: { row: zeilenNr, column: letzteSpalte } };
  }
  druckEinstellungen(blatt, d, KOPF_ZEILE);
}

function blattZusammenfassung(mappe, d) {
  const blatt = mappe.addWorksheet(BLATT_ZUSAMMENFASSUNG, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: KOPF_ZEILE_ZUSAMMENFASSUNG }],
  });
  const letzteSpalte = SPALTEN_ZUSAMMENFASSUNG.length;
  SPALTEN_ZUSAMMENFASSUNG.forEach((spalte, i) => { blatt.getColumn(i + 1).width = spalte.breite; });
  const nameVon = (k) => (k.aktiv ? k.fritteuse : `${k.fritteuse} (deaktiviert)`);
  blatt.getColumn(1).width = breiteFuer(
    d.zusammenfassung.map(nameVon), SPALTEN_ZUSAMMENFASSUNG[0].breite, FRITTEUSE_BREITE_MAX_ZUSAMMENFASSUNG,
  );

  blatt.mergeCells(1, 1, 1, letzteSpalte);
  const titel = blatt.getCell(1, 1);
  titel.value = 'Frittieröl-Kontrolle – Zusammenfassung pro Fritteuse';
  titel.font = { bold: true, size: 14 };
  blatt.getRow(1).height = 24;
  blatt.getCell(2, 1).value = 'Betrieb';
  blatt.getCell(2, 1).font = { bold: true };
  blatt.mergeCells(2, 2, 2, letzteSpalte);
  blatt.getCell(2, 2).value = betriebText(d);
  blatt.getCell(3, 1).value = 'Zeitraum';
  blatt.getCell(3, 1).font = { bold: true };
  blatt.mergeCells(3, 2, 3, letzteSpalte);
  blatt.getCell(3, 2).value = `${d.zeitraumAnzeige} (${d.tageImZeitraum} ${d.tageImZeitraum === 1 ? 'Tag' : 'Tage'})`;

  schreibeKopfzeile(blatt, KOPF_ZEILE_ZUSAMMENFASSUNG, SPALTEN_ZUSAMMENFASSUNG);

  const schreibe = (zeilenNr, k, name, fett) => {
    const zeile = blatt.getRow(zeilenNr);
    const werte = [
      name, k.anzahlMessungen, k.tageMitMessung, k.tageImZeitraum, k.ueberschreitungen, k.anzahlOelwechsel,
      k.hoechsterTpm ?? KEIN_WERT, k.durchschnittTpm ?? KEIN_WERT,
    ];
    SPALTEN_ZUSAMMENFASSUNG.forEach((spalte, i) => {
      const zelle = zeile.getCell(i + 1);
      zelle.value = xmlSicher(werte[i]);
      if (spalte.format && typeof werte[i] === 'number') zelle.numFmt = spalte.format;
      zelle.alignment = { vertical: 'top', horizontal: spalte.ausrichtung ?? 'left', wrapText: i === 0 };
      zelle.border = rahmen();
      if (fett) zelle.font = { bold: true };
    });
    if (k.ueberschreitungen > 0) {
      zeile.getCell(5).fill = fuellung(FARBE_UEBERSCHRITTEN);
      zeile.getCell(5).font = { bold: true, color: { argb: FARBE_WARNTEXT } };
    }
  };

  let zeilenNr = KOPF_ZEILE_ZUSAMMENFASSUNG;
  for (const k of d.zusammenfassung) {
    zeilenNr += 1;
    schreibe(zeilenNr, k, nameVon(k), false);
  }
  zeilenNr += 1;
  schreibe(zeilenNr, d.gesamt, 'Total', true);
  druckEinstellungen(blatt, d, KOPF_ZEILE_ZUSAMMENFASSUNG);
}

/**
 * Erzeugt die Excel-Datei.
 * @param d Ergebnis von baueExportDaten()
 * @returns {Promise<Buffer>}
 */
export async function erzeugeXlsx(d) {
  const mappe = new ExcelJS.Workbook();
  mappe.creator = 'Frittieröl-Kontrolle';
  mappe.lastModifiedBy = 'Frittieröl-Kontrolle';
  mappe.created = d.erstelltAm;
  mappe.modified = d.erstelltAm;
  mappe.title = `Frittieröl-Kontrolle ${d.zeitraumAnzeige}`;
  blattEintraege(mappe, d);
  blattZusammenfassung(mappe, d);
  return Buffer.from(await mappe.xlsx.writeBuffer());
}

export function xlsxDateiname(von, bis) {
  return `Frittieroel-Kontrolle_${von}_${bis}.xlsx`;
}
