// Tests der Datenhaltung (server/speicher.js) und der Eingabeprüfung (server/validierung.js).
// Jeder Test arbeitet in einem eigenen temporären Datenverzeichnis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Speicher, serialisiere, pruefeGeladeneDaten, BACKUPS_BEHALTEN } from '../server/speicher.js';
import {
  pruefeMessungEingabe, pruefeOelwechselEingabe, pruefeEinstellungenEingabe, pruefeFritteusenEingabe,
  pruefeBackup, bereinigeText, leseIsoZeit, pruefeZeit,
} from '../server/validierung.js';
import { ApiFehler } from '../server/fehler.js';
import { tagKey } from '../public/js/shared/zeit.js';

async function tempOrdner(t) {
  const ordner = await fs.mkdtemp(path.join(os.tmpdir(), 'fk-speicher-'));
  t.after(() => fs.rm(ordner, { recursive: true, force: true }));
  return ordner;
}

const jetztIso = (versatzMin = 0) => new Date(Date.now() + versatzMin * 60000).toISOString();

let zaehler = 0;
const neueId = () => `test-id-${String(++zaehler).padStart(4, '0')}`;

function messung(felder = {}) {
  return pruefeMessungEingabe({
    id: neueId(), fritteuseId: 'f1', zeit: jetztIso(-1), tpm: 18.5, temp: 172, quelle: 'bluetooth', ...felder,
  });
}

function oelwechsel(felder = {}) {
  return pruefeOelwechselEingabe({ id: neueId(), fritteuseId: 'f1', zeit: jetztIso(-1), ...felder });
}

const liesDatei = async (ordner) => JSON.parse(await fs.readFile(path.join(ordner, 'daten.json'), 'utf8'));

async function erwarteFehler(versprechen, status, muster = null) {
  await assert.rejects(versprechen, (e) => {
    assert.ok(e instanceof ApiFehler, `ApiFehler erwartet, erhalten: ${e}`);
    assert.equal(e.status, status);
    if (muster) assert.match(e.message, muster);
    return true;
  });
}

function erwarte400(fn, muster = null) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof ApiFehler, `ApiFehler erwartet, erhalten: ${e}`);
    assert.equal(e.status, 400);
    if (muster) assert.match(e.message, muster);
    return true;
  });
}

// ---------------------------------------------------------------------------------------------

test('Standarddaten: 3 Fritteusen, Grenzwert 24 %, Europe/Zurich – und sofort auf der Platte', async (t) => {
  const ordner = await tempOrdner(t);
  const speicher = await Speicher.oeffne({ dataDir: ordner });
  const d = speicher.daten;
  assert.equal(d.rev, 0);
  assert.deepEqual(d.einstellungen, {
    betriebName: '', betriebAdresse: '', grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null,
  });
  assert.deepEqual(d.fritteusen, [
    { id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true },
    { id: 'f2', name: 'Fritteuse 2', reihenfolge: 2, aktiv: true },
    { id: 'f3', name: 'Fritteuse 3', reihenfolge: 3, aktiv: true },
  ]);
  assert.deepEqual(d.messungen, []);
  assert.deepEqual(d.oelwechsel, []);

  const datei = await liesDatei(ordner);
  assert.equal(datei.version, 1);
  assert.equal(datei.rev, 0);
  assert.equal(datei.fritteusen.length, 3);
  await speicher.schliessen();
});

test('Zeitzone: Vorgabe wird übernommen und überschreibt den gespeicherten Wert; ungültige Vorgabe wird ignoriert', async (t) => {
  const ordner = await tempOrdner(t);
  let speicher = await Speicher.oeffne({ dataDir: ordner, zeitzone: 'Europe/Berlin' });
  assert.equal(speicher.daten.einstellungen.zeitzone, 'Europe/Berlin');
  await speicher.schliessen();

  speicher = await Speicher.oeffne({ dataDir: ordner }); // ohne Vorgabe bleibt der gespeicherte Wert
  assert.equal(speicher.daten.einstellungen.zeitzone, 'Europe/Berlin');
  await speicher.schliessen();

  speicher = await Speicher.oeffne({ dataDir: ordner, zeitzone: 'Mars/Olympus' });
  assert.equal(speicher.daten.einstellungen.zeitzone, 'Europe/Berlin');
  await speicher.schliessen();

  speicher = await Speicher.oeffne({ dataDir: ordner, zeitzone: 'Europe/Zurich' });
  assert.equal(speicher.daten.einstellungen.zeitzone, 'Europe/Zurich');
  assert.equal((await liesDatei(ordner)).einstellungen.zeitzone, 'Europe/Zurich');
  await speicher.schliessen();
});

test('Messung anlegen: Grenzwert und Überschreitung werden vom Server festgehalten, rev steigt um genau 1', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  const a = await speicher.messungAnlegen(messung({ tpm: 24 }));       // genau auf dem Grenzwert: nicht überschritten
  const b = await speicher.messungAnlegen(messung({ tpm: 24.1 }));     // darüber: überschritten
  assert.equal(a.neu, true);
  assert.equal(a.rev, 1);
  assert.equal(b.rev, 2);
  assert.equal(a.messung.grenzwert, 24);
  assert.equal(a.messung.ueberschritten, false);
  assert.equal(b.messung.ueberschritten, true);
  assert.match(a.messung.erstelltAm, /^\d{4}-\d{2}-\d{2}T/);

  // Grenzwert ändern: bestehende Messungen bleiben, neue bekommen den neuen Grenzwert
  const e = await speicher.einstellungenAendern(pruefeEinstellungenEingabe({ grenzwert: 20 }));
  assert.equal(e.rev, 3);
  const c = await speicher.messungAnlegen(messung({ tpm: 21 }));
  assert.equal(c.messung.grenzwert, 20);
  assert.equal(c.messung.ueberschritten, true);
  const gespeichert = speicher.daten.messungen;
  assert.equal(gespeichert[0].grenzwert, 24);
  assert.equal(gespeichert[0].ueberschritten, false);
  assert.equal(gespeichert[1].grenzwert, 24);
  assert.equal(gespeichert[1].ueberschritten, true);
  await speicher.schliessen();
});

