// PDF-Export (pdfkit, A4 hoch): Nachweis der Selbstkontrolle für die Lebensmittelkontrolle.
//
// Aufbau: Kopf mit Betrieb/Zeitraum/Messgerät/Grenzwert und Legende, Zusammenfassung pro Fritteuse,
// Haupttabelle (Kopfzeile auf jeder Seite wiederholt), Unterschriftszeilen, Fusszeile «Seite X von Y».
//
// Das Layout läuft zweimal: zuerst ein Probelauf, der nur misst und die Seiten zählt (für «von Y»),
// dann der eigentliche Lauf. So muss pdfkit nicht alle Seiten gleichzeitig im Speicher halten –
// auch ein Export über zehn Jahre (rund 300 Seiten) bleibt sparsam.
// Es werden nur die eingebauten Helvetica-Schriften verwendet; Zeichen ausserhalb von WinAnsi
// werden durch «?» ersetzt.

import PDFDocument from 'pdfkit';
import { KEIN_WERT } from './export-daten.js';
import { formatWert } from '../public/js/shared/status.js';

export const PDF_MIME = 'application/pdf';

const SEITE_BREITE = 595.28;
const SEITE_HOEHE = 841.89;
const LINKS = 36;
const BREITE = SEITE_BREITE - 2 * LINKS;
const OBEN = 40;
const OBEN_FOLGESEITE = 58;         // unter der kleinen Kopfzeile der Folgeseiten
const UNTEN = SEITE_HOEHE - 54;      // Unterkante des Inhalts
const FUSS_Y = SEITE_HOEHE - 36;

const NORMAL = 'Helvetica';
const FETT = 'Helvetica-Bold';
const KURSIV = 'Helvetica-Oblique';

const SCHWARZ = '#111111';
const GRAU = '#555b63';
const LINIE_HELL = '#c9cdd3';
const LINIE_DUNKEL = '#1f2933';
const KOPF_FLAECHE = '#dfe4ea';
const ZEBRA = '#f4f5f7';
const ROT_HELL = '#fbd3d3';
const ROT_TEXT = '#b00020';
const BLAU_HELL = '#d8e8f8';

const SCHRIFT_TABELLE = 8.5;
const SCHRIFT_KOPF = 8;
const ZELLE_X = 4;          // Innenabstand links/rechts
const ZELLE_Y = 3.4;        // Innenabstand oben/unten
const ZEILE_MIN = 16;
const UNTERSCHRIFT_HOEHE = 84; // Abstand, Linien und Beschriftung der Unterschriftszeilen

// Zeichen, die WinAnsi (CP1252) zusätzlich zu Latin-1 kennt.
const WINANSI_ZUSATZ = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

/** Ersetzt alles, was die eingebauten PDF-Schriften nicht darstellen können, durch «?». */
export function winAnsi(text) {
  let ergebnis = '';
  for (const zeichen of String(text ?? '')) {
    const code = zeichen.codePointAt(0);
    if (code === 0x0a) ergebnis += '\n';
    else if (code === 0x09) ergebnis += ' ';
    else if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINANSI_ZUSATZ.has(code)) ergebnis += zeichen;
    else ergebnis += '?';
  }
  return ergebnis;
}

const HAUPT_SPALTEN = (() => {
  const spalten = [
    // Die festen Spalten sind so schmal wie ihr Titel bzw. ihr breitester Wert es erlaubt – der
    // gewonnene Platz geht an die Fritteuse, damit Namen bis rund 22 Zeichen auf eine Zeile passen.
    { titel: 'Datum', breite: 51 },
    { titel: 'Uhrzeit', breite: 36 },
    { titel: 'Fritteuse', breite: 100 },
    { titel: 'Eintrag', breite: 50 },
    { titel: 'TPM %', breite: 35, ausrichtung: 'right' },
    { titel: 'Temp. °C', breite: 43, ausrichtung: 'right' },
    { titel: 'Grenzwert %', breite: 58, ausrichtung: 'right' },
    { titel: 'Überschritten', breite: 61, ausrichtung: 'center' },
    { titel: 'Erfassung', breite: 48 },
    { titel: 'Visum', breite: 0 },
  ];
  spalten[9].breite = BREITE - spalten.reduce((summe, s) => summe + s.breite, 0);
  return mitPositionen(spalten);
})();

