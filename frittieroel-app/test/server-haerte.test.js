// Härtetests für den Server: Angriffe und Grenzfälle, die über die normalen API-Tests hinausgehen.
// - exotische Eingaben (Zahlen, Typen, Kennungen), die nie zu einem 5xx oder zu gespeicherten Daten führen dürfen
// - Zugangsschutz: keine Umgehung über Pfad-Varianten, Methoden oder Cookie-Tricks
// - ungelesene Bodies auf wiederverwendeten Verbindungen (kein eingeschleuster zweiter Request)
// - Echtzeit-Verbindungen: Obergrenze, Freigabe, langsame Empfänger
// - Herunterfahren: schnell, ohne hängende Verbindungen oder Zeitgeber; Direktstart als Prozess mit SIGTERM
// - gleichzeitige Änderungen über HTTP, Backup-Rundreise, Tages-Backup beim Tageswechsel, Datei mit BOM
// Jeder Test arbeitet in einem eigenen temporären Datenverzeichnis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

import { starteServer } from '../server/server.js';
import { Speicher } from '../server/speicher.js';
import { Zugang, leseCookie, FENSTER_MS, MAX_FEHLVERSUCHE, SITZUNG_MAX_ALTER_S } from '../server/zugang.js';
import { EreignisVerteiler } from '../server/ereignisse.js';
import { pruefeMessungEingabe, pruefeBackup } from '../server/validierung.js';
import { baueExportDaten } from '../server/export-daten.js';
import { erzeugePdf } from '../server/export-pdf.js';
import { erzeugeXlsx } from '../server/export-xlsx.js';
import { tagKey } from '../public/js/shared/zeit.js';

const SERVER_DATEI = fileURLToPath(new URL('../server/server.js', import.meta.url));

// ---------------------------------------------------------------------------------------------
// Hilfen

async function tempOrdner(t, praefix = 'fk-haerte-') {
  const ordner = await fs.mkdtemp(path.join(os.tmpdir(), praefix));
  t.after(() => fs.rm(ordner, { recursive: true, force: true }));
  return ordner;
}

async function start(t, optionen = {}) {
  const dataDir = optionen.dataDir ?? await tempOrdner(t);
  const server = await starteServer({ port: 0, host: '127.0.0.1', still: true, zugangscode: '', env: {}, ...optionen, dataDir });
  t.after(() => server.schliessen());
  return { ...server, dataDir };
}

const warte = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const uuid = () => crypto.randomUUID();
const jetztIso = (versatzMin = 0) => new Date(Date.now() + versatzMin * 60000).toISOString();

function messung(felder = {}) {
  return { id: uuid(), fritteuseId: 'f1', zeit: jetztIso(-1), tpm: 18.5, temp: 172, quelle: 'bluetooth', ...felder };
}

/** HTTP-Anfrage; der Pfad wird unverändert gesendet. agent: false = neue Verbindung pro Anfrage. */
function anfrage(basis, pfad, { methode = 'GET', kopf = {}, json, roh, agent = false } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(basis);
    const daten = json !== undefined ? Buffer.from(JSON.stringify(json)) : roh !== undefined ? Buffer.from(roh) : null;
    const kopfzeilen = { ...kopf };
    if (daten && kopfzeilen['Content-Type'] === undefined) kopfzeilen['Content-Type'] = 'application/json';
    if (daten) kopfzeilen['Content-Length'] = daten.length;
    const req = http.request({ host: url.hostname, port: url.port, path: pfad, method: methode, headers: kopfzeilen, agent }, (res) => {
      const teile = [];
      res.on('data', (teil) => teile.push(teil));
      res.on('end', () => {
        const puffer = Buffer.concat(teile);
        resolve({
          status: res.statusCode,
          kopf: res.headers,
          puffer,
          text: puffer.toString('utf8'),
          get json() { return JSON.parse(puffer.toString('utf8')); },
        });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(daten ?? undefined);
  });
}

/** Schreibt rohen Text auf eine Verbindung und liefert alles, was bis zum Schliessen zurückkommt. */
function rohVerbindung(port, text, hoechstensMs = 3000) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    let antwort = '';
    const timer = setTimeout(() => socket.destroy(), hoechstensMs);
    socket.on('data', (teil) => { antwort += teil.toString('latin1'); });
    socket.on('error', () => {});
    socket.on('close', () => { clearTimeout(timer); resolve(antwort); });
    socket.write(text);
  });
}