test('Persistenz: nach dem Neustart ist alles wieder da', async (t) => {
  const ordner = await tempOrdner(t);
  let speicher = await Speicher.oeffne({ dataDir: ordner });
  const m = await speicher.messungAnlegen(messung({ tpm: 26.44, temp: 171.96, visum: 'MK', geraet: 'testo 270 BT', erkennung: 'auto-hold' }));
  const o = await speicher.oelwechselAnlegen(oelwechsel({ fritteuseId: 'f2', bemerkung: 'Öl komplett ersetzt', visum: 'AB' }));
  await speicher.einstellungenAendern(pruefeEinstellungenEingabe({
    betriebName: 'Restaurant Löwen', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich', grenzwert: 22.5,
    kanalzuordnung: { tpm: 'TPM#65', temp: 'Temperature#3', bestaetigt: false, art: 'name' },
  }));
  await speicher.fritteusenSetzen(pruefeFritteusenEingabe({ fritteusen: [{ id: 'f2', name: 'Pommes' }, { id: 'f1', name: 'Fisch' }, { id: 'f3', name: 'Fritteuse 3' }] }));
  const revVorher = speicher.rev;
  const datenVorher = JSON.parse(JSON.stringify(speicher.daten));
  await speicher.schliessen();

  speicher = await Speicher.oeffne({ dataDir: ordner });
  assert.equal(speicher.rev, revVorher);
  assert.equal(speicher.rev, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(speicher.daten)), datenVorher);
  assert.deepEqual(speicher.daten.messungen[0], m.messung);
  assert.equal(m.messung.tpm, 26.4);
  assert.equal(m.messung.temp, 172);
  assert.deepEqual(speicher.daten.oelwechsel[0], o.oelwechsel);
  assert.equal(speicher.daten.einstellungen.betriebAdresse, 'Hauptstrasse 1\n8000 Zürich');
  assert.deepEqual(speicher.daten.fritteusen.map((f) => [f.id, f.name, f.reihenfolge]), [['f2', 'Pommes', 1], ['f1', 'Fisch', 2], ['f3', 'Fritteuse 3', 3]]);
  await speicher.schliessen();
});

test('Idempotenz: dieselbe Kennung legt keinen zweiten Eintrag an und ändert rev nicht', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  const ereignisse = [];
  speicher.beiAenderung((e) => ereignisse.push(e));

  const eingabe = messung({ tpm: 19.2 });
  const erste = await speicher.messungAnlegen(eingabe);
  const zweite = await speicher.messungAnlegen({ ...eingabe, tpm: 30, fritteuseId: 'f3' }); // abweichender Inhalt wird ignoriert
  assert.equal(erste.neu, true);
  assert.equal(zweite.neu, false);
  assert.equal(zweite.rev, erste.rev);
  assert.deepEqual(zweite.messung, erste.messung);
  assert.equal(speicher.daten.messungen.length, 1);

  const wechsel = oelwechsel();
  const w1 = await speicher.oelwechselAnlegen(wechsel);
  const w2 = await speicher.oelwechselAnlegen(wechsel);
  assert.equal(w1.neu, true);
  assert.equal(w2.neu, false);
  assert.equal(w2.rev, 2);
  assert.equal(speicher.daten.oelwechsel.length, 1);

  assert.equal(ereignisse.length, 2, 'nur echte Änderungen werden gemeldet');
  assert.deepEqual(ereignisse.map((e) => [e.rev, e.typ, e.aktion]), [[1, 'messung', 'upsert'], [2, 'oelwechsel', 'upsert']]);
  await speicher.schliessen();
});

test('Löschen ist ein Markieren: Eintrag bleibt in der Datei, geht aber nicht mehr an die Clients', async (t) => {
  const ordner = await tempOrdner(t);
  const speicher = await Speicher.oeffne({ dataDir: ordner });
  const m = await speicher.messungAnlegen(messung());
  const o = await speicher.oelwechselAnlegen(oelwechsel());
  const ereignisse = [];
  speicher.beiAenderung((e) => ereignisse.push(e));

  const geloescht = await speicher.messungLoeschen(m.messung.id);
  assert.equal(geloescht.rev, 3);
  await speicher.oelwechselLoeschen(o.oelwechsel.id);
  assert.deepEqual(ereignisse, [
    { rev: 3, typ: 'messung', aktion: 'loeschen', daten: { id: m.messung.id } },
    { rev: 4, typ: 'oelwechsel', aktion: 'loeschen', daten: { id: o.oelwechsel.id } },
  ]);

  assert.deepEqual(speicher.clientDaten().messungen, []);
  assert.deepEqual(speicher.clientDaten().oelwechsel, []);
  const datei = await liesDatei(ordner);
  assert.equal(datei.messungen.length, 1);
  assert.equal(datei.messungen[0].geloescht, true);
  assert.match(datei.messungen[0].geloeschtAm, /^\d{4}-/);
  assert.equal(datei.oelwechsel[0].geloescht, true);

  // nochmals löschen oder ändern: unbekannt
  await erwarteFehler(speicher.messungLoeschen(m.messung.id), 404);
  await erwarteFehler(speicher.messungAendern(m.messung.id, { fritteuseId: 'f2' }), 404);
  await erwarteFehler(speicher.oelwechselLoeschen(o.oelwechsel.id), 404);
  // erneutes Anlegen mit der gelöschten Kennung erweckt den Eintrag nicht wieder zum Leben
  await erwarteFehler(speicher.messungAnlegen(messung({ id: m.messung.id })), 410);
  assert.equal(speicher.rev, 4);
  await speicher.schliessen();
});