const SUMMEN_SPALTEN = (() => {
  const spalten = [
    { titel: 'Fritteuse', breite: 0 },
    { titel: 'Anzahl Messungen', breite: 56, ausrichtung: 'right' },
    { titel: 'Tage mit Messung / Tage im Zeitraum', breite: 86, ausrichtung: 'right' },
    { titel: 'Überschreitungen', breite: 80, ausrichtung: 'right' },
    { titel: 'Anzahl Ölwechsel', breite: 52, ausrichtung: 'right' },
    { titel: 'Höchster TPM-Wert %', breite: 58, ausrichtung: 'right' },
    { titel: 'Durchschnitt TPM %', breite: 61, ausrichtung: 'right' },
  ];
  spalten[0].breite = BREITE - spalten.reduce((summe, s) => summe + s.breite, 0);
  return mitPositionen(spalten);
})();

function mitPositionen(spalten) {
  let x = LINKS;
  for (const spalte of spalten) {
    spalte.x = x;
    x += spalte.breite;
  }
  return spalten;
}

/**
 * Erzeugt das PDF.
 * @param d Ergebnis von baueExportDaten()
 * @param {{ komprimieren?: boolean }} optionen  komprimieren: false erzeugt lesbare Seiteninhalte (für Tests)
 * @returns {Promise<Buffer>}
 */