const anzahlAntworten = (text) => (text.match(/HTTP\/1\.1 \d{3} /g) ?? []).length;
const statusListe = (text) => [...text.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((treffer) => Number(treffer[1]));

/** Öffnet /api/events und sammelt die rev-Nummern aller Ereignisse. */
function oeffneStrom(basis, kopf = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(basis);
    const req = http.request({ host: url.hostname, port: url.port, path: '/api/events', headers: kopf, agent: false }, (res) => {
      const ereignisse = [];
      let rest = '';
      let beendet = false;
      res.setEncoding('utf8');
      res.on('data', (text) => {
        rest += text;
        let i;
        while ((i = rest.indexOf('\n\n')) >= 0) {
          const block = rest.slice(0, i);
          rest = rest.slice(i + 2);
          const name = block.split('\n').find((z) => z.startsWith('event: '))?.slice(7) ?? null;
          const daten = block.split('\n').find((z) => z.startsWith('data: '))?.slice(6);
          if (name) ereignisse.push({ name, daten: daten === undefined ? null : JSON.parse(daten) });
        }
      });
      res.on('close', () => { beendet = true; });
      // sofort anmelden: bei einer kurzen Fehlantwort kommt «end», bevor der Aufrufer danach fragen kann
      const ende = new Promise((ok) => { res.on('end', () => ok()); });
      resolve({
        status: res.statusCode,
        kopf: res.headers,
        ereignisse,
        istBeendet: () => beendet,
        schliessen: () => req.destroy(),
        /** Liest den (kurzen) Body einer Fehlantwort. */
        text: () => ende.then(() => rest),
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/** Wie Promise.race mit einer Frist – der Zeitgeber wird aber wieder entfernt und hält den Prozess nicht offen. */
function mitFrist(versprechen, ms, ersatz) {
  let timer;
  const frist = new Promise((resolve) => { timer = setTimeout(() => resolve(ersatz), ms); });
  return Promise.race([versprechen, frist]).finally(() => clearTimeout(timer));
}

async function warteBis(bedingung, ms = 4000, hinweis = 'Bedingung') {
  const ende = Date.now() + ms;
  for (;;) {
    if (await bedingung()) return;
    if (Date.now() > ende) throw new Error(`Zeitüberschreitung: ${hinweis}`);
    await warte(15);
  }
}

function erwarteFehler(antwort, status, muster = null) {
  assert.equal(antwort.status, status, antwort.text);
  assert.match(antwort.kopf['content-type'], /^application\/json/);
  const koerper = antwort.json;
  assert.deepEqual(Object.keys(koerper), ['fehler']);
  assert.ok(typeof koerper.fehler === 'string' && koerper.fehler.length > 0);
  if (muster) assert.match(koerper.fehler, muster);
}

// ---------------------------------------------------------------------------------------------
// Eingaben

test('Exotische Eingaben: immer 4xx mit deutschem Text, nie 5xx, nichts wird gespeichert', async (t) => {
  const s = await start(t);
  const basis = JSON.stringify(messung());
  const mitRoh = (ersetze, durch) => basis.replace(ersetze, durch);
  const faelle = [
    // Zahlen ausserhalb dessen, was JSON sauber darstellt
    ['POST', '/api/messungen', mitRoh('"tpm":18.5', '"tpm":1e400')],
    ['POST', '/api/messungen', mitRoh('"tpm":18.5', '"tpm":-1e400')],
    ['POST', '/api/messungen', mitRoh('"temp":172', '"temp":1e309')],
    ['POST', '/api/messungen', mitRoh('"tpm":18.5', '"tpm":40.05')],
    ['POST', '/api/messungen', mitRoh('"tpm":18.5', '"tpm":-0.06')],
    ['POST', '/api/messungen', mitRoh('"temp":172', '"temp":39.94')],
    ['POST', '/api/messungen', mitRoh('"temp":172', '"temp":200.05')],
    // falsche Typen in jedem Feld
    ...[true, false, [18], { wert: 18 }, '18.5', ''].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ tpm: wert }))]),
    ...[true, [170], { wert: 170 }, '170'].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ temp: wert }))]),
    ...[12345678, {}, [], true, null, 'a b c d e f', 'zu-kurz', 'x'.repeat(65), '../../etc/passwd', 'abcdefgh\n'].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ id: wert }))]),
    ...[['f1'], { id: 'f1' }, 1, true, '__proto__', 'constructor', 'f1 ', 'F1', ''].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ fritteuseId: wert }))]),
    ...[['bluetooth'], 'toString', 'constructor', '__proto__', 'Bluetooth', 1, null].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ quelle: wert }))]),
    ...[1700000000000, null, {}, [], '', 'gestern', '2026-02-30T08:00:00Z', '2026-13-01T08:00:00Z', '2026-11-30T24:00:00Z', '2026-11-30T08:60:00Z',
      '2026-11-30 08:00:00Z', '2026-11-30T08:00:00', '2026-11-30T08:00:00+25:00', '+275760-09-13T00:00:00Z', '0000-01-01T00:00:00Z',
      '1969-12-31T23:59:59Z', 'x'.repeat(100000)].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ zeit: wert }))]),
    ...[5, {}, ['AB'], true].map((wert) => ['POST', '/api/messungen', JSON.stringify(messung({ visum: wert }))]),
    ['POST', '/api/messungen', JSON.stringify(messung({ geraet: 'g'.repeat(30000) }))],
    // Ölwechsel
    ['POST', '/api/oelwechsel', JSON.stringify({ id: uuid(), fritteuseId: 'f1', zeit: 'gestern' })],
    ['POST', '/api/oelwechsel', JSON.stringify({ id: uuid(), fritteuseId: 'f1', zeit: jetztIso(-1), bemerkung: 'b'.repeat(201) })],
    ['POST', '/api/oelwechsel', JSON.stringify({ id: uuid(), fritteuseId: 'f1', zeit: jetztIso(-1), bemerkung: { text: 'x' } })],
    ['POST', '/api/oelwechsel', JSON.stringify({ id: uuid(), fritteuseId: 'f77', zeit: jetztIso(-1) })],
    // Einstellungen
    ...[{}, { grenzwert: 0.94 }, { grenzwert: 40.05 }, { grenzwert: '24' }, { grenzwert: null }, { grenzwert: [24] }, { betriebName: null },
      { betriebName: 7 }, { betriebName: 'n'.repeat(101) }, { betriebAdresse: ['a'] }, { betriebAdresse: 'a\nb\nc\nd\ne' },
      { zeitzone: 'Asia/Tokyo' }, { kanalzuordnung: 'tpm' }, { kanalzuordnung: [] }, { kanalzuordnung: { tpm: 'a', temp: 'a' } },
      { kanalzuordnung: { tpm: '', temp: 'b' } }, { kanalzuordnung: { tpm: 'a', temp: 5 } }, { kanalzuordnung: { tpm: 'a', temp: 'b', bestaetigt: 'ja' } },
      { kanalzuordnung: { tpm: 'k'.repeat(201), temp: 'b' } }].map((body) => ['PUT', '/api/einstellungen', JSON.stringify(body)]),
    // Fritteusen
    ...[{}, { fritteusen: null }, { fritteusen: 'f1' }, { fritteusen: [] }, { fritteusen: [null] }, { fritteusen: ['Fritteuse'] },
      { fritteusen: [{ name: '' }] }, { fritteusen: [{ name: '   ' }] }, { fritteusen: [{ name: 7 }] }, { fritteusen: [{ name: 'x'.repeat(41) }] },
      { fritteusen: [{ id: 5, name: 'A' }] }, { fritteusen: [{ id: 'f1', name: 'A', aktiv: 'nein' }] }, { fritteusen: [{ id: 'f1', name: 'A', aktiv: false }] },
      { fritteusen: [{ id: 'f1', name: 'A' }, { id: 'f1', name: 'B' }] },
      { fritteusen: Array.from({ length: 21 }, (_, i) => ({ name: `F${i}` })) }].map((body) => ['PUT', '/api/fritteusen', JSON.stringify(body)]),
    // Änderung und Wiederherstellung
    ['PATCH', '/api/messungen/abcdefgh', '{}'],
    ['PATCH', '/api/messungen/abcdefgh', JSON.stringify({ fritteuseId: ['f1'] })],
    ['POST', '/api/restore', '{}'],
    ['POST', '/api/restore', JSON.stringify({ version: 1, fritteusen: [], messungen: [], oelwechsel: [] })],
    ['POST', '/api/restore', JSON.stringify({ version: 1, einstellungen: {}, fritteusen: [{ id: 'f1', name: 'A' }], messungen: [{}], oelwechsel: [] })],
    ['POST', '/api/restore', JSON.stringify({ version: 1, einstellungen: {}, fritteusen: [{ id: 'f1', name: 'A' }], messungen: 'viele', oelwechsel: [] })],
  ];
  for (const [methode, pfad, roh] of faelle) {
    const antwort = await anfrage(s.url, pfad, { methode, roh });
    const hinweis = `${methode} ${pfad} ${roh.slice(0, 160)} → ${antwort.status} ${antwort.text.slice(0, 120)}`;
    assert.ok(antwort.status === 400 || antwort.status === 404, hinweis);
    erwarteFehler(antwort, antwort.status);
  }
  // Exportparameter
  for (const suche of ['', '?von=2026-01-01', '?von=2026-02-30&bis=2026-03-01', '?von=2026-03-02&bis=2026-03-01', '?von=2010-01-01&bis=2026-03-01',
    '?von=0000-01-01&bis=0000-01-02', '?von=2026-1-1&bis=2026-1-2', '?von=01.12.2026&bis=02.12.2026', '?von[]=2026-01-01&bis[]=2026-01-02',
    '?von=2026-01-01%00&bis=2026-01-02', '?von=%ff&bis=%fe']) {
    for (const endung of ['xlsx', 'pdf']) erwarteFehler(await anfrage(s.url, `/api/export.${endung}${suche}`), 400);
  }

  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 0, 'keine der Anfragen hat etwas verändert');
  assert.deepEqual([state.messungen, state.oelwechsel], [[], []]);
  assert.equal(state.fritteusen.length, 3);
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
});

test('Grenzwerte der Eingaben: gerade noch gültige Werte werden angenommen und sauber gespeichert', async (t) => {
  const s = await start(t);
  const gut = async (felder) => {
    const antwort = await anfrage(s.url, '/api/messungen', { methode: 'POST', json: messung(felder) });
    assert.equal(antwort.status, 201, antwort.text);
    return antwort.json.messung;
  };
  assert.equal((await gut({ tpm: 40.04 })).tpm, 40);
  assert.equal((await gut({ tpm: 0 })).tpm, 0);
  assert.equal((await gut({ temp: 39.95 })).temp, 40);
  assert.equal((await gut({ temp: 200.04 })).temp, 200);
  assert.equal((await gut({ zeit: '2020-01-01T00:00:00Z' })).zeit, '2020-01-01T00:00:00.000Z');
  assert.equal((await gut({ zeit: '2026-11-30T08:00:00.123456+01:00' })).zeit, '2026-11-30T07:00:00.123Z', 'Zeitzonen-Versatz wird nach UTC umgerechnet');
  assert.equal((await gut({ zeit: jetztIso(9) })).ueberschritten, false, 'bis 10 Minuten in der Zukunft erlaubt (Uhr des Handys geht vor)');
  // «-0» darf nie als Wert in der Datei landen
  const minusNull = await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: JSON.stringify(messung()).replace('"tpm":18.5', '"tpm":-0') });
  assert.equal(minusNull.status, 201);
  assert.ok(Object.is(minusNull.json.messung.tpm, 0));
  assert.ok(!(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8')).includes('-0,'));

  // Kennungen, die in JavaScript eine Sonderrolle haben, sind gewöhnliche Kennungen
  for (const id of ['__proto__', 'constructor', 'hasOwnProperty', 'toString-1']) {
    assert.equal((await gut({ id })).id, id);
    const nochmal = await anfrage(s.url, '/api/messungen', { methode: 'POST', json: messung({ id, tpm: 5 }) });
    assert.equal(nochmal.status, 200, 'gleiche Kennung → vorhandener Eintrag');
    assert.equal(nochmal.json.messung.tpm, 18.5);
    assert.equal((await anfrage(s.url, `/api/messungen/${id}`, { methode: 'PATCH', json: { fritteuseId: 'f2' } })).json.messung.fritteuseId, 'f2');
    assert.equal((await anfrage(s.url, `/api/messungen/${id}`, { methode: 'DELETE' })).status, 200);
    erwarteFehler(await anfrage(s.url, `/api/messungen/${id}`, { methode: 'DELETE' }), 404);
  }
  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(Object.getPrototypeOf(state), Object.prototype);
  assert.equal(state.messungen.length, 8);
});

// ---------------------------------------------------------------------------------------------
// Zugangsschutz