test('Messung einer anderen Fritteuse zuordnen: setzt geaendertAm, Grenzwert-Stempel bleibt', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  const m = await speicher.messungAnlegen(messung({ tpm: 30 }));
  const g = await speicher.messungAendern(m.messung.id, { fritteuseId: 'f3' });
  assert.equal(g.rev, 2);
  assert.equal(g.messung.fritteuseId, 'f3');
  assert.match(g.messung.geaendertAm, /^\d{4}-/);
  assert.equal(g.messung.grenzwert, 24);
  assert.equal(g.messung.ueberschritten, true);
  assert.equal(g.messung.erstelltAm, m.messung.erstelltAm);

  await erwarteFehler(speicher.messungAendern(m.messung.id, { fritteuseId: 'gibt-es-nicht' }), 400, /Unbekannte Fritteuse/);
  await erwarteFehler(speicher.messungAendern('unbekannte-id', { fritteuseId: 'f1' }), 404);
  await erwarteFehler(speicher.messungAnlegen(messung({ fritteuseId: 'f9' })), 400, /Unbekannte Fritteuse/);
  await erwarteFehler(speicher.oelwechselAnlegen(oelwechsel({ fritteuseId: 'f9' })), 400, /Unbekannte Fritteuse/);
  assert.equal(speicher.rev, 2, 'abgelehnte Änderungen erhöhen rev nicht');
  await speicher.schliessen();
});

test('Fritteusen: umbenennen, sortieren, hinzufügen, entfernen bzw. deaktivieren', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  await speicher.messungAnlegen(messung({ fritteuseId: 'f2' })); // f2 hat einen Eintrag

  // f1 und f2 fehlen in der Liste: f1 (ohne Einträge) wird entfernt, f2 bleibt deaktiviert erhalten
  const r = await speicher.fritteusenSetzen(pruefeFritteusenEingabe({
    fritteusen: [{ id: 'f3', name: '  Fisch  ' }, { name: 'Neue Fritteuse' }, { id: 'unbekannt', name: 'Noch eine' }],
  }));
  assert.equal(r.fritteusen.length, 4);
  assert.deepEqual(r.fritteusen.map((f) => [f.name, f.reihenfolge, f.aktiv]), [
    ['Fisch', 1, true], ['Neue Fritteuse', 2, true], ['Noch eine', 3, true], ['Fritteuse 2', 4, false],
  ]);
  assert.equal(r.fritteusen[0].id, 'f3');
  assert.equal(r.fritteusen[3].id, 'f2');
  const neueIds = [r.fritteusen[1].id, r.fritteusen[2].id];
  for (const id of neueIds) assert.match(id, /^[A-Za-z0-9_-]{2,64}$/);
  assert.notEqual(neueIds[0], neueIds[1]);
  assert.ok(!neueIds.includes('unbekannt'), 'unbekannte Kennungen werden vom Server neu vergeben');
  assert.ok(!speicher.daten.fritteusen.some((f) => f.id === 'f1'));

  // wieder aktivieren und deaktivieren über das Feld aktiv
  const r2 = await speicher.fritteusenSetzen(pruefeFritteusenEingabe({
    fritteusen: [{ id: 'f2', name: 'Fritteuse 2', aktiv: true }, { id: 'f3', name: 'Fisch', aktiv: false }],
  }));
  assert.deepEqual(r2.fritteusen.map((f) => [f.id, f.aktiv]), [['f2', true], ['f3', false]]);

  // mindestens eine aktive Fritteuse muss bleiben
  await erwarteFehler(speicher.fritteusenSetzen(pruefeFritteusenEingabe({
    fritteusen: [{ id: 'f2', name: 'Fritteuse 2', aktiv: false }, { id: 'f3', name: 'Fisch', aktiv: false }],
  })), 400, /aktiv/);
  // doppelte Kennung in der Liste
  await erwarteFehler(speicher.fritteusenSetzen(pruefeFritteusenEingabe({
    fritteusen: [{ id: 'f2', name: 'A' }, { id: 'f2', name: 'B' }],
  })), 400, /doppelt/);
  assert.equal(speicher.rev, 3);
  await speicher.schliessen();
});

test('Defekte Datei: wird umbenannt statt überschrieben, die App startet mit Standarddaten', async (t) => {
  const ordner = await tempOrdner(t);
  const kaputt = '{"version":1,"rev":12,"messungen":[{"id":"abc"';
  await fs.writeFile(path.join(ordner, 'daten.json'), kaputt);
  const meldungen = [];
  const log = { info() {}, warn() {}, fehler() {}, laut: (...zeilen) => meldungen.push(zeilen.join('\n')) };

  const speicher = await Speicher.oeffne({ dataDir: ordner, log });
  assert.equal(speicher.rev, 0);
  assert.equal(speicher.daten.fritteusen.length, 3);
  assert.deepEqual(speicher.daten.messungen, []);

  const dateien = await fs.readdir(ordner);
  const defekte = dateien.filter((n) => /^daten\.defekt-.+\.json$/.test(n));
  assert.equal(defekte.length, 1);
  assert.equal(await fs.readFile(path.join(ordner, defekte[0]), 'utf8'), kaputt, 'Inhalt der defekten Datei bleibt erhalten');
  assert.equal(speicher.defekteDatei, path.join(ordner, defekte[0]));
  assert.equal(meldungen.length, 1, 'es wird laut gewarnt');
  assert.match(meldungen[0], /DEFEKT/);

  // die neue Datei ist gültig und die App arbeitet normal weiter
  assert.equal((await liesDatei(ordner)).rev, 0);
  await speicher.messungAnlegen(messung());
  assert.equal((await liesDatei(ordner)).messungen.length, 1);
  await speicher.schliessen();
});