export function erzeugePdf(d, { komprimieren = true } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0, // Seitenumbrüche steuert dieser Code selbst
      compress: komprimieren,
      lang: 'de-CH',
      displayTitle: true,
      info: {
        Title: `Frittieröl-Kontrolle – Nachweis Selbstkontrolle ${d.zeitraumAnzeige}`,
        Author: d.betriebName || 'Frittieröl-Kontrolle',
        Subject: 'Selbstkontrolle Frittieröl (TPM-Messungen und Ölwechsel)',
        Creator: 'Frittieröl-Kontrolle',
        CreationDate: d.erstelltAm,
      },
    });
    const teile = [];
    doc.on('data', (teil) => teile.push(teil));
    doc.on('end', () => resolve(Buffer.concat(teile)));
    doc.on('error', reject);
    try {
      const gesamtSeiten = zeichne(doc, d, null); // Probelauf: nur messen und Seiten zählen
      const gezeichnet = zeichne(doc, d, gesamtSeiten);
      if (gezeichnet !== gesamtSeiten) throw new Error(`PDF-Layout uneinheitlich: ${gesamtSeiten} gezählt, ${gezeichnet} gezeichnet`);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

export function pdfDateiname(von, bis) {
  return `Frittieroel-Kontrolle_${von}_${bis}.pdf`;
}

/**
 * Setzt das ganze Dokument.
 * @param {number|null} gesamtSeiten  null = Probelauf (nichts zeichnen, nur Seiten zählen)
 * @returns {number} Anzahl Seiten
 */
function zeichne(doc, d, gesamtSeiten) {
  const malen = gesamtSeiten !== null;
  let y = OBEN;
  let seite = 1;

  // ---- Grundbausteine -----------------------------------------------------------------------

  /** Einzeiliger Text; gibt die Breite zurück. */
  const text = (inhalt, x, yPos, { schrift = NORMAL, groesse = SCHRIFT_TABELLE, farbe = SCHWARZ, breite = null, ausrichtung = 'left' } = {}) => {
    const s = winAnsi(inhalt).replace(/\n/g, ' ');
    doc.font(schrift).fontSize(groesse);
    const w = doc.widthOfString(s);
    if (!malen) return w;
    let px = x;
    if (breite !== null && ausrichtung === 'right') px = x + breite - w;
    else if (breite !== null && ausrichtung === 'center') px = x + (breite - w) / 2;
    doc.fillColor(farbe).text(s, px, yPos, { lineBreak: false });
    return w;
  };

  /** Höhe eines umbrochenen Textblocks in der aktuellen Schrift. */
  const blockHoehe = (inhalt, breite, { schrift = NORMAL, groesse = SCHRIFT_TABELLE } = {}) => {
    doc.font(schrift).fontSize(groesse);
    return doc.heightOfString(winAnsi(inhalt), { width: breite, lineGap: 0.6 });
  };

  /** Umbrochener Textblock; gibt die Höhe zurück. */
  const block = (inhalt, x, yPos, breite, { schrift = NORMAL, groesse = SCHRIFT_TABELLE, farbe = SCHWARZ, ausrichtung = 'left' } = {}) => {
    const s = winAnsi(inhalt);
    doc.font(schrift).fontSize(groesse);
    const h = doc.heightOfString(s, { width: breite, lineGap: 0.6 });
    if (malen) doc.fillColor(farbe).text(s, x, yPos, { width: breite, lineGap: 0.6, align: ausrichtung });
    return h;
  };

  /** Kürzt einen einzeiligen Text mit «…», bis er in die Breite passt. */
  const gekuerzt = (inhalt, breite, { schrift = NORMAL, groesse = SCHRIFT_TABELLE } = {}) => {
    let s = winAnsi(inhalt).replace(/\n/g, ' ');
    doc.font(schrift).fontSize(groesse);
    if (doc.widthOfString(s) <= breite) return s;
    while (s.length > 1 && doc.widthOfString(`${s}…`) > breite) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  };

  const linie = (x1, y1, x2, y2, staerke = 0.5, farbe = LINIE_HELL) => {
    if (malen) doc.save().lineWidth(staerke).strokeColor(farbe).moveTo(x1, y1).lineTo(x2, y2).stroke().restore();
  };

  const flaeche = (x, yPos, breite, hoehe, farbe) => {
    if (malen) doc.save().rect(x, yPos, breite, hoehe).fill(farbe).restore();
  };

  /** Fusszeile auf jeder Seite, auf Folgeseiten zusätzlich eine kleine Kopfzeile mit Betrieb und Zeitraum. */
  const seitenRahmen = () => {
    if (!malen) return;
    linie(LINKS, FUSS_Y - 6, LINKS + BREITE, FUSS_Y - 6, 0.5);
    text(`Frittieröl-Kontrolle · erstellt am ${d.erstelltAmAnzeige}`, LINKS, FUSS_Y, { groesse: 7.5, farbe: GRAU });
    text(`Seite ${seite} von ${gesamtSeiten}`, LINKS, FUSS_Y, { groesse: 7.5, farbe: GRAU, breite: BREITE, ausrichtung: 'right' });
    if (seite > 1) {
      const wTitel = text('Frittieröl-Kontrolle – Nachweis Selbstkontrolle', LINKS, 36, { schrift: FETT, groesse: 8, farbe: GRAU });
      const rechts = [d.betriebName, d.zeitraumAnzeige].filter(Boolean).join(' · ');
      const platz = BREITE - wTitel - 20;
      text(gekuerzt(rechts, platz, { groesse: 8 }), LINKS + wTitel + 20, 36, { groesse: 8, farbe: GRAU, breite: platz, ausrichtung: 'right' });
      linie(LINKS, 49, LINKS + BREITE, 49, 0.5);
    }
  };

  const neueSeite = () => {
    seite += 1;
    if (malen) doc.addPage(); // die vorherige Seite ist damit abgeschlossen und wird ausgegeben
    seitenRahmen();
    y = OBEN_FOLGESEITE;
  };

  /** Sorgt dafür, dass noch «hoehe» Punkte Platz sind; gibt true zurück, wenn umgebrochen wurde. */
  const brauchePlatz = (hoehe) => {
    if (y + hoehe <= UNTEN) return false;
    neueSeite();
    return true;
  };

  const ueberschrift = (inhalt) => {
    text(inhalt, LINKS, y, { schrift: FETT, groesse: 10.5 });
    y += 16;
  };

  // ---- Tabellen -----------------------------------------------------------------------------

  const kopfHoehe = (spalten) => {
    doc.font(FETT).fontSize(SCHRIFT_KOPF);
    const hoechste = Math.max(...spalten.map((s) => doc.heightOfString(winAnsi(s.titel), { width: s.breite - 2 * ZELLE_X })));
    return Math.max(18, hoechste + 8);
  };

  const zeichneKopf = (spalten) => {
    const h = kopfHoehe(spalten);
    flaeche(LINKS, y, BREITE, h, KOPF_FLAECHE);
    for (const s of spalten) {
      if (!malen) break;
      const breite = s.breite - 2 * ZELLE_X;
      doc.font(FETT).fontSize(SCHRIFT_KOPF).fillColor(SCHWARZ);
      const eigene = doc.heightOfString(winAnsi(s.titel), { width: breite });
      // unten bündig, damit ein- und zweizeilige Titel auf einer Linie stehen
      doc.text(winAnsi(s.titel), s.x + ZELLE_X, y + h - 4 - eigene, { width: breite, align: s.ausrichtung ?? 'left' });
    }
    linie(LINKS, y, LINKS + BREITE, y, 0.9, LINIE_DUNKEL);
    linie(LINKS, y + h, LINKS + BREITE, y + h, 0.9, LINIE_DUNKEL);
    y += h;
  };

  /** Einzeilige Zelle innerhalb ihrer Spalte (bei Überlänge gekürzt). */
  const zelle = (spalte, inhalt, yPos, optionen = {}) => {
    if (!malen) return;
    const breite = spalte.breite - 2 * ZELLE_X;
    text(gekuerzt(inhalt, breite, optionen), spalte.x + ZELLE_X, yPos + ZELLE_Y, {
      ...optionen, breite, ausrichtung: spalte.ausrichtung ?? 'left',
    });
  };

  // ---- Kopf der ersten Seite ----------------------------------------------------------------

  seitenRahmen();
  text('Frittieröl-Kontrolle – Nachweis Selbstkontrolle', LINKS, y, { schrift: FETT, groesse: 15 });
  y += 22;
  linie(LINKS, y, LINKS + BREITE, y, 1.3, LINIE_DUNKEL);
  y += 10;

  {
    const rechtsX = LINKS + 318;
    const etikett = 46;
    const wertBreite = 318 - etikett - 16;
    let yLinks = y;
    let yRechts = y;

    text('Betrieb:', LINKS, yLinks + 0.8, { schrift: FETT, groesse: 9 });
    const adressZeilen = String(d.betriebAdresse ?? '').split('\n').map((z) => z.trim()).filter(Boolean);
    if (d.betriebName) {
      yLinks += block(d.betriebName, LINKS + etikett, yLinks, wertBreite, { schrift: FETT, groesse: 10 }) + 1.5;
    }
    for (const zeile of adressZeilen) {
      yLinks += block(zeile, LINKS + etikett, yLinks, wertBreite, { groesse: 9 }) + 1;
    }
    if (!d.betriebName && adressZeilen.length === 0) {
      // Platz zum Ausfüllen von Hand
      linie(LINKS + etikett, yLinks + 11, LINKS + etikett + wertBreite, yLinks + 11, 0.5, GRAU);
      yLinks += 14;
    }

    let w = text('Zeitraum: ', rechtsX, yRechts, { schrift: FETT, groesse: 9 });
    text(d.zeitraumAnzeige, rechtsX + w, yRechts, { groesse: 9 });
    yRechts += 13;
    text(`Erstellt am ${d.erstelltAmAnzeige}`, rechtsX, yRechts, { groesse: 9 });
    yRechts += 13;

    y = Math.max(yLinks, yRechts) + 5;

    w = text('Messgerät: ', LINKS, y, { schrift: FETT, groesse: 9 });
    text('testo 270 BT (Bluetooth)', LINKS + w, y, { groesse: 9 });
    y += 13;
    w = text('Grenzwert (aktuell): ', LINKS, y, { schrift: FETT, groesse: 9 });
    text(`${formatWert(d.grenzwertAktuell)} % TPM · gesetzlicher Höchstwert Schweiz: 27 % polare Anteile`, LINKS + w, y, { groesse: 9 });
    y += 18;
  }

  // Legende
  {
    const rand = 7;
    const erklaerung = 'TPM = Anteil polarer Verbindungen (Total Polar Materials) in Prozent. «Überschritten: Ja» heisst: '
      + 'Der TPM-Wert lag über dem Grenzwert, der bei der Messung eingestellt war. Erfassung «Bluetooth» = Wert '
      + 'automatisch vom Messgerät übernommen; «Manuell» = von Hand eingetragen. '
      + `Alle Zeitangaben in Ortszeit (${d.zeitzone}).`;
    const hErklaerung = blockHoehe(erklaerung, BREITE - 2 * rand, { groesse: 7.5 });
    const hoehe = rand + 11 + 5 + hErklaerung + rand - 1;
    if (malen) doc.save().lineWidth(0.6).roundedRect(LINKS, y, BREITE, hoehe, 3).fillAndStroke(ZEBRA, LINIE_HELL).restore();
    const yZeile = y + rand;
    let x = LINKS + rand;
    x += text('Legende:', x, yZeile, { schrift: FETT, groesse: 8 }) + 10;
    const muster = (farbe) => {
      if (malen) doc.save().lineWidth(0.5).rect(x, yZeile - 0.5, 10, 8.5).fillAndStroke(farbe, GRAU).restore();
      x += 14;
    };
    muster(ROT_HELL);
    x += text('Grenzwert überschritten – Öl muss gewechselt werden', x, yZeile, { groesse: 8 }) + 16;
    muster(BLAU_HELL);
    text('Ölwechsel erfasst', x, yZeile, { groesse: 8 });
    block(erklaerung, LINKS + rand, yZeile + 16, BREITE - 2 * rand, { groesse: 7.5, farbe: GRAU });
    y += hoehe + 16;
  }

  // ---- Zusammenfassung ----------------------------------------------------------------------

  ueberschrift('Zusammenfassung pro Fritteuse');
  zeichneKopf(SUMMEN_SPALTEN);
  {
    const zeile = (k, name, fett) => {
      const schrift = fett ? FETT : NORMAL;
      const nameBreite = SUMMEN_SPALTEN[0].breite - 2 * ZELLE_X;
      const hName = blockHoehe(name, nameBreite, { schrift });
      const h = Math.max(ZEILE_MIN, hName + 2 * ZELLE_Y);
      if (brauchePlatz(h)) zeichneKopf(SUMMEN_SPALTEN);
      if (fett) flaeche(LINKS, y, BREITE, h, ZEBRA);
      block(name, SUMMEN_SPALTEN[0].x + ZELLE_X, y + ZELLE_Y, nameBreite, { schrift });
      const werte = [
        String(k.anzahlMessungen),
        `${k.tageMitMessung} / ${k.tageImZeitraum}`,
        String(k.ueberschreitungen),
        String(k.anzahlOelwechsel),
        k.hoechsterTpm === null ? KEIN_WERT : formatWert(k.hoechsterTpm),
        k.durchschnittTpm === null ? KEIN_WERT : formatWert(k.durchschnittTpm),
      ];
      werte.forEach((wert, i) => {
        const warnung = i === 2 && k.ueberschreitungen > 0;
        zelle(SUMMEN_SPALTEN[i + 1], wert, y, { schrift: warnung ? FETT : schrift, farbe: warnung ? ROT_TEXT : SCHWARZ });
      });
      y += h;
      linie(LINKS, y, LINKS + BREITE, y, fett ? 0.9 : 0.4, fett ? LINIE_DUNKEL : LINIE_HELL);
    };
    for (const k of d.zusammenfassung) zeile(k, k.aktiv ? k.fritteuse : `${k.fritteuse} (deaktiviert)`, false);
    zeile(d.gesamt, 'Total', true);
  }
  y += 18;

  // ---- Haupttabelle -------------------------------------------------------------------------

  const [spDatum, spUhrzeit, spFritteuse, spEintrag, spTpm, spTemp, spGrenzwert, spUeber, spErfassung, spVisum] = HAUPT_SPALTEN;
  const bemerkungX = spTpm.x + ZELLE_X;
  const bemerkungBreite = spVisum.x - spTpm.x - 2 * ZELLE_X;
  const nameBreite = spFritteuse.breite - 2 * ZELLE_X;
  const visumBreite = spVisum.breite - 2 * ZELLE_X;
  const bemerkungText = (z) => (z.art === 'oelwechsel' && z.bemerkung !== '' ? `Bemerkung: ${z.bemerkung}` : '');

  const zeilenHoehen = d.zeilen.map((z) => {
    const bemerkung = bemerkungText(z);
    return Math.max(
      ZEILE_MIN,
      blockHoehe(z.fritteuse, nameBreite) + 2 * ZELLE_Y,
      z.visum ? blockHoehe(z.visum, visumBreite) + 2 * ZELLE_Y : 0,
      bemerkung ? blockHoehe(bemerkung, bemerkungBreite, { schrift: KURSIV }) + 2 * ZELLE_Y : 0,
    );
  });

  // Die Unterschrift soll nie allein auf einer Seite stehen: Die letzten Zeilen der Tabelle und der
  // Unterschriftsblock bleiben zusammen.
  const SCHLUSS_ZEILEN = 3;
  const schlussAb = Math.max(0, d.zeilen.length - SCHLUSS_ZEILEN);
  const HINWEIS_HOEHE = 24;
  const schlussHoehe = UNTERSCHRIFT_HOEHE
    + (d.zeilen.length === 0 ? HINWEIS_HOEHE : zeilenHoehen.slice(schlussAb).reduce((summe, h) => summe + h, 0));

  const anzahlText = d.zeilen.length === 1 ? '1 Eintrag' : `${d.zeilen.length} Einträge`;
  // Überschrift und Kopfzeile bleiben bei den ersten Zeilen (bei kurzen Tabellen: beim ganzen Rest).
  brauchePlatz(16 + kopfHoehe(HAUPT_SPALTEN) + (schlussAb === 0 ? schlussHoehe : 2 * ZEILE_MIN));
  ueberschrift(`Messungen und Ölwechsel (${anzahlText})`);
  zeichneKopf(HAUPT_SPALTEN);

  if (d.zeilen.length === 0) {
    text('Keine Einträge im gewählten Zeitraum.', LINKS + ZELLE_X, y + 6, { schrift: KURSIV, groesse: 9.5 });
    y += HINWEIS_HOEHE;
    linie(LINKS, y, LINKS + BREITE, y, 0.4);
  }

  d.zeilen.forEach((z, index) => {
    const istWechsel = z.art === 'oelwechsel';
    const bemerkung = bemerkungText(z);
    const hatBemerkung = bemerkung !== '';
    const h = zeilenHoehen[index];
    // Ab hier muss der Rest samt Unterschrift auf die Seite passen – sonst jetzt umbrechen.
    const noetig = index === schlussAb && schlussAb > 0 ? schlussHoehe : h;
    if (brauchePlatz(noetig)) zeichneKopf(HAUPT_SPALTEN);

    const hintergrund = z.ueberschritten ? ROT_HELL : istWechsel ? BLAU_HELL : index % 2 === 1 ? ZEBRA : null;
    if (hintergrund) flaeche(LINKS, y, BREITE, h, hintergrund);

    zelle(spDatum, z.datum, y);
    zelle(spUhrzeit, z.uhrzeit, y);
    block(z.fritteuse, spFritteuse.x + ZELLE_X, y + ZELLE_Y, nameBreite);
    zelle(spEintrag, z.eintrag, y, { schrift: istWechsel ? FETT : NORMAL });
    if (hatBemerkung) {
      block(bemerkung, bemerkungX, y + ZELLE_Y, bemerkungBreite, { schrift: KURSIV });
    } else if (istWechsel) {
      for (const spalte of [spTpm, spTemp, spGrenzwert, spUeber, spErfassung]) zelle(spalte, KEIN_WERT, y, { farbe: GRAU });
    } else {
      zelle(spTpm, formatWert(z.tpm), y, { schrift: z.ueberschritten ? FETT : NORMAL });
      zelle(spTemp, z.temp === null ? KEIN_WERT : formatWert(z.temp), y);
      zelle(spGrenzwert, formatWert(z.grenzwert), y);
      zelle(spUeber, z.ueberschrittenText, y, z.ueberschritten ? { schrift: FETT, farbe: ROT_TEXT } : {});
      zelle(spErfassung, z.erfassung, y);
    }
    if (z.visum) block(z.visum, spVisum.x + ZELLE_X, y + ZELLE_Y, visumBreite);

    y += h;
    linie(LINKS, y, LINKS + BREITE, y, 0.4);
  });

  // ---- Unterschrift -------------------------------------------------------------------------

  brauchePlatz(UNTERSCHRIFT_HOEHE);
  y += 56;
  const ortBreite = 200;
  const unterschriftX = LINKS + 250;
  linie(LINKS, y, LINKS + ortBreite, y, 0.7, SCHWARZ);
  linie(unterschriftX, y, LINKS + BREITE, y, 0.7, SCHWARZ);
  text('Ort, Datum', LINKS, y + 4, { groesse: 8, farbe: GRAU });
  text('Unterschrift verantwortliche Person', unterschriftX, y + 4, { groesse: 8, farbe: GRAU });

  return seite;
}