test('Zugangscode: keine Umgehung über Pfad-Varianten, Methoden oder Cookie-Tricks', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026' });
  const unbekannt = 'a'.repeat(64);
  const cookies = [
    null, 'fk_sitzung=', 'fk_sitzung=x', `fk_sitzung=${unbekannt}`, `fk_sitzung=${unbekannt.toUpperCase()}`, `FK_SITZUNG=${unbekannt}`,
    `a=b; fk_sitzung=; fk_sitzung=${unbekannt}`, 'fk_sitzung=true', 'fk_sitzung=__proto__', `fk_sitzung="${unbekannt}"`, `fk_sitzung=${'0'.repeat(64)}`,
  ];
  const pfade = [
    '/api/state', '/api/state?x=1', '/api/state/', '/api//state', '/api/./state', '/api/../api/state', '/api/state%00', '/api/%73tate', '/api/state;x',
    '/api/events', '/api/backup', '/api/export.pdf?von=2026-01-01&bis=2026-01-02', '/api/export.xlsx?von=2026-01-01&bis=2026-01-02',
    '/api/gibt-es-nicht', '/api', '/api/',
  ];
  for (const pfad of pfade) {
    for (const cookie of cookies) {
      const antwort = await rohVerbindung(s.port, `GET ${pfad} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${cookie ? `Cookie: ${cookie}\r\n` : ''}\r\n`);
      assert.deepEqual(statusListe(antwort), [401], `${pfad} mit Cookie ${cookie}`);
      assert.match(antwort, /\{"fehler":"Nicht angemeldet"\}$/);
      assert.ok(!antwort.includes('"fritteusen"') && !antwort.includes('text/event-stream'), pfad);
    }
  }
  // gross geschriebene oder kodierte Pfade sind keine API-Adressen (und liefern nie Daten)
  for (const pfad of ['/API/state', '/Api/backup', '/%61pi/state', '/api%2fstate', '/api%2Fbackup', '/.api/state']) {
    const antwort = await rohVerbindung(s.port, `GET ${pfad} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.deepEqual(statusListe(antwort), [404], pfad);
    assert.ok(!antwort.includes('"fritteusen"'), pfad);
  }
  // jede Methode auf jeder geschützten Route
  const routen = ['/api/state', '/api/events', '/api/messungen', '/api/messungen/abcdefgh', '/api/oelwechsel', '/api/oelwechsel/abcdefgh',
    '/api/einstellungen', '/api/fritteusen', '/api/export.xlsx?von=2026-01-01&bis=2026-01-02', '/api/export.pdf?von=2026-01-01&bis=2026-01-02',
    '/api/backup', '/api/restore'];
  for (const pfad of routen) {
    for (const methode of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const antwort = await anfrage(s.url, pfad, { methode, json: methode === 'GET' || methode === 'HEAD' ? undefined : {} });
      assert.ok(antwort.status === 401 || antwort.status === 405, `${methode} ${pfad} → ${antwort.status}`);
      assert.ok(!antwort.text.includes('"fritteusen"'));
    }
  }
  const datei = JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));
  assert.equal(datei.rev, 0, 'ohne Anmeldung wurde nichts verändert');

  // Gegenprobe: mit gültiger Sitzung geht alles
  const login = await anfrage(s.url, '/api/login', { methode: 'POST', json: { code: 'Fritten-2026' } });
  assert.equal(login.status, 200);
  const cookie = login.kopf['set-cookie'][0].split(';')[0];
  assert.match(cookie, /^fk_sitzung=[0-9a-f]{64}$/);
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 200);
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: `x=1; ${cookie}; y=2` } })).status, 200);
  // Auf der Platte liegt nur der Hash, nie das Token selbst
  const sitzungen = await fs.readFile(path.join(s.dataDir, 'sitzungen.json'), 'utf8');
  const token = cookie.split('=')[1];
  assert.ok(!sitzungen.includes(token));
  assert.ok(sitzungen.includes(crypto.createHash('sha256').update(token).digest('hex')));
  assert.ok(!sitzungen.includes('Fritten-2026'), 'der Zugangscode steht nicht im Klartext in der Datei');
});

test('Anmelde-Bremse (Zugang): Sperre endet mit dem Zeitfenster, Gesamtgrenze schützt vor gefälschten Adressen', async (t) => {
  const zugang = new Zugang({ dataDir: await tempOrdner(t), zugangscode: 'Fritten-2026' });
  const t0 = 1_800_000_000_000;
  for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) zugang.fehlversuch('203.0.113.7', t0 + i * 1000);
  assert.equal(zugang.sperreSekunden('203.0.113.7', t0 + 9000), 0, 'nach 9 Fehlversuchen noch nicht gesperrt');
  zugang.fehlversuch('203.0.113.7', t0 + 9000);
  assert.equal(zugang.sperreSekunden('203.0.113.7', t0 + 9000), 891, 'gesperrt, bis der älteste Versuch 15 Minuten alt ist');
  assert.equal(zugang.sperreSekunden('203.0.113.8', t0 + 9000), 0, 'andere Adresse nicht betroffen');
  assert.equal(zugang.sperreSekunden('203.0.113.7', t0 + FENSTER_MS - 1), 1);
  assert.equal(zugang.sperreSekunden('203.0.113.7', t0 + FENSTER_MS), 0, 'Fenster abgelaufen');
  // ein weiterer Fehlversuch sperrt sofort wieder (9 liegen noch im Fenster)
  zugang.fehlversuch('203.0.113.7', t0 + FENSTER_MS);
  assert.ok(zugang.sperreSekunden('203.0.113.7', t0 + FENSTER_MS + 1) > 0);
  // nach langer Pause ist alles vergessen
  assert.equal(zugang.sperreSekunden('203.0.113.7', t0 + 3 * FENSTER_MS), 0);

  // 100 Fehlversuche von verschiedenen Adressen sperren Unbeteiligte NICHT (sonst könnte jemand
  // von aussen jede neue Anmeldung blockieren); erst massenhaftes Raten (2000) bremst alle.
  const t1 = t0 + 10 * FENSTER_MS;
  for (let i = 0; i < 100; i++) zugang.fehlversuch(`198.51.100.${i}`, t1 + i);
  assert.equal(zugang.sperreSekunden('192.0.2.1', t1 + 150), 0);
  for (let i = 100; i < 2000; i++) zugang.fehlversuch(`198.51.${100 + (i >> 8)}.${i & 255}`, t1 + 100);
  assert.ok(zugang.sperreSekunden('192.0.2.1', t1 + 200) > 0, 'Gesamtgrenze greift auch für unbeteiligte Adressen');
  assert.equal(zugang.sperreSekunden('192.0.2.1', t1 + FENSTER_MS + 100), 0);

  // Vergleich des Codes
  assert.equal(zugang.pruefeCode('Fritten-2026'), true);
  assert.equal(zugang.pruefeCode('  Fritten-2026 '), true);
  for (const falsch of ['fritten-2026', 'Fritten-202', 'Fritten-20266', '', ' ', null, undefined, 0, {}, ['Fritten-2026']]) {
    assert.equal(zugang.pruefeCode(falsch), false, String(falsch));
  }
  assert.equal(new Zugang({ dataDir: os.tmpdir(), zugangscode: '' }).pruefeCode(''), false, 'ohne Code gibt es nichts zu erraten');

  // Cookies
  assert.equal(zugang.cookie('abc', false), `fk_sitzung=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SITZUNG_MAX_ALTER_S}`);
  assert.equal(zugang.cookie('abc', true), `fk_sitzung=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SITZUNG_MAX_ALTER_S}; Secure`);
  assert.equal(zugang.cookie(null, false), 'fk_sitzung=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  assert.equal(leseCookie('a=1; fk_sitzung=xyz; b=2', 'fk_sitzung'), 'xyz');
  assert.equal(leseCookie('fk_sitzung2=nein; xfk_sitzung=nein', 'fk_sitzung'), null);
  assert.equal(leseCookie(undefined, 'fk_sitzung'), null);
  assert.equal(leseCookie(['fk_sitzung=x'], 'fk_sitzung'), null);
});

test('Anmelde-Bremse hinter einem Proxy: X-Real-IP zählt, wenn X-Forwarded-For fehlt – ohne Vertrauen zählt keine der beiden', async (t) => {
  const login = (s, code, kopf) => anfrage(s.url, '/api/login', { methode: 'POST', json: { code }, kopf });
  // vertrauter Proxy (wie auf Railway): nur X-Real-IP vorhanden
  const s = await start(t, { zugangscode: 'Fritten-2026', env: { RAILWAY_ENVIRONMENT_NAME: 'production' } });
  for (let i = 0; i < 10; i++) erwarteFehler(await login(s, `falsch-${i}`, { 'X-Real-IP': '203.0.113.20' }), 401);
  erwarteFehler(await login(s, 'Fritten-2026', { 'X-Real-IP': '203.0.113.20' }), 429, /Zu viele/);
  assert.equal((await login(s, 'Fritten-2026', { 'X-Real-IP': '203.0.113.21' })).status, 200, 'andere Adresse ist nicht gesperrt');
  // X-Real-IP (vom Proxy gesetzt) hat Vorrang; ein vom Client gewähltes X-Forwarded-For hilft nicht
  erwarteFehler(await login(s, 'Fritten-2026', { 'X-Forwarded-For': '203.0.113.22', 'X-Real-IP': '203.0.113.20' }), 429);
  // ohne X-Real-IP zählt der LETZTE Eintrag von X-Forwarded-For (den hängt der Proxy an)
  erwarteFehler(await login(s, 'Fritten-2026', { 'X-Forwarded-For': '10.0.0.1, 203.0.113.20' }), 429);
  assert.equal((await login(s, 'Fritten-2026', { 'X-Forwarded-For': '203.0.113.20, 203.0.113.25' })).status, 200);
  // überlange oder merkwürdige Werte bringen nichts durcheinander
  for (const wert of ['x'.repeat(5000), ',', ' , ', '::ffff:203.0.113.20', '"203.0.113.24"']) {
    const antwort = await login(s, 'falsch', { 'X-Real-IP': wert });
    assert.ok(antwort.status === 401 || antwort.status === 429, `${wert.slice(0, 20)} → ${antwort.status}`);
  }
  // eine IPv4-Adresse in IPv6-Schreibweise ist dieselbe Adresse
  erwarteFehler(await login(s, 'Fritten-2026', { 'X-Real-IP': '::ffff:203.0.113.20' }), 429);

  // ohne vertrauten Proxy: beide Kopfzeilen werden ignoriert, es zählt die Adresse der Verbindung
  const direkt = await start(t, { zugangscode: 'Fritten-2026' });
  for (let i = 0; i < 10; i++) erwarteFehler(await login(direkt, 'falsch', { 'X-Real-IP': `198.51.100.${i}`, 'X-Forwarded-For': `198.51.100.${100 + i}` }), 401);
  erwarteFehler(await login(direkt, 'Fritten-2026', { 'X-Real-IP': '198.51.100.200' }), 429);
});

test('Sitzungen: abgelaufene und unbekannte Sitzungen gelten nicht, beschädigte Sitzungsdatei sperrt niemanden aus', async (t) => {
  const dataDir = await tempOrdner(t);
  const zugang = new Zugang({ dataDir, zugangscode: 'Fritten-2026' });
  await zugang.laden();
  const t0 = Date.now();
  const token = await zugang.neueSitzung(t0);
  const req = { headers: { cookie: `fk_sitzung=${token}` } };
  assert.ok(zugang.sitzungsHash(req, t0 + 1000));
  assert.ok(zugang.sitzungsHash(req, t0 + SITZUNG_MAX_ALTER_S * 1000 - 1));
  assert.equal(zugang.sitzungsHash(req, t0 + SITZUNG_MAX_ALTER_S * 1000), null, 'nach 180 Tagen abgelaufen');
  assert.equal(zugang.sitzungsHash(req, t0 + 1000), null, 'abgelaufene Sitzung ist endgültig entfernt');
  await zugang.schliessen();

  // unlesbare Datei: Start gelingt, alle müssen sich neu anmelden
  for (const inhalt of ['', '{', 'null', '[]', '{"sitzungen":"x"}', '{"codePruefung":{"salz":5,"hash":[]},"sitzungen":[null,5,{"hash":7}]}']) {
    await fs.writeFile(path.join(dataDir, 'sitzungen.json'), inhalt);
    const neu = new Zugang({ dataDir, zugangscode: 'Fritten-2026' });
    await neu.laden();
    assert.equal(neu.anzahlSitzungen, 0, inhalt);
    const frisch = await neu.neueSitzung();
    assert.ok(neu.sitzungsHash({ headers: { cookie: `fk_sitzung=${frisch}` } }));
    await neu.schliessen();
  }
});

// ---------------------------------------------------------------------------------------------
// Verbindungen

test('Wiederverwendete Verbindungen: ein ungelesener Body wird nie als zweite Anfrage gedeutet', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026' });
  // Der Body sieht aus wie eine eigene Anfrage – er darf nicht ausgeführt werden.
  const versteckt = 'GET /api/health HTTP/1.1\r\nHost: x\r\n\r\n';
  const danach = 'GET /api/session HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
  const laenge = `Content-Length: ${versteckt.length}\r\n`;
  const faelle = [
    [`POST /api/messungen HTTP/1.1\r\nHost: x\r\nContent-Type: text/plain\r\n${laenge}\r\n${versteckt}`, [401, 200]],
    [`POST /api/login HTTP/1.1\r\nHost: x\r\nContent-Type: text/plain\r\n${laenge}\r\n${versteckt}`, [415, 200]],
    [`POST /api/messungen HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${laenge}\r\n${versteckt}`, [401, 200]],
    [`DELETE /api/messungen/abcdefgh HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${laenge}\r\n${versteckt}`, [401, 200]],
    [`POST /api/logout HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${laenge}\r\n${versteckt}`, [200, 200]],
    [`POST /api/logout HTTP/1.1\r\nHost: x\r\nOrigin: http://fremd.example\r\nContent-Type: application/json\r\n${laenge}\r\n${versteckt}`, [403, 200]],
    [`GET /api/session HTTP/1.1\r\nHost: x\r\n${laenge}\r\n${versteckt}`, [200, 200]],
    [`GET /index-gibt-es-nicht.html HTTP/1.1\r\nHost: x\r\n${laenge}\r\n${versteckt}`, [404, 200]],
  ];
  for (const [erste, erwartet] of faelle) {
    const antwort = await rohVerbindung(s.port, erste + danach);
    assert.deepEqual(statusListe(antwort), erwartet, erste.split('\r\n')[0]);
    assert.equal(anzahlAntworten(antwort), 2, 'genau zwei Antworten – der Body wurde nicht als Anfrage ausgeführt');
    assert.ok(!antwort.includes('{"ok":true}{"ok":true}'));
  }
  // Widersprüchliche Längenangaben lehnt schon der HTTP-Parser ab; die Verbindung wird geschlossen.
  for (const kopf of ['Content-Length: 4\r\nTransfer-Encoding: chunked\r\n', 'Content-Length: 2\r\nContent-Length: 40\r\n', 'Content-Length: -5\r\n', 'Content-Length: 1e3\r\n']) {
    const antwort = await rohVerbindung(s.port, `POST /api/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${kopf}\r\n0\r\n\r\n${danach}`);
    assert.deepEqual(statusListe(antwort), [400], kopf);
  }
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
});