test('Defekte Datei: auch gültiges JSON mit falscher Form gilt als defekt', async (t) => {
  for (const inhalt of [
    '[]',
    '{"version":2,"rev":0,"einstellungen":{},"fritteusen":[],"messungen":[],"oelwechsel":[]}',
    '{"version":1,"rev":-1,"einstellungen":{},"fritteusen":[],"messungen":[],"oelwechsel":[]}',
    '{"version":1,"rev":3,"einstellungen":{},"fritteusen":[],"messungen":"x","oelwechsel":[]}',
    '{"version":1,"rev":3,"einstellungen":{},"fritteusen":[],"messungen":[{"id":"abcdefgh","fritteuseId":"f1","zeit":"kein Datum","tpm":20,"temp":170,"grenzwert":24}],"oelwechsel":[]}',
    '',
  ]) {
    const ordner = await tempOrdner(t);
    await fs.writeFile(path.join(ordner, 'daten.json'), inhalt);
    const speicher = await Speicher.oeffne({ dataDir: ordner });
    assert.equal(speicher.rev, 0, inhalt);
    assert.ok(speicher.defekteDatei, inhalt);
    assert.equal(await fs.readFile(speicher.defekteDatei, 'utf8'), inhalt);
    await speicher.schliessen();
  }
});

test('Geladene Datei: fehlende Einstellungen werden ergänzt, Einträge bleiben unverändert', () => {
  const d = pruefeGeladeneDaten({
    version: 1, rev: 7, einstellungen: { grenzwert: 99, zeitzone: 'Nirgendwo/Nix' }, fritteusen: [],
    messungen: [{ id: 'abcdefgh', fritteuseId: 'f1', zeit: '2026-12-01T07:00:00.000Z', tpm: 25, grenzwert: 24, quelle: 'bluetooth', extra: 'bleibt' }],
    oelwechsel: [],
  });
  assert.equal(d.rev, 7);
  assert.equal(d.einstellungen.grenzwert, 24);
  assert.equal(d.einstellungen.zeitzone, 'Europe/Zurich');
  assert.equal(d.einstellungen.kanalzuordnung, null);
  assert.equal(d.fritteusen.length, 3, 'ohne Fritteusen gelten die drei Standard-Fritteusen');
  assert.equal(d.messungen[0].ueberschritten, true);
  assert.equal(d.messungen[0].temp, null);
  assert.equal(d.messungen[0].extra, 'bleibt');
});

test('Viele gleichzeitige Änderungen: nichts geht verloren, rev zählt lückenlos, keine temporären Dateien', async (t) => {
  const ordner = await tempOrdner(t);
  const speicher = await Speicher.oeffne({ dataDir: ordner });
  const revs = [];
  speicher.beiAenderung((e) => revs.push(e.rev));
  const ergebnisse = await Promise.all(Array.from({ length: 60 }, (_, i) => speicher.messungAnlegen(messung({ fritteuseId: `f${(i % 3) + 1}`, tpm: 10 + (i % 20) }))));
  assert.deepEqual(ergebnisse.map((r) => r.rev), Array.from({ length: 60 }, (_, i) => i + 1));
  assert.deepEqual(revs, Array.from({ length: 60 }, (_, i) => i + 1));
  const datei = await liesDatei(ordner);
  assert.equal(datei.rev, 60);
  assert.equal(datei.messungen.length, 60);
  assert.equal(new Set(datei.messungen.map((m) => m.id)).size, 60);
  assert.deepEqual((await fs.readdir(ordner)).filter((n) => n.includes('.tmp-')), []);
  await speicher.schliessen();
});

test('Schreibfehler: Zustand und rev bleiben unverändert, es wird nichts gemeldet', async (t) => {
  const ordner = await tempOrdner(t);
  const speicher = await Speicher.oeffne({ dataDir: ordner });
  await speicher.messungAnlegen(messung());
  const ereignisse = [];
  speicher.beiAenderung((e) => ereignisse.push(e));

  await fs.rm(ordner, { recursive: true, force: true }); // Datenverzeichnis verschwindet (z.B. Volume abgehängt)
  await erwarteFehler(speicher.messungAnlegen(messung({ tpm: 33 })), 500, /nicht gespeichert/);
  assert.equal(speicher.rev, 1);
  assert.equal(speicher.daten.messungen.length, 1);
  assert.deepEqual(ereignisse, []);

  // sobald das Verzeichnis wieder da ist, funktioniert das Speichern wieder
  await fs.mkdir(ordner, { recursive: true });
  const r = await speicher.messungAnlegen(messung({ tpm: 33 }));
  assert.equal(r.rev, 2);
  assert.equal((await liesDatei(ordner)).messungen.length, 2);
  await speicher.schliessen();
});

