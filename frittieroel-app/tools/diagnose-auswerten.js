#!/usr/bin/env node
// Wertet ein Diagnose-Protokoll der App aus (Einstellungen → Bluetooth → Diagnose → «Protokoll teilen»).
//
//   node tools/diagnose-auswerten.js diagnose.txt
//
// Das Werkzeug setzt die empfangenen Bluetooth-Daten neu zu Rahmen zusammen und zeigt, was das
// Messgerät wann gemeldet hat: Namen, Kanal-Nummern, Werte, Statuscodes. Damit lässt sich prüfen,
// wie ein echter testo 270 BT sendet, und die Zuordnung/Erkennung gezielt anpassen.
import { readFileSync } from 'node:fs';
import { FrameSammler, dekodiere, vonHex } from '../public/js/ble/testo-protokoll.js';

const datei = process.argv[2];
if (!datei) {
  console.error('Aufruf: node tools/diagnose-auswerten.js <protokoll.txt>');
  process.exit(1);
}

const zeilen = readFileSync(datei, 'utf8').split(/\r?\n/);
const muster = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3}) \[(\w+)\] (.*)$/;
const sammler = new FrameSammler({ verfallMs: 3000 });
const gesehen = new Map(); // schluessel -> {anzahl, min, max, status:Set}
let rahmen = 0, unbekannt = 0, crcFehler = 0;

for (const zeile of zeilen) {
  const m = muster.exec(zeile);
  if (!m) continue;
  const [, h, min, s, ms, art, text] = m;
  const t = ((+h * 60 + +min) * 60 + +s) * 1000 + +ms;
  const stempel = `${h}:${min}:${s}.${ms}`;
  if (art === 'senden') { console.log(`${stempel}  -> gesendet  ${text}`); continue; }
  if (art === 'gatt' || art === 'fehler') { console.log(`${stempel}  [${art}] ${text}`); continue; }
  if (art !== 'empfang') continue;
  for (const frame of sammler.fuettere(vonHex(text), t)) {
    rahmen++;
    if (!frame.crcOk) crcFehler++;
    const n = dekodiere(frame);
    const kopf = `${stempel}  <- cmd=0x${n.cmd.toString(16).padStart(2, '0')} seq=0x${n.seq.toString(16).padStart(2, '0')}`;
    if (n.art === 'werte') {
      const werte = n.werte.map((w) => {
        const e = gesehen.get(w.schluessel) ?? { anzahl: 0, min: Infinity, max: -Infinity, status: new Set() };
        e.anzahl++; e.min = Math.min(e.min, w.wert); e.max = Math.max(e.max, w.wert);
        if (w.status != null) e.status.add('0x' + w.status.toString(16).padStart(4, '0'));
        gesehen.set(w.schluessel, e);
        return `${w.schluessel}=${+w.wert.toFixed(3)}${w.status != null ? `[0x${w.status.toString(16).padStart(4, '0')}]` : ''}`;
      });
      console.log(`${kopf}  ${werte.join('  ')}${frame.crcOk ? '' : '  (CRC falsch)'}`);
    } else if (n.art === 'text') {
      console.log(`${kopf}  ${n.name} = «${n.text}»`);
    } else if (n.art === 'antwort') {
      console.log(`${kopf}  Antwort${n.name ? ` ${n.name}` : ''}${n.text ? ` = «${n.text}»` : ''}`);
    } else {
      unbekannt++;
      console.log(`${kopf}  UNBEKANNT${n.name ? ` name=${n.name}` : ''}  roh=${n.rohHex}`);
    }
  }
}

console.log('\n=== Zusammenfassung ===');
console.log(`Rahmen: ${rahmen}, davon unbekannter Aufbau: ${unbekannt}, CRC-Fehler: ${crcFehler}, übersprungene Bytes: ${sammler.verworfen}`);
if (sammler.puffer.length) console.log(`Unvollständiger Rest im Puffer: ${sammler.puffer.length} Bytes`);
if (!gesehen.size) {
  console.log('Keine Messwert-Meldungen gefunden. Entweder hat das Gerät nichts gesendet, oder es verwendet ein anderes Format (siehe UNBEKANNT-Zeilen und GATT-Übersicht).');
} else {
  console.log('Gemeldete Grössen (Schlüssel: Anzahl, kleinster..grösster Wert, Statuscodes):');
  for (const [schluessel, e] of [...gesehen].sort()) {
    console.log(`  ${schluessel.padEnd(34)} ${String(e.anzahl).padStart(5)}×  ${+e.min.toFixed(2)} .. ${+e.max.toFixed(2)}  ${[...e.status].join(',')}`);
  }
}