test('Routen ohne Body: ein riesiger Body wird verworfen, nicht eingelesen', async (t) => {
  const s = await start(t);
  const gross = Buffer.alloc(8 * 1024 * 1024, 0x61);
  const id = uuid();
  assert.equal((await anfrage(s.url, '/api/messungen', { methode: 'POST', json: messung({ id }) })).status, 201);
  // DELETE liest keinen Body: 8 MB sind kein Fehler und werden nicht ausgewertet
  const geloescht = await anfrage(s.url, `/api/messungen/${id}`, { methode: 'DELETE', roh: gross });
  assert.equal(geloescht.status, 200);
  assert.deepEqual(geloescht.json, { ok: true, rev: 2 });
  const abgemeldet = await anfrage(s.url, '/api/logout', { methode: 'POST', roh: gross });
  assert.equal(abgemeldet.status, 200);
  // GET mit Body: Body wird ignoriert
  assert.equal((await anfrage(s.url, '/api/state', { roh: gross, kopf: { 'Content-Type': 'application/octet-stream' } })).json.rev, 2);
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
});

test('Echtzeit-Verbindungen: Obergrenze 300, getrennte Verbindungen geben ihren Platz frei', async (t) => {
  const s = await start(t);
  const offene = [];
  t.after(() => offene.forEach((strom) => strom.schliessen()));
  for (let i = 0; i < 300; i++) offene.push(await oeffneStrom(s.url));
  assert.ok(offene.every((strom) => strom.status === 200));

  const zuViel = await oeffneStrom(s.url);
  assert.equal(zuViel.status, 503);
  assert.match(zuViel.kopf['content-type'], /^application\/json/);
  assert.equal(zuViel.kopf['retry-after'], '10');
  assert.match(JSON.parse(await zuViel.text()).fehler, /Zu viele/);

  // alle 300 erhalten die Änderung
  assert.equal((await anfrage(s.url, '/api/messungen', { methode: 'POST', json: messung() })).status, 201);
  await warteBis(() => offene.every((strom) => strom.ereignisse.some((e) => e.name === 'aenderung' && e.daten.rev === 1)), 5000, 'Änderung bei allen 300');

  // die Hälfte trennt: neue Verbindungen sind wieder möglich
  for (const strom of offene.splice(0, 150)) strom.schliessen();
  let neue = null;
  await warteBis(async () => {
    neue = await oeffneStrom(s.url);
    if (neue.status === 200) return true;
    neue.schliessen();
    return false;
  }, 4000, 'Platz wird frei');
  offene.push(neue);
  await warteBis(() => neue.ereignisse.some((e) => e.name === 'bereit' && e.daten.rev === 1), 2000, 'bereit mit aktueller rev');

  // Herunterfahren beendet alle Ströme sofort
  const t0 = performance.now();
  await s.schliessen();
  assert.ok(performance.now() - t0 < 1500, `schliessen() dauerte ${Math.round(performance.now() - t0)} ms`);
  await warteBis(() => offene.every((strom) => strom.istBeendet()), 2000, 'alle Ströme beendet');
});

function scheinAntwort() {
  const res = new EventEmitter();
  Object.assign(res, {
    geschrieben: [],
    kopf: null,
    destroyed: false,
    writableEnded: false,
    writableLength: 0,
    socket: { geschlossen: false, destroySoon() { this.geschlossen = true; } },
    writeHead(status, kopf) { this.kopf = { status, ...kopf }; },
    write(text) { this.geschrieben.push(text); return true; },
    end() { this.writableEnded = true; },
  });
  return res;
}
const scheinAnfrage = () => ({ socket: { setTimeout() {}, setNoDelay() {}, setKeepAlive() {} } });