test('Tages-Backup: beim Start erstellt, nicht überschrieben, höchstens 60 bleiben', async (t) => {
  const ordner = await tempOrdner(t);
  const backups = path.join(ordner, 'backups');
  await fs.mkdir(backups, { recursive: true });
  // 70 alte Backups und eine fremde Datei
  for (let i = 0; i < 70; i++) {
    const tag = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    await fs.writeFile(path.join(backups, `daten-${tag}.json`), '{}');
  }
  await fs.writeFile(path.join(backups, 'notiz.txt'), 'bleibt');

  let speicher = await Speicher.oeffne({ dataDir: ordner });
  const heute = `daten-${tagKey(new Date(), 'Europe/Zurich')}.json`;
  let namen = (await fs.readdir(backups)).filter((n) => /^daten-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  assert.equal(namen.length, BACKUPS_BEHALTEN);
  assert.equal(namen.at(-1), heute);
  assert.equal(namen[0], 'daten-2025-01-12.json', 'die ältesten Backups werden entfernt');
  assert.ok((await fs.readdir(backups)).includes('notiz.txt'));
  const backupInhalt = await fs.readFile(path.join(backups, heute), 'utf8');
  assert.equal(JSON.parse(backupInhalt).rev, 0);

  // Änderungen am selben Tag und ein Neustart überschreiben das Tages-Backup nicht
  await speicher.messungAnlegen(messung());
  await speicher.schliessen();
  speicher = await Speicher.oeffne({ dataDir: ordner });
  assert.equal(await fs.readFile(path.join(backups, heute), 'utf8'), backupInhalt);
  namen = (await fs.readdir(backups)).filter((n) => /^daten-/.test(n));
  assert.equal(namen.length, BACKUPS_BEHALTEN);
  await speicher.schliessen();
});

test('Wiederherstellen: ersetzt die Daten, sichert die bisherigen vorher, rev zählt weiter', async (t) => {
  const quelle = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  await quelle.messungAnlegen(messung({ tpm: 25 }));
  const geloescht = await quelle.messungAnlegen(messung({ tpm: 12 }));
  await quelle.messungLoeschen(geloescht.messung.id);
  await quelle.oelwechselAnlegen(oelwechsel({ bemerkung: 'frisch' }));
  await quelle.einstellungenAendern(pruefeEinstellungenEingabe({ betriebName: 'Quelle', grenzwert: 22 }));
  const backupText = quelle.backupText();
  await quelle.schliessen();

  const ordner = await tempOrdner(t);
  const ziel = await Speicher.oeffne({ dataDir: ordner });
  for (let i = 0; i < 7; i++) await ziel.messungAnlegen(messung({ fritteuseId: 'f3' }));
  const ereignisse = [];
  ziel.beiAenderung((e) => ereignisse.push(e));

  const r = await ziel.wiederherstellen(pruefeBackup(JSON.parse(backupText)));
  assert.equal(r.rev, 8);
  assert.deepEqual(ereignisse, [{ rev: 8, typ: 'alles', aktion: 'neu-laden', daten: null }]);
  assert.equal(ziel.daten.einstellungen.betriebName, 'Quelle');
  assert.equal(ziel.daten.einstellungen.grenzwert, 22);
  assert.equal(ziel.daten.messungen.length, 2, 'auch gelöschte Einträge bleiben im Bestand');
  assert.equal(ziel.clientDaten().messungen.length, 1);
  assert.equal(ziel.clientDaten().oelwechsel[0].bemerkung, 'frisch');

  const kopien = (await fs.readdir(path.join(ordner, 'backups'))).filter((n) => n.startsWith('vor-wiederherstellung-'));
  assert.equal(kopien.length, 1);
  const kopie = JSON.parse(await fs.readFile(path.join(ordner, 'backups', kopien[0]), 'utf8'));
  assert.equal(kopie.rev, 7);
  assert.equal(kopie.messungen.length, 7);
  assert.equal((await liesDatei(ordner)).rev, 8);
  await ziel.schliessen();
});

test('Serialisierung: gültiges JSON mit einem Eintrag pro Zeile', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  await speicher.messungAnlegen(messung());
  await speicher.messungAnlegen(messung());
  const text = serialisiere(speicher.daten);
  assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(speicher.daten)));
  assert.equal(text.split('\n').filter((z) => z.startsWith('{"id":"test-id-')).length, 2);
  assert.equal(speicher.backupText(), text);
  await speicher.schliessen();
});

test('Nach dem Schliessen werden keine Änderungen mehr angenommen', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  await speicher.schliessen();
  await erwarteFehler(speicher.messungAnlegen(messung()), 503);
});

// ---------------------------------------------------------------------------------------------
// Eingabeprüfung

test('Prüfung Messung: gültige Eingaben werden bereinigt und gerundet', () => {
  const zeit = jetztIso(-5);
  const m = pruefeMessungEingabe({
    id: 'a1b2c3d4-e5f6-4a7b-8c9d-0123456789ab', fritteuseId: 'f2', zeit, tpm: 18.449, temp: 171.951, quelle: 'bluetooth',
    erkennung: 'auto-hold', geraet: '  testo 270 BT  ', visum: ' MK ', unbekannt: 'wird ignoriert',
  });
  assert.deepEqual(m, {
    id: 'a1b2c3d4-e5f6-4a7b-8c9d-0123456789ab', fritteuseId: 'f2', zeit, tpm: 18.4, temp: 172, quelle: 'bluetooth',
    erkennung: 'auto-hold', geraet: 'testo 270 BT', visum: 'MK',
  });
  // manuell: Temperatur darf fehlen; leere Texte werden weggelassen
  const hand = pruefeMessungEingabe({ id: 'handmessung-1', fritteuseId: 'f1', zeit, tpm: 0, temp: null, quelle: 'manuell', visum: '   ' });
  assert.deepEqual(hand, { id: 'handmessung-1', fritteuseId: 'f1', zeit, tpm: 0, temp: null, quelle: 'manuell' });
  assert.equal(pruefeMessungEingabe({ id: 'handmessung-2', fritteuseId: 'f1', zeit, tpm: 40, quelle: 'manuell' }).temp, null);
  // Zeit mit Zeitzonen-Versatz wird nach UTC umgerechnet
  assert.equal(pruefeMessungEingabe({ id: 'handmessung-3', fritteuseId: 'f1', zeit: '2026-06-01T08:14:00+02:00', tpm: 12, quelle: 'manuell' }).zeit, '2026-06-01T06:14:00.000Z');
  // Gerätename und Erkennungsart stammen vom Gerät: zu lange Werte werden gekürzt statt abgelehnt
  const lang = pruefeMessungEingabe({ id: 'handmessung-4', fritteuseId: 'f1', zeit, tpm: 12, temp: 100, quelle: 'bluetooth', geraet: 'x'.repeat(100), erkennung: 'y'.repeat(50) });
  assert.equal(lang.geraet.length, 60);
  assert.equal(lang.erkennung.length, 20);
});