test('Ereignis-Verteiler: Format, langsame und defekte Empfänger werden getrennt, kein Zeitgeber bleibt übrig', async () => {
  const verteiler = new EreignisVerteiler({ pingMs: 20 });
  const [a, b, c] = [scheinAntwort(), scheinAntwort(), scheinAntwort()];
  for (const res of [a, b, c]) assert.equal(verteiler.verbinde(scheinAnfrage(), res, 7, null), true);
  assert.equal(verteiler.anzahl, 3);
  assert.equal(a.kopf.status, 200);
  assert.equal(a.kopf['Content-Type'], 'text/event-stream; charset=utf-8');
  assert.equal(a.kopf['Cache-Control'], 'no-cache, no-transform');
  assert.equal(a.kopf['X-Accel-Buffering'], 'no');
  assert.match(a.geschrieben[0], /(^|\n)event: bereit\ndata: \{"rev":7\}\n\n$/);

  // Zeilenumbrüche in den Daten können kein zweites Ereignis vortäuschen
  const boese = { rev: 8, typ: 'oelwechsel', aktion: 'upsert', daten: { id: 'abcdefgh', bemerkung: 'x\n\nevent: aenderung\ndata: {"rev":999}\r\n\r\n' } };
  verteiler.sende(boese);
  const text = a.geschrieben.at(-1);
  assert.equal(text.split('\n').filter((zeile) => zeile !== '').length, 2, 'genau eine event- und eine data-Zeile');
  assert.ok(!text.includes('\r'));
  assert.ok(text.startsWith('event: aenderung\ndata: {') && text.endsWith('}\n\n'));
  assert.deepEqual(JSON.parse(text.split('\n')[1].slice(6)), boese);

  // b liest nicht mehr mit (über 1 MB Rückstau) → wird getrennt; c wirft beim Schreiben → wird getrennt
  b.writableLength = 1024 * 1024 + 1;
  c.write = () => { throw new Error('EPIPE'); };
  verteiler.sende({ rev: 9, typ: 'einstellungen', aktion: 'upsert', daten: {} });
  assert.equal(verteiler.anzahl, 1);
  assert.ok(b.writableEnded && b.socket.geschlossen);
  assert.ok(c.writableEnded);
  assert.match(a.geschrieben.at(-1), /"rev":9/);
  assert.ok(!b.geschrieben.some((eintrag) => eintrag.includes('"rev":9')));

  // regelmässiger Ping
  await warte(70);
  assert.ok(a.geschrieben.filter((eintrag) => eintrag === ': ping\n\n').length >= 2);

  // Client trennt → Platz frei, Zeitgeber gestoppt (danach kommt kein Ping mehr, auch nicht bei b und c)
  a.emit('close');
  assert.equal(verteiler.anzahl, 0);
  const vorher = a.geschrieben.length;
  await warte(60);
  assert.equal(a.geschrieben.length, vorher);

  // Abmelden trennt nur die Ströme dieser Sitzung
  const [d, e] = [scheinAntwort(), scheinAntwort()];
  verteiler.verbinde(scheinAnfrage(), d, 9, 'sitzung-1');
  verteiler.verbinde(scheinAnfrage(), e, 9, 'sitzung-2');
  verteiler.trenneSitzung(null);
  assert.equal(verteiler.anzahl, 2);
  verteiler.trenneSitzung('sitzung-1');
  assert.ok(d.writableEnded && !e.writableEnded);
  verteiler.schliessen();
  assert.ok(e.writableEnded);
  assert.equal(verteiler.anzahl, 0);
  verteiler.sende({ rev: 10, typ: 'alles', aktion: 'neu-laden', daten: null }); // ohne Empfänger: kein Fehler
});

// ---------------------------------------------------------------------------------------------
// Herunterfahren

test('schliessen(): schnell trotz offener Verbindungen, mehrfach aufrufbar, danach ist der Port frei', async (t) => {
  const s = await start(t);
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  const erste = await anfrage(s.url, '/api/health', { agent }); // bleibt als Keep-Alive-Verbindung offen
  assert.equal(erste.status, 200);
  // länger als die 60 Sekunden, die ein Proxy (Railway) unbenutzte Verbindungen offen hält
  assert.equal(erste.kopf['keep-alive'], 'timeout=65');
  const strom = await oeffneStrom(s.url);
  await warteBis(() => strom.ereignisse.length > 0);
  const t0 = performance.now();
  const [a, b] = [s.schliessen(), s.schliessen()];
  assert.equal(a, b, 'derselbe Vorgang');
  await a;
  assert.ok(performance.now() - t0 < 1500, `schliessen() dauerte ${Math.round(performance.now() - t0)} ms`);
  await warteBis(() => strom.istBeendet(), 2000, 'Ereignis-Strom beendet');
  await assert.rejects(anfrage(s.url, '/api/health'), /ECONNREFUSED/);
  await s.schliessen();
  // Die Daten sind vollständig auf der Platte
  assert.equal(JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8')).rev, 0);
});

test('schliessen(): eine laufende Änderung wird noch fertig gespeichert', async (t) => {
  const s = await start(t);
  // Anfragen, die beim Herunterfahren noch gar nicht beim Server angekommen sind, dürfen scheitern
  // (das Handy sendet sie später nochmals) – deshalb Fehler sofort abfangen.
  const antworten = Array.from({ length: 25 }, () => anfrage(s.url, '/api/messungen', { methode: 'POST', json: messung() })
    .then((antwort) => antwort, () => null));
  await warte(5);
  await s.schliessen();
  const ergebnisse = (await Promise.all(antworten)).filter(Boolean);
  for (const antwort of ergebnisse) assert.equal(antwort.status, 201, `beantwortete Anfragen sind gespeichert, nicht abgewiesen: ${antwort.text}`);
  const gespeichert = ergebnisse.map((antwort) => antwort.json.messung.id);
  const datei = JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));
  // Jede mit 201 bestätigte Messung steht in der Datei – bestätigt heisst gespeichert.
  for (const id of gespeichert) assert.ok(datei.messungen.some((m) => m.id === id), `bestätigte Messung ${id} fehlt in der Datei`);
  // … und umgekehrt steht nichts in der Datei, was nicht bestätigt wurde (keine halben Einträge).
  assert.equal(datei.messungen.length, gespeichert.length);
  assert.equal(datei.rev, datei.messungen.length);
  assert.deepEqual((await fs.readdir(s.dataDir)).filter((n) => n.includes('.tmp-')), []);
});