test('Prüfung Messung: ungültige Eingaben werden mit 400 abgelehnt', () => {
  const basis = { id: 'gueltige-id-1', fritteuseId: 'f1', zeit: jetztIso(-5), tpm: 18.5, temp: 172, quelle: 'bluetooth' };
  const faelle = [
    [{ id: undefined }, /Kennung/],
    [{ id: 'kurz' }, /Kennung/],
    [{ id: 'x'.repeat(65) }, /Kennung/],
    [{ id: 'mit leerzeichen' }, /Kennung/],
    [{ id: 12345678 }, /Kennung/],
    [{ fritteuseId: undefined }, /Fritteuse/],
    [{ fritteuseId: '../etc' }, /Fritteuse/],
    [{ fritteuseId: 7 }, /Fritteuse/],
    [{ zeit: undefined }, /Zeitpunkt/],
    [{ zeit: 'gestern' }, /Zeitpunkt/],
    [{ zeit: '2026-12-01T08:14:00' }, /Zeitzone/],             // ohne Zeitzone mehrdeutig
    [{ zeit: '2026-02-30T08:14:00Z' }, /Zeitpunkt/],           // den 30. Februar gibt es nicht
    [{ zeit: '2026-12-01T25:00:00Z' }, /Zeitpunkt/],
    [{ zeit: 1796109240000 }, /Zeitpunkt/],
    [{ zeit: '2019-12-31T23:59:59Z' }, /vor dem 01\.01\.2020/],
    [{ tpm: undefined }, /TPM/],
    [{ tpm: '18.5' }, /TPM/],
    [{ tpm: -0.1 }, /TPM/],
    [{ tpm: 40.1 }, /TPM/],
    [{ tpm: Number.NaN }, /TPM/],
    [{ tpm: Number.POSITIVE_INFINITY }, /TPM/],
    [{ temp: null }, /Temperatur/],                             // nur bei manueller Erfassung erlaubt
    [{ temp: undefined }, /Temperatur/],
    [{ temp: 39.9 }, /Temperatur/],
    [{ temp: 200.1 }, /Temperatur/],
    [{ temp: '172' }, /Temperatur/],
    [{ quelle: 'usb' }, /Quelle/],
    [{ quelle: undefined }, /Quelle/],
    [{ visum: 'x'.repeat(13) }, /Visum/],
    [{ visum: 42 }, /Visum/],
    [{ geraet: {} }, /Gerätename/],
  ];
  for (const [aenderung, muster] of faelle) {
    erwarte400(() => pruefeMessungEingabe({ ...basis, ...aenderung }), muster);
  }
  // 9 Minuten in der Zukunft (Uhr des Handys geht vor) ist noch erlaubt
  assert.doesNotThrow(() => pruefeMessungEingabe({ ...basis, zeit: jetztIso(9) }));
});