/** Startet «node server/server.js» als eigenen Prozess (wie auf dem Server) und wartet auf die Startmeldung. */
async function starteProzess(t, dataDir, umgebung = {}) {
  const kind = spawn(process.execPath, [SERVER_DATEI], {
    env: { PATH: process.env.PATH ?? '', PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir, ZEITZONE: 'Europe/Zurich', ...umgebung },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { if (kind.exitCode === null && kind.signalCode === null) kind.kill('SIGKILL'); });
  const prozess = { kind, ausgabe: '', url: null };
  kind.stdout.on('data', (teil) => { prozess.ausgabe += teil; });
  kind.stderr.on('data', (teil) => { prozess.ausgabe += teil; });
  prozess.ende = new Promise((resolve) => { kind.on('exit', (code, signal) => resolve({ code, signal })); });
  // Die Startmeldung besteht aus zwei Zeilen (Adresse, dann Datenverzeichnis/Zugangscode) – beide abwarten.
  const gestartet = () => /läuft: http:\/\/127\.0\.0\.1:\d+/.test(prozess.ausgabe) && /Zugangscode: (aktiv|NICHT gesetzt)/.test(prozess.ausgabe);
  await warteBis(() => gestartet() || kind.exitCode !== null, 10000, `Startmeldung. Ausgabe: ${prozess.ausgabe}`);
  assert.ok(gestartet(), `Server ist nicht gestartet: ${prozess.ausgabe}`);
  prozess.url = /läuft: (http:\/\/127\.0\.0\.1:\d+)/.exec(prozess.ausgabe)[1];
  return prozess;
}

test('Direktstart als Prozess: SIGTERM beendet sauber mit Code 0, bestätigte Daten sind gespeichert', { skip: process.platform === 'win32' }, async (t) => {
  const dataDir = await tempOrdner(t);
  const prozess = await starteProzess(t, dataDir, { ZUGANGSCODE: 'Prozess-Test-1' });
  const { kind, url, ende } = prozess;
  assert.match(prozess.ausgabe, /Zugangscode: aktiv/);
  assert.ok(prozess.ausgabe.includes(dataDir), 'Startmeldung nennt das Datenverzeichnis');
  assert.ok(!prozess.ausgabe.includes('Prozess-Test-1'), 'der Zugangscode steht nie im Protokoll');

  const login = await anfrage(url, '/api/login', { methode: 'POST', json: { code: 'Prozess-Test-1' } });
  assert.equal(login.status, 200);
  const cookie = login.kopf['set-cookie'][0].split(';')[0];
  const strom = await oeffneStrom(url, { Cookie: cookie });
  assert.equal(strom.status, 200);
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  const id = uuid();
  const gespeichert = await anfrage(url, '/api/messungen', { methode: 'POST', json: messung({ id, tpm: 25.5 }), kopf: { Cookie: cookie }, agent });
  assert.equal(gespeichert.status, 201);
  assert.equal(gespeichert.json.messung.ueberschritten, true);

  const t0 = performance.now();
  kind.kill('SIGTERM');
  const { code, signal } = await mitFrist(ende, 8000, { code: 'Zeitüberschreitung', signal: null });
  assert.equal(code, 0, `Exit-Code ${code} (Signal ${signal}). Ausgabe: ${prozess.ausgabe}`);
  assert.ok(performance.now() - t0 < 5000);
  assert.match(prozess.ausgabe, /SIGTERM empfangen/);
  assert.match(prozess.ausgabe, /Server beendet/);
  await warteBis(() => strom.istBeendet(), 2000, 'Ereignis-Strom beendet');

  const datei = JSON.parse(await fs.readFile(path.join(dataDir, 'daten.json'), 'utf8'));
  assert.equal(datei.rev, 1);
  assert.equal(datei.messungen[0].id, id);
  assert.deepEqual((await fs.readdir(dataDir)).filter((n) => n.includes('.tmp-')), []);

  // Neustart mit denselben Daten: Messung und Anmeldung sind noch da
  const neu = await starteServer({ port: 0, host: '127.0.0.1', still: true, zugangscode: 'Prozess-Test-1', env: {}, dataDir });
  t.after(() => neu.schliessen());
  const state = await anfrage(neu.url, '/api/state', { kopf: { Cookie: cookie } });
  assert.equal(state.status, 200);
  assert.equal(state.json.messungen[0].id, id);
});

test('Absturz mitten im Schreiben (kill -9): jede bestätigte Messung ist nach dem Neustart vorhanden, die Datei ist nie defekt', { skip: process.platform === 'win32' }, async (t) => {
  const dataDir = await tempOrdner(t);
  const bestaetigt = new Set();
  for (let runde = 0; runde < 3; runde++) {
    const prozess = await starteProzess(t, dataDir);
    assert.ok(!/DEFEKT/.test(prozess.ausgabe), `Runde ${runde}: Datei wurde als defekt gemeldet: ${prozess.ausgabe}`);
    const agent = new http.Agent({ keepAlive: true, maxSockets: 6 });
    let stopp = false;
    // sechs «Handys» senden ununterbrochen Messungen; der Server wird mittendrin hart beendet
    const sender = Array.from({ length: 6 }, async () => {
      while (!stopp) {
        const id = uuid();
        const antwort = await anfrage(prozess.url, '/api/messungen', { methode: 'POST', json: messung({ id, geraet: 'testo 270 BT 12345678' }), agent }).catch(() => null);
        if (antwort?.status === 201) bestaetigt.add(id);
        else if (antwort) assert.fail(`unerwartete Antwort ${antwort.status}: ${antwort.text}`);
      }
    });
    await warteBis(() => bestaetigt.size >= 25 * (runde + 1), 8000, 'einige Messungen bestätigt');
    await warte(Math.floor(Math.random() * 40));
    prozess.kind.kill('SIGKILL');
    stopp = true;
    await Promise.all(sender);
    agent.destroy();
    assert.equal((await prozess.ende).signal, 'SIGKILL');
    // Die Datei ist zu jedem Zeitpunkt vollständig und gültig
    const datei = JSON.parse(await fs.readFile(path.join(dataDir, 'daten.json'), 'utf8'));
    const ids = new Set(datei.messungen.map((eintrag) => eintrag.id));
    for (const id of bestaetigt) assert.ok(ids.has(id), `Runde ${runde}: bestätigte Messung ${id} fehlt nach dem Absturz`);
    assert.equal(datei.rev, datei.messungen.length);
    assert.equal(ids.size, datei.messungen.length, 'keine doppelten Einträge');
  }
  // Neustart: nichts gilt als defekt, liegen gebliebene temporäre Dateien sind weggeräumt
  const speicher = await Speicher.oeffne({ dataDir });
  assert.equal(speicher.defekteDatei, null);
  assert.ok(speicher.daten.messungen.length >= bestaetigt.size);
  assert.deepEqual((await fs.readdir(dataDir)).filter((n) => n.includes('.tmp-') || n.includes('defekt')), []);
  await speicher.schliessen();
});

// ---------------------------------------------------------------------------------------------
// Gleichzeitigkeit und Datensicherheit

test('Gleichzeitige Änderungen über HTTP: keine verlorene Änderung, rev lückenlos, Ereignisse in Reihenfolge', async (t) => {
  const s = await start(t);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 12 });
  t.after(() => agent.destroy());
  const strom = await oeffneStrom(s.url);
  t.after(() => strom.schliessen());
  await warteBis(() => strom.ereignisse.length === 1);

  const zeit = (i) => new Date(Date.UTC(2026, 10, 1 + (i % 28), 7, i % 60)).toISOString();
  const ids = Array.from({ length: 90 }, uuid);
  const auftraege = [];
  ids.forEach((id, i) => auftraege.push(['POST', '/api/messungen', messung({ id, fritteuseId: `f${1 + (i % 3)}`, zeit: zeit(i), tpm: 10 + (i % 25) })]));
  // dieselben Kennungen gleichzeitig nochmals (z.B. zwei Sendeversuche derselben Messung) mit anderem Inhalt
  ids.forEach((id, i) => { if (i % 2 === 0) auftraege.push(['POST', '/api/messungen', messung({ id, fritteuseId: 'f1', zeit: zeit(i), tpm: 1 })]); });
  for (let i = 0; i < 12; i++) auftraege.push(['PUT', '/api/einstellungen', i % 2 ? { grenzwert: 20 + i / 2 } : { betriebName: `Löwen ${i}` }]);
  for (let i = 0; i < 9; i++) auftraege.push(['POST', '/api/oelwechsel', { id: uuid(), fritteuseId: 'f2', zeit: zeit(i), bemerkung: `Wechsel ${i}` }]);
  const antworten = await Promise.all(auftraege.map(([methode, pfad, json]) => anfrage(s.url, pfad, { methode, json, agent })));

  assert.deepEqual([...new Set(antworten.map((a) => a.status))].sort(), [200, 201]);
  const neu = antworten.filter((a) => a.status === 201).length;
  assert.equal(neu, 90 + 9, 'jede Kennung wurde genau einmal angelegt');
  const erwarteteRev = neu + 12;
  // jede Änderung hat ihre eigene rev erhalten
  const revs = antworten.filter((a, i) => a.status === 201 || auftraege[i][0] === 'PUT').map((a) => a.json.rev).sort((x, y) => x - y);
  assert.deepEqual(revs, Array.from({ length: erwarteteRev }, (_, i) => i + 1));

  const state = (await anfrage(s.url, '/api/state', { agent })).json;
  assert.equal(state.rev, erwarteteRev);
  assert.equal(state.messungen.length, 90);
  assert.equal(new Set(state.messungen.map((m) => m.id)).size, 90);
  assert.equal(state.oelwechsel.length, 9);
  // Grenzwert-Stempel: jede Messung trägt einen Grenzwert, der zu ihrem «überschritten» passt
  for (const m of state.messungen) assert.equal(m.ueberschritten, m.tpm > m.grenzwert, JSON.stringify(m));

  await warteBis(() => strom.ereignisse.length === erwarteteRev + 1, 4000, 'alle Ereignisse angekommen');
  assert.deepEqual(strom.ereignisse.map((e) => e.daten.rev), Array.from({ length: erwarteteRev + 1 }, (_, i) => i), 'bereit (0), dann 1..n ohne Lücke');

  const datei = JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));
  assert.equal(datei.rev, erwarteteRev);
  assert.deepEqual(datei.messungen, state.messungen);
  assert.deepEqual(datei.einstellungen, state.einstellungen);
  assert.deepEqual((await fs.readdir(s.dataDir)).filter((n) => n.includes('.tmp-')), []);
});