test('Prüfung Ölwechsel, Einstellungen und Fritteusen', () => {
  const zeit = jetztIso(-5);
  assert.deepEqual(
    pruefeOelwechselEingabe({ id: 'wechsel-0001', fritteuseId: 'f1', zeit, visum: 'AB', bemerkung: ' Öl  ersetzt ' }),
    { id: 'wechsel-0001', fritteuseId: 'f1', zeit, visum: 'AB', bemerkung: 'Öl ersetzt' },
  );
  erwarte400(() => pruefeOelwechselEingabe({ id: 'wechsel-0001', fritteuseId: 'f1', zeit, bemerkung: 'x'.repeat(201) }), /Bemerkung/);
  // Uhr des Handys geht vor: der Zeitpunkt wird auf die Server-Zeit gesetzt, nichts geht verloren
  const jetztMs = Date.parse('2026-12-01T10:00:00.000Z');
  assert.equal(pruefeOelwechselEingabe({ id: 'wechsel-0001', fritteuseId: 'f1', zeit: '2026-12-01T10:30:00.000Z' }, jetztMs).zeit, '2026-12-01T10:00:00.000Z');
  assert.equal(pruefeMessungEingabe({ ...{ id: 'messung-0001', fritteuseId: 'f1', tpm: 18.5, temp: 172, quelle: 'manuell' }, zeit: '2026-12-02T10:00:00.000Z' }, jetztMs).zeit, '2026-12-01T10:00:00.000Z');
  assert.equal(pruefeOelwechselEingabe({ id: 'wechsel-0001', fritteuseId: 'f1', zeit, test: true }).test, true);
  erwarte400(() => pruefeZeit('2026-12-01T10:30:00.000Z', jetztMs), /Zukunft/);

  assert.deepEqual(pruefeEinstellungenEingabe({ grenzwert: 22.54, zeitzone: 'Asia/Tokyo', unbekannt: 1 }), { grenzwert: 22.5 });
  assert.deepEqual(pruefeEinstellungenEingabe({ kanalzuordnung: null }), { kanalzuordnung: null });
  assert.deepEqual(
    pruefeEinstellungenEingabe({ kanalzuordnung: { tpm: 'TPM#65', temp: ' Temp #3', bestaetigt: true, art: 'name', mehr: 1 } }),
    { kanalzuordnung: { tpm: 'TPM#65', temp: ' Temp #3', bestaetigt: true, art: 'name' } },
  );
  assert.deepEqual(pruefeEinstellungenEingabe({ betriebName: '', betriebAdresse: ' Weg 1 \r\n\r\n 8000 Zürich ' }), { betriebName: '', betriebAdresse: 'Weg 1\n8000 Zürich' });
  for (const [eingabe, muster] of [
    [{}, /Keine Änderung/],
    [{ zeitzone: 'Asia/Tokyo' }, /Keine Änderung/],
    [{ grenzwert: 0.9 }, /Grenzwert/],
    [{ grenzwert: 40.1 }, /Grenzwert/],
    [{ grenzwert: '24' }, /Grenzwert/],
    [{ betriebName: 5 }, /Name/],
    [{ betriebName: 'x'.repeat(101) }, /Name/],
    [{ betriebAdresse: 'a\nb\nc\nd\ne' }, /Zeilen/],
    [{ kanalzuordnung: 'TPM' }, /Kanalzuordnung/],
    [{ kanalzuordnung: { tpm: 'a' } }, /Kanalzuordnung/],
    [{ kanalzuordnung: { tpm: 'a', temp: 'a' } }, /unterschiedliche/],
    [{ kanalzuordnung: { tpm: 'a', temp: 'b', bestaetigt: 'ja' } }, /Kanalzuordnung/],
  ]) {
    erwarte400(() => pruefeEinstellungenEingabe(eingabe), muster);
  }

  assert.deepEqual(
    pruefeFritteusenEingabe({ fritteusen: [{ id: 'f1', name: ' A ', aktiv: false }, { name: 'B' }, { id: 'ungültig!', name: 'C' }, { id: null, name: 'D' }] }),
    [{ id: 'f1', name: 'A', aktiv: false }, { id: undefined, name: 'B', aktiv: undefined }, { id: undefined, name: 'C', aktiv: undefined }, { id: undefined, name: 'D', aktiv: undefined }],
  );
  for (const [eingabe, muster] of [
    [{}, /Liste/],
    [{ fritteusen: 'f1' }, /Liste/],
    [{ fritteusen: [] }, /Mindestens/],
    [{ fritteusen: Array.from({ length: 21 }, (_, i) => ({ name: `F${i}` })) }, /Höchstens 20/],
    [{ fritteusen: [{ name: '' }] }, /Name/],
    [{ fritteusen: [{ name: '   ' }] }, /Name/],
    [{ fritteusen: [{ name: 'x'.repeat(41) }] }, /Name/],
    [{ fritteusen: [{ name: 7 }] }, /Name/],
    [{ fritteusen: ['Fritteuse'] }, /ungültig/],
    [{ fritteusen: [{ id: 5, name: 'A' }] }, /Kennung/],
    [{ fritteusen: [{ name: 'A', aktiv: 'ja' }] }, /aktiv/],
  ]) {
    erwarte400(() => pruefeFritteusenEingabe(eingabe), muster);
  }
});

test('Texte: Steuerzeichen und unsichtbare Zeichen werden entfernt, Leerraum vereinheitlicht', () => {
  const z = (...codes) => String.fromCodePoint(...codes);
  assert.equal(bereinigeText(`  A${z(0)}B${z(9)}C${z(0x1b)}[31m${z(0x7f)}  D${z(0xa0)}E${z(0x200b)}F${z(0x202e)}G${z(0x2028)}H  `), 'AB C[31m D EFG H');
  assert.equal(bereinigeText(`Zeile 1${z(13, 10)}Zeile 2`), 'Zeile 1 Zeile 2');
  assert.equal(bereinigeText(`Zeile 1${z(13, 10)}${z(10)}  Zeile 2 ${z(0x2028)}Zeile 3`, { zeilen: true }), 'Zeile 1\nZeile 2\nZeile 3');
  assert.equal(bereinigeText(`Öl${z(0xd800)}!`), `Öl${z(0xfffd)}!`); // einzelnes Surrogat wird ersetzt
  // Umlaute in zerlegter Form werden zusammengesetzt (NFC)
  assert.equal(bereinigeText(`Zu${z(0x308)}rich`), 'Zürich');
});

test('Zeitpunkte: nur vollständige ISO-Angaben mit Zeitzone', () => {
  assert.equal(leseIsoZeit('2026-12-01T07:14:00.000Z'), Date.UTC(2026, 11, 1, 7, 14));
  assert.equal(leseIsoZeit('2026-12-01T07:14Z'), Date.UTC(2026, 11, 1, 7, 14));
  assert.equal(leseIsoZeit('2026-12-01T08:14:30.5+01:00'), Date.UTC(2026, 11, 1, 7, 14, 30, 500));
  assert.equal(leseIsoZeit('2026-12-01T02:14:00-05:00'), Date.UTC(2026, 11, 1, 7, 14));
  for (const ungueltig of ['2026-12-01', '2026-12-01 07:14:00Z', '2026-13-01T07:14:00Z', '2026-12-01T07:60:00Z', '2026-12-01T07:14:00+25:00', 'x', '', null, 5, '2026-12-01T07:14:00Z '.repeat(3)]) {
    assert.equal(leseIsoZeit(ungueltig), null, String(ungueltig));
  }
  assert.equal(pruefeZeit('2030-01-01T00:00:00Z', null), '2030-01-01T00:00:00.000Z'); // ohne Zukunftsprüfung (Backup)
});