test('Backup-Rundreise: alles, was die API erzeugen kann, lässt sich sichern und unverändert wiederherstellen', async (t) => {
  const s = await start(t);
  const sende = async (methode, pfad, json) => {
    const antwort = await anfrage(s.url, pfad, { methode, json });
    assert.ok(antwort.status === 200 || antwort.status === 201, `${methode} ${pfad} → ${antwort.status} ${antwort.text}`);
    return antwort.json;
  };
  const zeit = (tag, stunde = 8) => new Date(Date.UTC(2026, 10, tag, stunde)).toISOString();
  const ids = Array.from({ length: 8 }, uuid);
  await sende('PUT', '/api/einstellungen', {
    betriebName: '  Restaurant «Zum   Löwen» & Söhne <b>AG</b>  ', betriebAdresse: 'Hauptstrasse 1\r\n\r\n8000 Zürich\nTel. 044 000 00 00\n  CH  ',
    grenzwert: 22.5, kanalzuordnung: { tpm: 'ch\u0000:1\n', temp: '  Kanal "2" \\ ', bestaetigt: true, art: 'benannt' },
  });
  await sende('POST', '/api/messungen', messung({ id: ids[0], zeit: zeit(2), tpm: 22.6, visum: 'Jürg', geraet: 'testo 270 BT 4711', erkennung: 'autohold' }));
  await sende('POST', '/api/messungen', messung({ id: ids[1], fritteuseId: 'f2', zeit: zeit(2, 9), tpm: 12, temp: null, quelle: 'manuell' }));
  await sende('POST', '/api/messungen', messung({ id: ids[2], fritteuseId: 'f3', zeit: zeit(3), tpm: 39.9, quelle: 'simulator' }));
  await sende('POST', '/api/messungen', messung({ id: ids[3], fritteuseId: 'f3', zeit: zeit(4), tpm: 15 }));
  await sende('PUT', '/api/einstellungen', { grenzwert: 24 }); // spätere Änderung: alte Stempel bleiben
  await sende('POST', '/api/messungen', messung({ id: ids[4], fritteuseId: 'f1', zeit: zeit(5), tpm: 23 }));
  await sende('PATCH', `/api/messungen/${ids[4]}`, { fritteuseId: 'f2' });
  await sende('DELETE', `/api/messungen/${ids[3]}`);
  await sende('DELETE', `/api/messungen/${ids[2]}`); // f3 hat danach nur noch gelöschte Einträge
  await sende('POST', '/api/oelwechsel', { id: ids[5], fritteuseId: 'f1', zeit: zeit(2, 11), visum: 'AB', bemerkung: 'Öl gewechselt; "Fass" <voll> & weg' });
  await sende('POST', '/api/oelwechsel', { id: ids[6], fritteuseId: 'f2', zeit: zeit(6) });
  await sende('DELETE', `/api/oelwechsel/${ids[6]}`);
  // f3 fällt weg (nur gelöschte Einträge → wird entfernt), f1 fehlt in der Liste (hat Einträge → bleibt deaktiviert)
  const { fritteusen } = await sende('PUT', '/api/fritteusen', { fritteusen: [{ id: 'f2', name: 'Fritteuse «Gemüse & Frühlingsrollen» h.' }, { name: 'Neu', aktiv: false }, { name: 'Öl-Fritteuse Süd' }] });
  assert.deepEqual(fritteusen.map((f) => [f.id === 'f2' || f.id === 'f1' ? f.id : 'neu', f.aktiv]), [['f2', true], ['neu', false], ['neu', true], ['f1', false]]);
  await sende('POST', '/api/messungen', messung({ id: ids[7], fritteuseId: fritteusen[2].id, zeit: zeit(7), tpm: 24.1 }));

  const vorher = (await anfrage(s.url, '/api/state')).json;
  const backup = await anfrage(s.url, '/api/backup');
  assert.equal(backup.status, 200);
  assert.match(backup.kopf['content-disposition'], /^attachment; filename="frittieroel-backup-\d{4}-\d{2}-\d{2}\.json"$/);
  const gesichert = JSON.parse(backup.text);
  assert.equal(gesichert.messungen.filter((m) => m.geloescht).length, 2, 'gelöschte Einträge sind im Backup enthalten');
  assert.ok(gesichert.messungen.some((m) => m.geloescht && !gesichert.fritteusen.some((f) => f.id === m.fritteuseId)), 'gelöschter Eintrag einer entfernten Fritteuse');

  // in einen frischen Server einspielen
  const ziel = await start(t);
  const antwort = await anfrage(ziel.url, '/api/restore', { methode: 'POST', roh: backup.puffer });
  assert.equal(antwort.status, 200, antwort.text);
  assert.deepEqual(antwort.json, { ok: true, rev: 1 });
  const nachher = (await anfrage(ziel.url, '/api/state')).json;
  assert.deepEqual({ ...nachher, rev: 0, server: null }, { ...vorher, rev: 0, server: null });
  // und das Backup des wiederhergestellten Servers ist (bis auf rev) Byte für Byte dasselbe
  const zweites = await anfrage(ziel.url, '/api/backup');
  const ohneRev = (text) => text.replace(/"rev":\d+/, '"rev":0');
  assert.equal(ohneRev(zweites.text), ohneRev(backup.text));
  // gelöschte Einträge bleiben gelöscht, Exporte sind identisch
  assert.ok(!nachher.messungen.some((m) => m.id === ids[3] || m.id === ids[2]));
  const jetzt = new Date('2026-12-01T10:00:00Z');
  const zeilenVon = (ordner) => fs.readFile(path.join(ordner, 'daten.json'), 'utf8').then((text) => baueExportDaten(JSON.parse(text), '2026-11-01', '2026-11-30', jetzt));
  const [a, b] = await Promise.all([zeilenVon(s.dataDir), zeilenVon(ziel.dataDir)]);
  assert.deepEqual(a.zeilen, b.zeilen);
  assert.deepEqual(a.zusammenfassung, b.zusammenfassung);
  assert.equal(a.zeilen.length, 5);
  assert.ok(!a.zeilen.some((z) => z.tpm === 39.9 || z.tpm === 15), 'Simulator- und gelöschte Einträge fehlen im Export');
  assert.deepEqual(a.zeilen.map((z) => [z.fritteuse, z.eintrag, z.grenzwert, z.ueberschrittenText]), [
    ['Fritteuse 1', 'Messung', 22.5, 'Ja'],
    ['Fritteuse «Gemüse & Frühlingsrollen» h.', 'Messung', 22.5, 'Nein'],
    ['Fritteuse 1', 'Ölwechsel', null, '–'],
    ['Fritteuse «Gemüse & Frühlingsrollen» h.', 'Messung', 24, 'Nein'],
    ['Öl-Fritteuse Süd', 'Messung', 24, 'Ja'],
  ]);
  // Die Wiederherstellung hat die bisherigen (leeren) Daten des Ziels vorher gesichert
  const kopien = (await fs.readdir(path.join(ziel.dataDir, 'backups'))).filter((n) => n.startsWith('vor-wiederherstellung-'));
  assert.equal(kopien.length, 1);
  assert.equal(JSON.parse(await fs.readFile(path.join(ziel.dataDir, 'backups', kopien[0]), 'utf8')).rev, 0);
});

test('Tages-Backup beim Tageswechsel im laufenden Betrieb: Stand vor der ersten Änderung des neuen Tages', async (t) => {
  // Nur Date wird gestellt; Zeitgeber und Dateizugriffe laufen normal.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-24T20:00:00.000Z') }); // 22:00 Ortszeit (Sommerzeit)
  const ordner = await tempOrdner(t);
  const speicher = await Speicher.oeffne({ dataDir: ordner, zeitzone: 'Europe/Zurich' });
  const backups = async () => (await fs.readdir(path.join(ordner, 'backups'))).sort();
  const lies = async (name) => JSON.parse(await fs.readFile(path.join(ordner, 'backups', name), 'utf8'));
  const neu = (felder) => pruefeMessungEingabe({ id: uuid(), fritteuseId: 'f1', zeit: new Date(Date.now() - 60000).toISOString(), tpm: 18.5, temp: 172, quelle: 'bluetooth', ...felder });

  assert.deepEqual(await backups(), ['daten-2026-10-24.json']);
  await speicher.messungAnlegen(neu());
  await speicher.messungAnlegen(neu());
  assert.deepEqual(await backups(), ['daten-2026-10-24.json'], 'am selben Tag kein weiteres Backup');
  assert.equal((await lies('daten-2026-10-24.json')).rev, 0);

  // 23:30 UTC = 01:30 Ortszeit am 25.10. (Tag der Umstellung auf Winterzeit): neuer lokaler Tag
  t.mock.timers.setTime(Date.parse('2026-10-24T23:30:00.000Z'));
  await speicher.messungAnlegen(neu());
  assert.deepEqual(await backups(), ['daten-2026-10-24.json', 'daten-2026-10-25.json']);
  assert.equal((await lies('daten-2026-10-25.json')).rev, 2, 'Stand vor der ersten Änderung des neuen Tages');
  assert.equal((await lies('daten-2026-10-25.json')).messungen.length, 2);

  // der 25.10. hat 25 Stunden: 22:30 UTC ist noch derselbe lokale Tag, 23:00 UTC der nächste
  t.mock.timers.setTime(Date.parse('2026-10-25T22:30:00.000Z'));
  await speicher.messungAnlegen(neu());
  assert.equal((await backups()).length, 2);
  t.mock.timers.setTime(Date.parse('2026-10-25T23:00:00.000Z'));
  await speicher.einstellungenAendern({ grenzwert: 22 });
  assert.deepEqual(await backups(), ['daten-2026-10-24.json', 'daten-2026-10-25.json', 'daten-2026-10-26.json']);
  assert.equal((await lies('daten-2026-10-26.json')).rev, 4);
  assert.equal((await lies('daten-2026-10-26.json')).einstellungen.grenzwert, 24);
  assert.equal(speicher.rev, 5);
  await speicher.schliessen();
});

test('Datendatei mit BOM (in einem Editor gespeichert) wird gelesen, nicht als defekt verworfen', async (t) => {
  const ordner = await tempOrdner(t);
  const inhalt = {
    version: 1, rev: 41, einstellungen: { betriebName: 'Löwen', betriebAdresse: '', grenzwert: 22, zeitzone: 'Europe/Zurich', kanalzuordnung: null },
    fritteusen: [{ id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true }],
    messungen: [{ id: 'abcdefgh', fritteuseId: 'f1', zeit: '2026-11-30T07:00:00.000Z', tpm: 23, temp: 170, grenzwert: 22, ueberschritten: true, quelle: 'bluetooth', erstelltAm: '2026-11-30T07:00:01.000Z' }],
    oelwechsel: [],
  };
  await fs.writeFile(path.join(ordner, 'daten.json'), `﻿${JSON.stringify(inhalt, null, 2)}\r\n`);
  const speicher = await Speicher.oeffne({ dataDir: ordner });
  assert.equal(speicher.defekteDatei, null);
  assert.equal(speicher.rev, 41);
  assert.equal(speicher.daten.messungen.length, 1);
  assert.equal(speicher.daten.einstellungen.grenzwert, 22);
  assert.deepEqual((await fs.readdir(ordner)).filter((n) => n.includes('defekt')), []);
  // nach der nächsten Änderung ist die Datei wieder ohne BOM und gültig
  await speicher.einstellungenAendern({ grenzwert: 23 });
  const text = await fs.readFile(path.join(ordner, 'daten.json'), 'utf8');
  assert.notEqual(text.charCodeAt(0), 0xfeff);
  assert.equal(JSON.parse(text).rev, 42);
  await speicher.schliessen();

  // Ein BOM allein oder BOM + Unsinn bleibt defekt – und wird wie immer gesichert statt überschrieben
  for (const kaputt of ['﻿', '﻿{"version":1,', '﻿﻿{}']) {
    const zweiter = await tempOrdner(t);
    await fs.writeFile(path.join(zweiter, 'daten.json'), kaputt);
    const leer = await Speicher.oeffne({ dataDir: zweiter });
    assert.ok(leer.defekteDatei, JSON.stringify(kaputt));
    assert.equal(await fs.readFile(leer.defekteDatei, 'utf8'), kaputt);
    assert.equal(leer.rev, 0);
    await leer.schliessen();
  }
});

test('Defekte Datei: abgeschnittene, leere und mit Nullbytes gefüllte Dateien bleiben Byte für Byte erhalten', async (t) => {
  const gut = `{\n"version":1,\n"rev":3,\n"einstellungen":{"betriebName":"","betriebAdresse":"","grenzwert":24,"zeitzone":"Europe/Zurich","kanalzuordnung":null},\n`
    + '"fritteusen":[\n{"id":"f1","name":"Fritteuse 1","reihenfolge":1,"aktiv":true}\n],\n"messungen":[\n'
    + '{"id":"abcdefgh","fritteuseId":"f1","zeit":"2026-11-30T07:00:00.000Z","tpm":23,"temp":170,"grenzwert":24,"ueberschritten":false,"quelle":"bluetooth","erstelltAm":"2026-11-30T07:00:01.000Z"}\n],\n"oelwechsel":[]\n}\n';
  // Gegenprobe: die vollständige Datei ist gültig
  {
    const ordner = await tempOrdner(t);
    await fs.writeFile(path.join(ordner, 'daten.json'), gut);
    const speicher = await Speicher.oeffne({ dataDir: ordner });
    assert.equal(speicher.defekteDatei, null);
    assert.equal(speicher.rev, 3);
    await speicher.schliessen();
  }
  const kaputte = [
    Buffer.alloc(0),
    Buffer.alloc(4096, 0),                                  // nach einem Stromausfall mit Nullen gefüllt
    Buffer.from(gut.slice(0, gut.length - 40)),             // am Ende abgeschnitten
    Buffer.from(gut.slice(0, 120)),
    Buffer.concat([Buffer.from(gut.slice(0, 200)), Buffer.alloc(300, 0)]),
    Buffer.from([0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00]),      // UTF-16
    Buffer.from(`${gut}${gut}`),                            // doppelt geschrieben
  ];
  for (const inhalt of kaputte) {
    const ordner = await tempOrdner(t);
    await fs.writeFile(path.join(ordner, 'daten.json'), inhalt);
    const meldungen = [];
    const speicher = await Speicher.oeffne({ dataDir: ordner, log: { info() {}, warn() {}, fehler() {}, laut: (...zeilen) => meldungen.push(zeilen.join('\n')) } });
    assert.ok(speicher.defekteDatei, `als defekt erkannt (${inhalt.length} Bytes)`);
    assert.ok((await fs.readFile(speicher.defekteDatei)).equals(inhalt), 'defekte Datei unverändert gesichert');
    assert.equal(meldungen.length, 1);
    assert.match(meldungen[0], /NICHT überschrieben/);
    assert.equal(speicher.rev, 0);
    assert.equal(speicher.daten.fritteusen.length, 3);
    await speicher.schliessen();
    // ein zweiter Start überschreibt die gesicherte Datei nicht und meldet nichts mehr
    const nochmal = await Speicher.oeffne({ dataDir: ordner });
    assert.equal(nochmal.defekteDatei, null);
    assert.equal((await fs.readdir(ordner)).filter((n) => n.startsWith('daten.defekt-')).length, 1);
    await nochmal.schliessen();
  }
});

test('Von Hand veränderte Datei: Einträge zu unbekannten Fritteusen bringen weder App noch Export zum Absturz', async (t) => {
  const ordner = await tempOrdner(t);
  await fs.writeFile(path.join(ordner, 'daten.json'), JSON.stringify({
    version: 1, rev: 9, einstellungen: {},
    fritteusen: [{ id: 'f1', name: 'Fritteuse 1' }],
    messungen: [
      { id: 'm1', fritteuseId: 'weg', zeit: '2026-11-30T08:00:00+01:00', tpm: 25, temp: 170, grenzwert: 24, quelle: 'bluetooth' },
      { id: 'm2', fritteuseId: 'f1', zeit: '2026-11-30T07:30:00.000Z', tpm: 20, grenzwert: 24, quelle: 'unbekannt', visum: 'AB' },
    ],
    oelwechsel: [{ id: 'o1', fritteuseId: 'weg', zeit: '2026-11-30T09:00:00.000Z' }],
  }));
  const s = await start(t, { dataDir: ordner });
  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 9);
  assert.equal(state.messungen.length, 2);

  const d = baueExportDaten(JSON.parse(await fs.readFile(path.join(ordner, 'daten.json'), 'utf8')), '2026-11-30', '2026-11-30', new Date('2026-12-01T10:00:00Z'));
  assert.deepEqual(d.zeilen.map((z) => [z.uhrzeit, z.fritteuse, z.eintrag, z.erfassung]), [
    ['08:00', 'Unbekannt (weg)', 'Messung', 'Bluetooth'],
    ['08:30', 'Fritteuse 1', 'Messung', '–'],
    ['10:00', 'Unbekannt (weg)', 'Ölwechsel', '–'],
  ]);
  assert.deepEqual(d.zusammenfassung.map((k) => [k.fritteuse, k.anzahlMessungen, k.anzahlOelwechsel]), [['Fritteuse 1', 1, 0], ['Unbekannt (weg)', 1, 1]]);
  assert.equal((await erzeugePdf(d)).subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok((await erzeugeXlsx(d)).length > 3000);
  for (const endung of ['pdf', 'xlsx']) {
    assert.equal((await anfrage(s.url, `/api/export.${endung}?von=2026-11-01&bis=2026-11-30`)).status, 200);
  }
  // Das Backup einer solchen Datei wird beim Wiederherstellen abgelehnt (strenge Prüfung) – mit klarer Meldung statt Absturz
  const backup = await anfrage(s.url, '/api/backup');
  assert.throws(() => pruefeBackup(JSON.parse(backup.text)), /Backup ungültig \(Messung 1\)/);
  erwarteFehler(await anfrage(s.url, '/api/restore', { methode: 'POST', roh: backup.puffer }), 400, /Backup ungültig/);
  assert.equal((await anfrage(s.url, '/api/state')).json.rev, 9);
});

// ---------------------------------------------------------------------------------------------
// Dateinamen und Kopfzeilen

test('Export und Backup: Dateinamen lassen sich nicht über die Parameter beeinflussen', async (t) => {
  const s = await start(t);
  const boese = [
    'von=2026-01-01%0d%0aSet-Cookie:%20x=1&bis=2026-01-02',
    'von=2026-01-01&bis=2026-01-02%0d%0aX-Boese:%201',
    'von=2026-01-01%22;%20filename=%22x.exe&bis=2026-01-02',
    'von=2026-01-01/../../x&bis=2026-01-02',
    'von=2026-01-01&bis=2026-01-02%00.exe',
    'von=%C2%A02026-01-01&bis=2026-01-02',
    'von=２０２６-01-01&bis=2026-01-02'.replace('２０２６', encodeURIComponent('２０２６')),
  ];
  for (const suche of boese) {
    for (const endung of ['pdf', 'xlsx']) {
      const antwort = await anfrage(s.url, `/api/export.${endung}?${suche}`);
      erwarteFehler(antwort, 400);
      assert.equal(antwort.kopf['content-disposition'], undefined);
      assert.equal(antwort.kopf['set-cookie'], undefined);
      assert.equal(antwort.kopf['x-boese'], undefined);
    }
  }
  // doppelte Parameter: der erste zählt, der Dateiname bleibt sauber
  const doppelt = await anfrage(s.url, '/api/export.pdf?von=2026-01-01&von=2026-01-05%22x&bis=2026-01-02&bis=boese');
  assert.equal(doppelt.status, 200);
  assert.equal(doppelt.kopf['content-disposition'], 'attachment; filename="Frittieroel-Kontrolle_2026-01-01_2026-01-02.pdf"');
  assert.equal(doppelt.kopf['content-type'], 'application/pdf');
  assert.equal(doppelt.kopf['x-content-type-options'], 'nosniff');
  assert.equal(doppelt.kopf['cache-control'], 'no-store');
  const xlsx = await anfrage(s.url, '/api/export.xlsx?bis=2026-01-02&von=2026-01-01&x=%0d%0a');
  assert.equal(xlsx.kopf['content-disposition'], 'attachment; filename="Frittieroel-Kontrolle_2026-01-01_2026-01-02.xlsx"');
  assert.equal(xlsx.puffer.subarray(0, 2).toString('latin1'), 'PK');
  const backup = await anfrage(s.url, '/api/backup?name=../../x');
  assert.equal(backup.kopf['content-disposition'], `attachment; filename="frittieroel-backup-${tagKey(new Date(), 'Europe/Zurich')}.json"`);
});