test('Backup-Prüfung: nimmt eigene Backups an und lehnt Unbrauchbares mit klarer Meldung ab', async (t) => {
  const speicher = await Speicher.oeffne({ dataDir: await tempOrdner(t) });
  await speicher.messungAnlegen(messung({ tpm: 25 }));
  await speicher.oelwechselAnlegen(oelwechsel());
  const gut = JSON.parse(speicher.backupText());
  await speicher.schliessen();

  const geprueft = pruefeBackup(gut);
  assert.deepEqual(geprueft.messungen, gut.messungen);
  assert.deepEqual(geprueft.oelwechsel, gut.oelwechsel);
  assert.deepEqual(geprueft.fritteusen, gut.fritteusen);
  assert.deepEqual(geprueft.einstellungen, gut.einstellungen);

  const kopie = () => JSON.parse(JSON.stringify(gut));
  const faelle = [
    [() => [], /kein gültiges Backup/],
    [() => ({ ...kopie(), version: 3 }), /Version/],
    [() => { const d = kopie(); delete d.messungen; return d; }, /«messungen» fehlt/],
    [() => { const d = kopie(); d.einstellungen = null; return d; }, /Einstellungen/],
    [() => { const d = kopie(); d.einstellungen.grenzwert = 80; return d; }, /Einstellungen.*Grenzwert/],
    [() => { const d = kopie(); d.fritteusen = []; return d; }, /keine Fritteuse/],
    [() => { const d = kopie(); d.fritteusen.forEach((f) => { f.aktiv = false; }); return d; }, /keine aktive Fritteuse/],
    [() => { const d = kopie(); d.fritteusen[1].id = d.fritteusen[0].id; return d; }, /Fritteuse 2/],
    [() => { const d = kopie(); d.messungen[0].tpm = 77; return d; }, /Messung 1.*TPM/],
    [() => { const d = kopie(); d.messungen[0].fritteuseId = 'f99'; return d; }, /Messung 1.*Unbekannte Fritteuse/],
    [() => { const d = kopie(); delete d.messungen[0].grenzwert; return d; }, /Messung 1.*Grenzwert/],
    [() => { const d = kopie(); d.messungen.push({ ...d.messungen[0] }); return d; }, /Messung 2.*doppelt/],
    [() => { const d = kopie(); d.oelwechsel[0].zeit = 'irgendwann'; return d; }, /Ölwechsel 1.*Zeitpunkt/],
    [() => { const d = kopie(); d.oelwechsel[0] = 'x'; return d; }, /Ölwechsel 1/],
  ];
  for (const [bauen, muster] of faelle) erwarte400(() => pruefeBackup(bauen()), muster);

  // Überschreitung wird aus TPM und Grenzwert neu berechnet (kein Vertrauen in die Datei)
  const manipuliert = kopie();
  manipuliert.messungen[0].ueberschritten = false;
  assert.equal(pruefeBackup(manipuliert).messungen[0].ueberschritten, true);
  // ein gelöschter Eintrag darf auf eine entfernte Fritteuse zeigen
  const mitGeloeschtem = kopie();
  mitGeloeschtem.messungen[0].fritteuseId = 'f99';
  mitGeloeschtem.messungen[0].geloescht = true;
  assert.equal(pruefeBackup(mitGeloeschtem).messungen[0].geloescht, true);
});

test('Defekte Datei mit vorhandenem Tages-Backup: das jüngste gültige Backup wird geladen und gemeldet', async (t) => {
  const ordner = await tempOrdner(t);
  const still = { info() {}, warn() {}, fehler() {}, laut() {} };
  const erster = await Speicher.oeffne({ dataDir: ordner, log: still });
  await erster.messungAnlegen(messung({ tpm: 26.5 }));
  await erster.schliessen();
  const gut = await fs.readFile(path.join(ordner, 'daten.json'), 'utf8');
  await fs.writeFile(path.join(ordner, 'backups', 'daten-2026-11-29.json'), gut);
  await fs.writeFile(path.join(ordner, 'backups', 'daten-2026-11-30.json'), '{kaputt'); // jüngstes ist unlesbar
  for (const name of await fs.readdir(path.join(ordner, 'backups'))) {
    if (!/2026-11-(29|30)/.test(name)) await fs.rm(path.join(ordner, 'backups', name));
  }
  await fs.writeFile(path.join(ordner, 'daten.json'), gut.slice(0, Math.floor(gut.length * 0.7)));

  const speicher = await Speicher.oeffne({ dataDir: ordner, log: still });
  assert.deepEqual(speicher.startHinweis, { art: 'aus-backup', backupTag: '2026-11-29' });
  assert.equal(speicher.daten.messungen.length, 1);
  assert.equal(speicher.daten.messungen[0].tpm, 26.5);
  assert.ok(speicher.defekteDatei);
  await speicher.schliessen();

  // ohne brauchbares Backup: leerer Start, und es entsteht kein leeres Tages-Backup
  const leer = await tempOrdner(t);
  await fs.writeFile(path.join(leer, 'daten.json'), '{kaputt');
  const ohne = await Speicher.oeffne({ dataDir: leer, log: still });
  assert.deepEqual(ohne.startHinweis, { art: 'leer' });
  const backups = await fs.readdir(path.join(leer, 'backups')).catch(() => []);
  assert.deepEqual(backups.filter((n) => /^daten-\d/.test(n)), []);
  await ohne.schliessen();
});
