// Tests der HTTP-API (server/server.js): alle Routen inkl. Prüf-Fehler, Echtzeit-Ereignisse (SSE),
// Zugangsschutz, Anmelde-Bremse, Herkunftsprüfung, statische Dateien und Sicherheits-Kopfzeilen.
// Jeder Test startet einen eigenen Server auf einem freien Port mit eigenem Datenverzeichnis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

import { starteServer } from '../server/server.js';

// ---------------------------------------------------------------------------------------------
// Hilfen

async function tempOrdner(t, praefix = 'fk-api-') {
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

/** HTTP-Anfrage ohne Verbindungs-Wiederverwendung; der Pfad wird unverändert gesendet. */
function anfrage(basis, pfad, { methode = 'GET', kopf = {}, json, roh } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(basis);
    const daten = json !== undefined ? Buffer.from(JSON.stringify(json)) : roh !== undefined ? Buffer.from(roh) : null;
    const kopfzeilen = { ...kopf };
    if (json !== undefined && kopfzeilen['Content-Type'] === undefined) kopfzeilen['Content-Type'] = 'application/json';
    if (daten) kopfzeilen['Content-Length'] = daten.length;
    const req = http.request({ host: url.hostname, port: url.port, path: pfad, method: methode, headers: kopfzeilen, agent: false }, (res) => {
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

/** Öffnet /api/events und sammelt die Ereignisse. */
function oeffneEreignisse(basis, kopf = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(basis);
    const req = http.request({ host: url.hostname, port: url.port, path: '/api/events', headers: { Accept: 'text/event-stream', ...kopf }, agent: false }, (res) => {
      const ereignisse = [];
      const wartende = [];
      let rest = '';
      let roh = '';
      let beendet = false;
      const pruefe = () => {
        for (const w of [...wartende]) {
          const treffer = ereignisse.find(w.praedikat);
          if (treffer || (w.aufEnde && beendet)) {
            clearTimeout(w.timer);
            wartende.splice(wartende.indexOf(w), 1);
            w.resolve(treffer ?? null);
          }
        }
      };
      res.setEncoding('utf8');
      res.on('data', (text) => {
        roh += text;
        rest += text;
        let i;
        while ((i = rest.indexOf('\n\n')) >= 0) {
          const block = rest.slice(0, i);
          rest = rest.slice(i + 2);
          const ereignis = { name: null, daten: null, kommentar: null };
          for (const zeile of block.split('\n')) {
            if (zeile.startsWith('event: ')) ereignis.name = zeile.slice(7);
            else if (zeile.startsWith('data: ')) ereignis.daten = JSON.parse(zeile.slice(6));
            else if (zeile.startsWith(':')) ereignis.kommentar = zeile;
          }
          ereignisse.push(ereignis);
        }
        pruefe();
      });
      const ende = () => { beendet = true; pruefe(); };
      res.on('end', ende);
      res.on('close', ende);
      const warte = (praedikat, aufEnde, ms) => new Promise((ok, fehler) => {
        const w = { praedikat, aufEnde, resolve: ok };
        w.timer = setTimeout(() => {
          wartende.splice(wartende.indexOf(w), 1);
          fehler(new Error(`Zeitüberschreitung beim Warten auf ein Ereignis. Bisher: ${JSON.stringify(ereignisse)}`));
        }, ms);
        wartende.push(w);
        pruefe();
      });
      resolve({
        status: res.statusCode,
        kopf: res.headers,
        ereignisse,
        get roh() { return roh; },
        /** Wartet auf das erste Ereignis, das die Bedingung erfüllt. */
        warteAuf: (praedikat, ms = 4000) => warte(praedikat, false, ms),
        /** Wartet, bis der Server den Strom beendet. */
        warteAufEnde: (ms = 4000) => warte(() => false, true, ms),
        schliessen: () => req.destroy(),
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const jetztIso = (versatzMin = 0) => new Date(Date.now() + versatzMin * 60000).toISOString();
const uuid = () => crypto.randomUUID();

function messung(felder = {}) {
  return { id: uuid(), fritteuseId: 'f1', zeit: jetztIso(-1), tpm: 18.5, temp: 172, quelle: 'bluetooth', ...felder };
}

const post = (basis, pfad, json, kopf = {}) => anfrage(basis, pfad, { methode: 'POST', json, kopf });
const put = (basis, pfad, json, kopf = {}) => anfrage(basis, pfad, { methode: 'PUT', json, kopf });

function erwarteFehler(antwort, status, muster = null) {
  assert.equal(antwort.status, status, antwort.text);
  assert.match(antwort.kopf['content-type'], /^application\/json/);
  const koerper = antwort.json;
  assert.deepEqual(Object.keys(koerper), ['fehler']);
  assert.equal(typeof koerper.fehler, 'string');
  assert.ok(koerper.fehler.length > 0);
  assert.ok(!koerper.fehler.includes(String.fromCodePoint(0xdf)), 'kein Eszett in Texten');
  if (muster) assert.match(koerper.fehler, muster);
}

const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; "
  + "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

function erwarteSicherheitsKopfzeilen(antwort) {
  assert.equal(antwort.kopf['x-content-type-options'], 'nosniff');
  assert.equal(antwort.kopf['referrer-policy'], 'no-referrer');
  assert.equal(antwort.kopf['content-security-policy'], CSP);
  assert.equal(antwort.kopf['permissions-policy'], 'bluetooth=(self)');
}

// ---------------------------------------------------------------------------------------------
// Grundlagen

test('starteServer liefert url, port und schliessen(); health und session ohne Zugangscode', async (t) => {
  const s = await start(t);
  assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(s.url, `http://127.0.0.1:${s.port}`);
  assert.equal(typeof s.schliessen, 'function');

  const health = await anfrage(s.url, '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.json, { ok: true });
  assert.equal(health.kopf['cache-control'], 'no-store');

  const session = await anfrage(s.url, '/api/session');
  assert.equal(session.status, 200);
  assert.deepEqual(session.json, { angemeldet: true, zugangscodeNoetig: false });

  // Anmelden/Abmelden ohne Zugangscode schadet nicht
  assert.deepEqual((await post(s.url, '/api/login', { code: 'egal' })).json, { ok: true });
  assert.deepEqual((await anfrage(s.url, '/api/logout', { methode: 'POST' })).json, { ok: true });

  await s.schliessen();
  await s.schliessen(); // mehrfaches Schliessen ist erlaubt
  await assert.rejects(anfrage(s.url, '/api/health'));
});

test('GET /api/state: Anfangszustand, gzip wenn gewünscht', async (t) => {
  const s = await start(t);
  const antwort = await anfrage(s.url, '/api/state');
  assert.equal(antwort.status, 200);
  assert.match(antwort.kopf['content-type'], /^application\/json/);
  const state = antwort.json;
  assert.deepEqual(Object.keys(state), ['rev', 'einstellungen', 'fritteusen', 'messungen', 'oelwechsel', 'server']);
  assert.equal(state.rev, 0);
  assert.deepEqual(state.einstellungen, { betriebName: '', betriebAdresse: '', grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null });
  assert.deepEqual(state.fritteusen.map((f) => [f.id, f.name, f.reihenfolge, f.aktiv]), [
    ['f1', 'Fritteuse 1', 1, true], ['f2', 'Fritteuse 2', 2, true], ['f3', 'Fritteuse 3', 3, true],
  ]);
  assert.deepEqual(state.messungen, []);
  assert.deepEqual(state.oelwechsel, []);
  assert.equal(state.server.zugangscodeAktiv, false);
  assert.match(state.server.version, /^\d+\.\d+\.\d+/);

  // genug Daten für gzip erzeugen
  for (let i = 0; i < 12; i++) assert.equal((await post(s.url, '/api/messungen', messung())).status, 201);
  const gz = await anfrage(s.url, '/api/state', { kopf: { 'Accept-Encoding': 'gzip, deflate, br' } });
  assert.equal(gz.kopf['content-encoding'], 'gzip');
  assert.match(gz.kopf.vary, /Accept-Encoding/i);
  const entpackt = JSON.parse(zlib.gunzipSync(gz.puffer).toString('utf8'));
  assert.equal(entpackt.messungen.length, 12);
  assert.equal(entpackt.rev, 12);
  const ohne = await anfrage(s.url, '/api/state', { kopf: { 'Accept-Encoding': 'gzip;q=0' } });
  assert.equal(ohne.kopf['content-encoding'], undefined);
  assert.deepEqual(ohne.json, entpackt);
});

test('Zeitzone und Version: Option zeitzone landet in den Einstellungen', async (t) => {
  const s = await start(t, { zeitzone: 'Europe/Vienna' });
  assert.equal((await anfrage(s.url, '/api/state')).json.einstellungen.zeitzone, 'Europe/Vienna');
  // die Zeitzone lässt sich nicht über die API ändern
  const r = await put(s.url, '/api/einstellungen', { zeitzone: 'Asia/Tokyo', grenzwert: 23 });
  assert.equal(r.json.einstellungen.zeitzone, 'Europe/Vienna');
  // Umgebungsvariablen gelten, wenn keine Option gesetzt ist
  const s2 = await start(t, { env: { ZEITZONE: 'Europe/Paris' } });
  assert.equal((await anfrage(s2.url, '/api/state')).json.einstellungen.zeitzone, 'Europe/Paris');
});

// ---------------------------------------------------------------------------------------------
// Messungen

test('POST /api/messungen: 201 neu, 200 bei gleicher Kennung, Server rundet und stempelt den Grenzwert', async (t) => {
  const s = await start(t);
  const eingabe = messung({ tpm: 24.26, temp: 171.94, erkennung: 'auto-hold', geraet: 'testo 270 BT', visum: 'MK' });
  const vorher = Date.now();
  const neu = await post(s.url, '/api/messungen', eingabe);
  assert.equal(neu.status, 201);
  assert.equal(neu.json.rev, 1);
  const m = neu.json.messung;
  assert.deepEqual(Object.keys(m), ['id', 'fritteuseId', 'zeit', 'tpm', 'temp', 'grenzwert', 'ueberschritten', 'quelle', 'erkennung', 'geraet', 'visum', 'erstelltAm']);
  assert.equal(m.id, eingabe.id);
  assert.equal(m.zeit, eingabe.zeit);
  assert.equal(m.tpm, 24.3);
  assert.equal(m.temp, 171.9);
  assert.equal(m.grenzwert, 24);
  assert.equal(m.ueberschritten, true);
  assert.equal(m.quelle, 'bluetooth');
  assert.ok(Date.parse(m.erstelltAm) >= vorher - 1000 && Date.parse(m.erstelltAm) <= Date.now() + 1000);

  // gleiche Kennung nochmals (z.B. Wiederholung nach Funkloch): kein Duplikat, kein Fehler
  const nochmal = await post(s.url, '/api/messungen', { ...eingabe, tpm: 5 });
  assert.equal(nochmal.status, 200);
  assert.deepEqual(nochmal.json, { messung: m, rev: 1 });

  // genau auf dem Grenzwert ist nicht überschritten; manuell ohne Temperatur
  const grenze = await post(s.url, '/api/messungen', messung({ tpm: 24, temp: null, quelle: 'manuell', fritteuseId: 'f2' }));
  assert.equal(grenze.status, 201);
  assert.equal(grenze.json.messung.ueberschritten, false);
  assert.equal(grenze.json.messung.temp, null);
  assert.equal(grenze.json.rev, 2);

  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 2);
  assert.deepEqual(state.messungen, [m, grenze.json.messung]);
});

test('POST /api/messungen: ungültige Eingaben → 400, nichts wird gespeichert', async (t) => {
  const s = await start(t);
  const faelle = [
    [{ id: 'kurz' }, /Kennung/],
    [{ id: undefined }, /Kennung/],
    [{ fritteuseId: 'f99' }, /Unbekannte Fritteuse/],
    [{ fritteuseId: undefined }, /Fritteuse/],
    [{ tpm: 40.1 }, /TPM/],
    [{ tpm: -1 }, /TPM/],
    [{ tpm: '18.5' }, /TPM/],
    [{ tpm: null }, /TPM/],
    [{ temp: null }, /Temperatur/],
    [{ temp: 39 }, /Temperatur/],
    [{ temp: 201 }, /Temperatur/],
    [{ quelle: 'excel' }, /Quelle/],
    [{ zeit: 'heute' }, /Zeitpunkt/],
    [{ zeit: '2026-12-01T08:00:00' }, /Zeitpunkt/],
    [{ zeit: jetztIso(11) }, /Zukunft/],
    [{ zeit: '2019-12-31T22:59:00.000Z' }, /2020/],
    [{ visum: 'ABCDEFGHIJKLM' }, /Visum/],
  ];
  for (const [aenderung, muster] of faelle) {
    erwarteFehler(await post(s.url, '/api/messungen', messung(aenderung)), 400, muster);
  }
  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 0);
  assert.deepEqual(state.messungen, []);
});

test('Fehlerhafte Anfragen bringen den Server nicht aus dem Tritt', async (t) => {
  const s = await start(t);
  const json = { 'Content-Type': 'application/json' };
  // falscher oder fehlender Content-Type
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: JSON.stringify(messung()), kopf: { 'Content-Type': 'text/plain' } }), 415);
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: JSON.stringify(messung()) }), 415);
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: 'id=1', kopf: { 'Content-Type': 'application/x-www-form-urlencoded' } }), 415);
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST' }), 415);
  // Content-Type mit Zeichensatz ist in Ordnung
  assert.equal((await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: JSON.stringify(messung()), kopf: { 'Content-Type': 'application/json; charset=utf-8' } })).status, 201);
  // kaputtes oder unpassendes JSON
  for (const roh of ['', '{', '{"id":', 'null', '[]', '"text"', '42', '{"a":1}}', '['.repeat(200000)]) {
    erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh, kopf: json }), 400);
  }
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]), kopf: json }), 400, /JSON/);
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: '{}', kopf: { ...json, 'Content-Encoding': 'gzip' } }), 415);
  // leeres Objekt: Pflichtfelder fehlen
  erwarteFehler(await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: '{}', kopf: json }), 400);
  // unbekannte Adressen und Methoden
  erwarteFehler(await anfrage(s.url, '/api/gibt-es-nicht'), 404);
  erwarteFehler(await anfrage(s.url, '/api'), 404);
  erwarteFehler(await anfrage(s.url, '/api/'), 404);
  erwarteFehler(await anfrage(s.url, '/api/state/'), 404);
  erwarteFehler(await anfrage(s.url, '/api/messungen/a%20b', { methode: 'DELETE' }), 404);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${'x'.repeat(65)}`, { methode: 'DELETE' }), 404);
  const get = await anfrage(s.url, '/api/messungen');
  erwarteFehler(get, 405);
  assert.equal(get.kopf.allow, 'POST');
  const del = await anfrage(s.url, '/api/state', { methode: 'DELETE' });
  erwarteFehler(del, 405);
  assert.equal(del.kopf.allow, 'GET');
  assert.equal((await anfrage(s.url, '/api/messungen/abcdefgh', { methode: 'PUT', json: {} })).kopf.allow, 'PATCH, DELETE');
  const headEvents = await anfrage(s.url, '/api/events', { methode: 'HEAD' }); // HEAD-Antworten haben keinen Body
  assert.equal(headEvents.status, 405);
  assert.equal(headEvents.kopf.allow, 'GET');
  // OPTIONS: keine CORS-Freigabe
  const options = await anfrage(s.url, '/api/messungen', { methode: 'OPTIONS', kopf: { Origin: 'http://fremd.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(options.status, 204);
  assert.equal(options.kopf['access-control-allow-origin'], undefined);
  // HEAD auf GET-Routen
  const head = await anfrage(s.url, '/api/health', { methode: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.puffer.length, 0);

  // roher Unsinn auf der Leitung
  await new Promise((resolve, reject) => {
    const socket = net.connect(s.port, '127.0.0.1', () => socket.write('DAS IST KEIN HTTP\r\n\r\n'));
    let text = '';
    socket.on('data', (teil) => { text += teil; });
    socket.on('close', () => { try { assert.match(text, /^HTTP\/1\.1 400/); resolve(); } catch (e) { reject(e); } });
    socket.on('error', reject);
  });

  // nach alldem läuft der Server normal weiter
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
  assert.equal((await anfrage(s.url, '/api/state')).json.rev, 1);
});

test('Abgebrochene Verbindungen bringen den Server nicht zum Absturz', async (t) => {
  const s = await start(t);
  const roh = (text) => new Promise((resolve) => {
    const socket = net.connect(s.port, '127.0.0.1', () => {
      socket.write(text);
      setTimeout(() => { socket.destroy(); resolve(); }, 30);
    });
    socket.on('error', () => resolve());
  });
  const kopf = `Host: 127.0.0.1:${s.port}\r\nContent-Type: application/json\r\n`;
  // Body angekündigt, aber Verbindung vorher getrennt
  await roh(`POST /api/messungen HTTP/1.1\r\n${kopf}Content-Length: 500\r\n\r\n{"id":"abgebrochen-1",`);
  // Kopfzeilen unvollständig
  await roh('POST /api/messungen HTTP/1.1\r\nHost: x\r\nContent-Len');
  // Antwort wird nicht abgeholt (Export, Zustand, Ereignis-Strom)
  await roh(`GET /api/export.pdf?von=2020-01-01&bis=2030-01-01 HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\n\r\n`);
  await roh(`GET /api/state HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\n\r\n`);
  await roh(`GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\n\r\n`);
  const strom = await oeffneEreignisse(s.url);
  await strom.warteAuf((e) => e.name === 'bereit');
  strom.schliessen();

  // Änderungen werden weiterhin gespeichert und an verbliebene Empfänger verteilt
  const zweiter = await oeffneEreignisse(s.url);
  t.after(() => zweiter.schliessen());
  await zweiter.warteAuf((e) => e.name === 'bereit');
  for (let i = 0; i < 5; i++) assert.equal((await post(s.url, '/api/messungen', messung())).status, 201);
  await zweiter.warteAuf((e) => e.name === 'aenderung' && e.daten.rev === 5);
  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 5);
  assert.ok(!state.messungen.some((m) => m.id === 'abgebrochen-1'), 'halb gesendete Messung wurde nicht gespeichert');
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
});

test('Grössenbegrenzung: 1 MB für normale Anfragen (413)', async (t) => {
  const s = await start(t);
  // angekündigte Länge über der Grenze: Antwort kommt sofort, ohne dass der Body gelesen wird
  const zuGross = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/messungen', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': 1024 * 1024 + 1 } }, (res) => {
      let text = '';
      res.on('data', (teil) => { text += teil; });
      res.on('end', () => { req.destroy(); resolve({ status: res.statusCode, text }); });
    });
    req.on('error', reject);
    req.write('{"id":"');
  });
  assert.equal(zuGross.status, 413);
  assert.match(JSON.parse(zuGross.text).fehler, /zu gross/);

  // ohne Längenangabe (chunked): Abbruch, sobald die Grenze überschritten ist
  const chunked = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/messungen', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' } }, (res) => {
      let text = '';
      res.on('data', (teil) => { text += teil; });
      res.on('end', () => { req.destroy(); resolve({ status: res.statusCode, text }); });
    });
    req.on('error', reject);
    req.write(`{"id":"${'x'.repeat(1024 * 1024 + 10)}`);
  });
  assert.equal(chunked.status, 413);

  // knapp unter der Grenze wird gelesen (und wegen des Inhalts mit 400 abgelehnt)
  erwarteFehler(await post(s.url, '/api/messungen', messung({ visum: 'x'.repeat(1000 * 1000) })), 400, /Visum/);
  assert.equal((await anfrage(s.url, '/api/health')).status, 200);
});

test('PATCH und DELETE /api/messungen/:id', async (t) => {
  const s = await start(t);
  const m = (await post(s.url, '/api/messungen', messung({ tpm: 30 }))).json.messung;

  const geaendert = await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', json: { fritteuseId: 'f3' } });
  assert.equal(geaendert.status, 200);
  assert.equal(geaendert.json.rev, 2);
  assert.equal(geaendert.json.messung.fritteuseId, 'f3');
  assert.match(geaendert.json.messung.geaendertAm, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual({ ...geaendert.json.messung, fritteuseId: 'f1', geaendertAm: undefined }, { ...m, geaendertAm: undefined });

  erwarteFehler(await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', json: { fritteuseId: 'f99' } }), 400, /Unbekannte Fritteuse/);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', json: {} }), 400, /Fritteuse/);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${uuid()}`, { methode: 'PATCH', json: { fritteuseId: 'f1' } }), 404);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', roh: 'fritteuseId=f2' }), 415);

  // Löschen ohne Body und ohne Content-Type
  const geloescht = await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'DELETE' });
  assert.equal(geloescht.status, 200);
  assert.deepEqual(geloescht.json, { ok: true, rev: 3 });
  erwarteFehler(await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'DELETE' }), 404);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${uuid()}`, { methode: 'DELETE' }), 404);
  erwarteFehler(await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', json: { fritteuseId: 'f2' } }), 404);

  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 3);
  assert.deepEqual(state.messungen, []);
  // gelöscht heisst markiert: der Eintrag steht weiterhin in der Datei
  const datei = JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));
  assert.equal(datei.messungen.length, 1);
  assert.equal(datei.messungen[0].geloescht, true);
  // eine gelöschte Kennung wird nicht stillschweigend neu angelegt
  erwarteFehler(await post(s.url, '/api/messungen', messung({ id: m.id })), 410, /gelöscht/);
});

// ---------------------------------------------------------------------------------------------
// Ölwechsel, Einstellungen, Fritteusen

test('POST und DELETE /api/oelwechsel', async (t) => {
  const s = await start(t);
  const eingabe = { id: uuid(), fritteuseId: 'f2', zeit: jetztIso(-3), visum: 'AB', bemerkung: '  Öl komplett ersetzt  ' };
  const neu = await post(s.url, '/api/oelwechsel', eingabe);
  assert.equal(neu.status, 201);
  assert.equal(neu.json.rev, 1);
  const o = neu.json.oelwechsel;
  assert.deepEqual(Object.keys(o), ['id', 'fritteuseId', 'zeit', 'visum', 'bemerkung', 'erstelltAm']);
  assert.equal(o.bemerkung, 'Öl komplett ersetzt');
  assert.equal(o.zeit, eingabe.zeit);

  const nochmal = await post(s.url, '/api/oelwechsel', eingabe);
  assert.equal(nochmal.status, 200);
  assert.deepEqual(nochmal.json, { oelwechsel: o, rev: 1 });

  // ohne Visum und Bemerkung
  const knapp = await post(s.url, '/api/oelwechsel', { id: uuid(), fritteuseId: 'f1', zeit: jetztIso(-2) });
  assert.equal(knapp.status, 201);
  assert.deepEqual(Object.keys(knapp.json.oelwechsel), ['id', 'fritteuseId', 'zeit', 'erstelltAm']);

  erwarteFehler(await post(s.url, '/api/oelwechsel', { ...eingabe, id: uuid(), fritteuseId: 'nix' }), 400, /Unbekannte Fritteuse/);
  erwarteFehler(await post(s.url, '/api/oelwechsel', { ...eingabe, id: 'x' }), 400, /Kennung/);
  erwarteFehler(await post(s.url, '/api/oelwechsel', { ...eingabe, id: uuid(), zeit: jetztIso(60) }), 400, /Zukunft/);
  erwarteFehler(await post(s.url, '/api/oelwechsel', { ...eingabe, id: uuid(), bemerkung: 'x'.repeat(201) }), 400, /Bemerkung/);
  erwarteFehler(await post(s.url, '/api/oelwechsel', { ...eingabe, id: uuid(), visum: 'x'.repeat(13) }), 400, /Visum/);

  assert.equal((await anfrage(s.url, '/api/state')).json.oelwechsel.length, 2);
  const geloescht = await anfrage(s.url, `/api/oelwechsel/${o.id}`, { methode: 'DELETE' });
  assert.deepEqual(geloescht.json, { ok: true, rev: 3 });
  erwarteFehler(await anfrage(s.url, `/api/oelwechsel/${o.id}`, { methode: 'DELETE' }), 404);
  erwarteFehler(await anfrage(s.url, `/api/oelwechsel/${uuid()}`, { methode: 'DELETE' }), 404);
  assert.deepEqual((await anfrage(s.url, '/api/state')).json.oelwechsel.map((x) => x.id), [knapp.json.oelwechsel.id]);
});

test('PUT /api/einstellungen: Teil-Änderungen; ein neuer Grenzwert ändert bestehende Messungen nicht', async (t) => {
  const s = await start(t);
  const alt = (await post(s.url, '/api/messungen', messung({ tpm: 23 }))).json.messung;
  assert.equal(alt.ueberschritten, false);

  const r1 = await put(s.url, '/api/einstellungen', { grenzwert: 22 });
  assert.equal(r1.status, 200);
  assert.equal(r1.json.rev, 2);
  assert.deepEqual(r1.json.einstellungen, { betriebName: '', betriebAdresse: '', grenzwert: 22, zeitzone: 'Europe/Zurich', kanalzuordnung: null });

  const neu = (await post(s.url, '/api/messungen', messung({ tpm: 23 }))).json.messung;
  assert.equal(neu.grenzwert, 22);
  assert.equal(neu.ueberschritten, true);

  const r2 = await put(s.url, '/api/einstellungen', {
    betriebName: '  Restaurant Löwen ', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich',
    kanalzuordnung: { tpm: 'TPM#65', temp: 'Temperature#3', bestaetigt: false, art: 'name' },
  });
  assert.equal(r2.json.rev, 4);
  assert.deepEqual(r2.json.einstellungen, {
    betriebName: 'Restaurant Löwen', betriebAdresse: 'Hauptstrasse 1\n8000 Zürich', grenzwert: 22, zeitzone: 'Europe/Zurich',
    kanalzuordnung: { tpm: 'TPM#65', temp: 'Temperature#3', bestaetigt: false, art: 'name' },
  });
  const r3 = await put(s.url, '/api/einstellungen', { kanalzuordnung: { tpm: 'TPM#65', temp: 'Temperature#3', bestaetigt: true } });
  assert.deepEqual(r3.json.einstellungen.kanalzuordnung, { tpm: 'TPM#65', temp: 'Temperature#3', bestaetigt: true });
  const r4 = await put(s.url, '/api/einstellungen', { kanalzuordnung: null });
  assert.equal(r4.json.einstellungen.kanalzuordnung, null);
  assert.equal(r4.json.rev, 6);

  for (const [eingabe, muster] of [
    [{}, /Keine Änderung/],
    [{ grenzwert: 0 }, /Grenzwert/],
    [{ grenzwert: 41 }, /Grenzwert/],
    [{ grenzwert: 'hoch' }, /Grenzwert/],
    [{ betriebName: 'x'.repeat(101) }, /Name/],
    [{ betriebAdresse: 12 }, /Adresse/],
    [{ kanalzuordnung: { tpm: 'x', temp: 'x' } }, /unterschiedliche/],
    [{ kanalzuordnung: [] }, /Kanalzuordnung/],
  ]) {
    erwarteFehler(await put(s.url, '/api/einstellungen', eingabe), 400, muster);
  }

  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 6);
  assert.deepEqual(state.messungen[0], alt, 'alte Messung behält Grenzwert 24 und «nicht überschritten»');
  assert.equal(state.einstellungen.grenzwert, 22);
});

test('PUT /api/fritteusen: Reihenfolge, neue Fritteusen, Entfernen und Deaktivieren', async (t) => {
  const s = await start(t);
  await post(s.url, '/api/messungen', messung({ fritteuseId: 'f1' }));

  const r = await put(s.url, '/api/fritteusen', { fritteusen: [{ id: 'f3', name: 'Fisch' }, { id: 'f2', name: 'Pommes' }, { name: 'Neu' }] });
  assert.equal(r.status, 200);
  assert.equal(r.json.rev, 2);
  const liste = r.json.fritteusen;
  assert.deepEqual(liste.map((f) => [f.name, f.reihenfolge, f.aktiv]), [['Fisch', 1, true], ['Pommes', 2, true], ['Neu', 3, true], ['Fritteuse 1', 4, false]]);
  assert.deepEqual(liste.map((f) => f.id).filter((id) => ['f1', 'f2', 'f3'].includes(id)), ['f3', 'f2', 'f1']);
  assert.deepEqual((await anfrage(s.url, '/api/state')).json.fritteusen, liste);

  // auf die neue Fritteuse kann gemessen werden, auf die deaktivierte weiterhin auch (verspätete Messung vom Handy)
  assert.equal((await post(s.url, '/api/messungen', messung({ fritteuseId: liste[2].id }))).status, 201);
  assert.equal((await post(s.url, '/api/messungen', messung({ fritteuseId: 'f1' }))).status, 201);

  for (const [eingabe, muster] of [
    [{ fritteusen: [] }, /Mindestens/],
    [{ fritteusen: [{ id: 'f2', name: '' }] }, /Name/],
    [{ fritteusen: [{ id: 'f2', name: 'x'.repeat(41) }] }, /Name/],
    [{ fritteusen: [{ id: 'f2', name: 'A', aktiv: false }, { id: 'f3', name: 'B', aktiv: false }, { id: liste[2].id, name: 'C', aktiv: false }] }, /aktiv/],
    [{ fritteusen: [{ id: 'f2', name: 'A' }, { id: 'f2', name: 'B' }] }, /doppelt/],
    [{ fritteusen: Array.from({ length: 21 }, (_, i) => ({ name: `F ${i}` })) }, /Höchstens 20/],
    [{ liste: [] }, /Liste/],
  ]) {
    erwarteFehler(await put(s.url, '/api/fritteusen', eingabe), 400, muster);
  }
  assert.equal((await anfrage(s.url, '/api/state')).json.rev, 4);
});

// ---------------------------------------------------------------------------------------------
// Echtzeit (SSE)

test('GET /api/events: bereit beim Verbinden, eine Änderung pro Mutation mit fortlaufender rev', async (t) => {
  const s = await start(t);
  await post(s.url, '/api/messungen', messung());
  const strom = await oeffneEreignisse(s.url);
  t.after(() => strom.schliessen());
  const zweiter = await oeffneEreignisse(s.url); // zweites Handy
  t.after(() => zweiter.schliessen());

  assert.equal(strom.status, 200);
  assert.match(strom.kopf['content-type'], /^text\/event-stream/);
  assert.equal(strom.kopf['cache-control'], 'no-cache, no-transform');
  assert.equal(strom.kopf['x-accel-buffering'], 'no');
  erwarteSicherheitsKopfzeilen(strom);
  const bereit = await strom.warteAuf((e) => e.name === 'bereit');
  assert.deepEqual(bereit.daten, { rev: 1 });
  await zweiter.warteAuf((e) => e.name === 'bereit');

  const m = (await post(s.url, '/api/messungen', messung({ tpm: 27.5, fritteuseId: 'f2' }))).json.messung;
  const o = (await post(s.url, '/api/oelwechsel', { id: uuid(), fritteuseId: 'f2', zeit: jetztIso() })).json.oelwechsel;
  const patch = (await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'PATCH', json: { fritteuseId: 'f3' } })).json.messung;
  const einstellungen = (await put(s.url, '/api/einstellungen', { grenzwert: 25 })).json.einstellungen;
  const fritteusen = (await put(s.url, '/api/fritteusen', { fritteusen: [{ id: 'f1', name: 'Eins' }, { id: 'f2', name: 'Zwei' }, { id: 'f3', name: 'Drei' }] })).json.fritteusen;
  await anfrage(s.url, `/api/oelwechsel/${o.id}`, { methode: 'DELETE' });
  await anfrage(s.url, `/api/messungen/${m.id}`, { methode: 'DELETE' });
  // Wiederholung mit bekannter Kennung und abgelehnte Anfragen erzeugen KEIN Ereignis
  await post(s.url, '/api/oelwechsel', { id: o.id, fritteuseId: 'f2', zeit: jetztIso() });
  await post(s.url, '/api/messungen', messung({ tpm: 99 }));
  await put(s.url, '/api/einstellungen', { grenzwert: 24 });

  for (const empfaenger of [strom, zweiter]) {
    await empfaenger.warteAuf((e) => e.name === 'aenderung' && e.daten.rev === 9);
    const aenderungen = empfaenger.ereignisse.filter((e) => e.name === 'aenderung').map((e) => e.daten);
    assert.deepEqual(aenderungen, [
      { rev: 2, typ: 'messung', aktion: 'upsert', daten: m },
      { rev: 3, typ: 'oelwechsel', aktion: 'upsert', daten: o },
      { rev: 4, typ: 'messung', aktion: 'upsert', daten: patch },
      { rev: 5, typ: 'einstellungen', aktion: 'upsert', daten: einstellungen },
      { rev: 6, typ: 'fritteusen', aktion: 'upsert', daten: fritteusen },
      { rev: 7, typ: 'oelwechsel', aktion: 'loeschen', daten: { id: o.id } },
      { rev: 8, typ: 'messung', aktion: 'loeschen', daten: { id: m.id } },
      { rev: 9, typ: 'einstellungen', aktion: 'upsert', daten: { ...einstellungen, grenzwert: 24 } },
    ]);
  }
  assert.equal((await anfrage(s.url, '/api/state')).json.rev, 9);

  // beim Herunterfahren beendet der Server die Ströme
  const ende = strom.warteAufEnde();
  await s.schliessen();
  await ende;
});

test('GET /api/events: regelmässiger Ping-Kommentar', async (t) => {
  const s = await start(t, { pingMs: 40 });
  const strom = await oeffneEreignisse(s.url);
  t.after(() => strom.schliessen());
  const ping = await strom.warteAuf((e) => e.kommentar !== null && e.name === null);
  assert.equal(ping.kommentar, ': ping');
  assert.match(strom.roh, /\n: ping\n\n/);
});

// ---------------------------------------------------------------------------------------------
// Zugangsschutz

const cookieAus = (antwort) => {
  const kopf = antwort.kopf['set-cookie'];
  assert.ok(Array.isArray(kopf) && kopf.length === 1, 'genau ein Set-Cookie erwartet');
  return kopf[0];
};
const cookieWert = (setCookie) => setCookie.split(';')[0];

test('Zugangscode aktiv: ohne Sitzung 401 auf allen geschützten Routen, offene Routen bleiben offen', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026' });
  assert.deepEqual((await anfrage(s.url, '/api/session')).json, { angemeldet: false, zugangscodeNoetig: true });
  assert.deepEqual((await anfrage(s.url, '/api/health')).json, { ok: true });
  assert.deepEqual((await anfrage(s.url, '/api/logout', { methode: 'POST' })).json, { ok: true });

  const geschuetzt = [
    ['GET', '/api/state'], ['GET', '/api/events'], ['GET', '/api/backup'],
    ['GET', '/api/export.xlsx?von=2026-01-01&bis=2026-01-31'], ['GET', '/api/export.pdf?von=2026-01-01&bis=2026-01-31'],
    ['POST', '/api/messungen', messung()], ['PATCH', '/api/messungen/abcdefgh', { fritteuseId: 'f1' }], ['DELETE', '/api/messungen/abcdefgh'],
    ['POST', '/api/oelwechsel', { id: uuid(), fritteuseId: 'f1', zeit: jetztIso() }], ['DELETE', '/api/oelwechsel/abcdefgh'],
    ['PUT', '/api/einstellungen', { grenzwert: 5 }], ['PUT', '/api/fritteusen', { fritteusen: [{ name: 'X' }] }],
    ['POST', '/api/restore', { version: 1 }], ['GET', '/api/unbekannt'],
  ];
  for (const [methode, pfad, json] of geschuetzt) {
    const antwort = await anfrage(s.url, pfad, { methode, json });
    assert.equal(antwort.status, 401, `${methode} ${pfad}`);
    assert.deepEqual(antwort.json, { fehler: 'Nicht angemeldet' });
    erwarteSicherheitsKopfzeilen(antwort);
  }
  // ungültige Cookies helfen nicht
  for (const cookie of ['fk_sitzung=', 'fk_sitzung=abc', `fk_sitzung=${'0'.repeat(64)}`, `anderes=${'a'.repeat(64)}`]) {
    assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 401);
  }
  // die App selbst (statische Dateien) lädt ohne Anmeldung, damit der Anmelde-Dialog erscheinen kann
  assert.equal((await anfrage(s.url, '/js/shared/zeit.js')).status, 200);
  // nichts wurde gespeichert
  const datei = JSON.parse(await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));
  assert.equal(datei.rev, 0);
});

test('Anmelden: Cookie-Eigenschaften, Zugriff mit Sitzung, Abmelden', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026' });

  erwarteFehler(await post(s.url, '/api/login', { code: 'falsch' }), 401, /falsch/);
  erwarteFehler(await post(s.url, '/api/login', {}), 400);
  erwarteFehler(await post(s.url, '/api/login', { code: 12345 }), 400);
  erwarteFehler(await anfrage(s.url, '/api/login', { methode: 'POST', roh: 'code=Fritten-2026', kopf: { 'Content-Type': 'application/x-www-form-urlencoded' } }), 415);

  const login = await post(s.url, '/api/login', { code: ' Fritten-2026 ' }); // Leerzeichen am Rand stören nicht
  assert.equal(login.status, 200);
  assert.deepEqual(login.json, { ok: true });
  const setCookie = cookieAus(login);
  assert.match(setCookie, /^fk_sitzung=[0-9a-f]{64}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=15552000$/);
  const cookie = cookieWert(setCookie);

  // über HTTPS (hinter dem Proxy) zusätzlich Secure
  const https = await post(s.url, '/api/login', { code: 'Fritten-2026' }, { 'X-Forwarded-Proto': 'https' });
  assert.match(cookieAus(https), /; Max-Age=15552000; Secure$/);
  assert.match(https.kopf['strict-transport-security'], /max-age=\d+/);

  assert.deepEqual((await anfrage(s.url, '/api/session', { kopf: { Cookie: cookie } })).json, { angemeldet: true, zugangscodeNoetig: true });
  const state = await anfrage(s.url, '/api/state', { kopf: { Cookie: `anderes=1; ${cookie}; noch=eins` } });
  assert.equal(state.status, 200);
  assert.equal(state.json.server.zugangscodeAktiv, true);
  assert.equal((await post(s.url, '/api/messungen', messung(), { Cookie: cookie })).status, 201);

  // der Server speichert nur den Hash des Tokens
  const token = cookie.split('=')[1];
  const sitzungen = await fs.readFile(path.join(s.dataDir, 'sitzungen.json'), 'utf8');
  assert.ok(!sitzungen.includes(token));
  assert.ok(sitzungen.includes(crypto.createHash('sha256').update(token).digest('hex')));
  assert.ok(!sitzungen.includes('Fritten-2026'));

  // Ereignis-Strom mit Sitzung; Abmelden beendet ihn
  const strom = await oeffneEreignisse(s.url, { Cookie: cookie });
  t.after(() => strom.schliessen());
  assert.equal(strom.status, 200);
  await strom.warteAuf((e) => e.name === 'bereit');
  const ende = strom.warteAufEnde();

  const logout = await anfrage(s.url, '/api/logout', { methode: 'POST', kopf: { Cookie: cookie } });
  assert.deepEqual(logout.json, { ok: true });
  assert.match(cookieAus(logout), /^fk_sitzung=; HttpOnly; SameSite=Lax; Path=\/; Max-Age=0$/);
  await ende;
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 401);
  assert.deepEqual((await anfrage(s.url, '/api/session', { kopf: { Cookie: cookie } })).json, { angemeldet: false, zugangscodeNoetig: true });
  // die zweite Sitzung (anderes Handy) bleibt gültig
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookieWert(cookieAus(https)) } })).status, 200);
});

test('Sitzungen überleben einen Neustart; ein geänderter Zugangscode macht sie ungültig', async (t) => {
  const dataDir = await tempOrdner(t);
  let s = await start(t, { dataDir, zugangscode: 'Fritten-2026' });
  const cookie = cookieWert(cookieAus(await post(s.url, '/api/login', { code: 'Fritten-2026' })));
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 200);
  await s.schliessen();

  s = await start(t, { dataDir, zugangscode: 'Fritten-2026' });
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 200);
  await s.schliessen();

  s = await start(t, { dataDir, zugangscode: 'Neuer-Code-2027' });
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Cookie: cookie } })).status, 401);
  erwarteFehler(await post(s.url, '/api/login', { code: 'Fritten-2026' }), 401);
  assert.equal((await post(s.url, '/api/login', { code: 'Neuer-Code-2027' })).status, 200);
  await s.schliessen();

  // Zugangscode aus der Umgebungsvariable
  s = await start(t, { dataDir, zugangscode: undefined, env: { ZUGANGSCODE: 'Neuer-Code-2027' } });
  assert.deepEqual((await anfrage(s.url, '/api/session')).json, { angemeldet: false, zugangscodeNoetig: true });
});

test('Anmelde-Bremse: nach 10 Fehlversuchen 429 – pro Adresse', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026', trustProxy: true });
  const von = (adresse) => ({ 'X-Forwarded-For': `${adresse}, 10.0.0.1` });

  for (let i = 0; i < 10; i++) {
    erwarteFehler(await post(s.url, '/api/login', { code: `falsch-${i}` }, von('203.0.113.7')), 401);
  }
  const gesperrt = await post(s.url, '/api/login', { code: 'falsch' }, von('203.0.113.7'));
  erwarteFehler(gesperrt, 429, /Zu viele/);
  assert.ok(Number(gesperrt.kopf['retry-after']) > 0 && Number(gesperrt.kopf['retry-after']) <= 900);
  // auch der richtige Code wird in der Sperrzeit nicht angenommen
  erwarteFehler(await post(s.url, '/api/login', { code: 'Fritten-2026' }, von('203.0.113.7')), 429);
  // eine andere Adresse ist nicht betroffen
  assert.equal((await post(s.url, '/api/login', { code: 'Fritten-2026' }, von('203.0.113.8'))).status, 200);
  // ungültige Anfragen (kein Code) zählen nicht als Fehlversuch
  for (let i = 0; i < 12; i++) erwarteFehler(await post(s.url, '/api/login', {}, von('203.0.113.9')), 400);
  assert.equal((await post(s.url, '/api/login', { code: 'Fritten-2026' }, von('203.0.113.9'))).status, 200);
  // ein Erfolg setzt den Zähler der Adresse zurück
  for (let i = 0; i < 9; i++) await post(s.url, '/api/login', { code: 'falsch' }, von('203.0.113.10'));
  assert.equal((await post(s.url, '/api/login', { code: 'Fritten-2026' }, von('203.0.113.10'))).status, 200);
  for (let i = 0; i < 9; i++) erwarteFehler(await post(s.url, '/api/login', { code: 'falsch' }, von('203.0.113.10')), 401);
});

test('Anmelde-Bremse: gleichzeitige Versuche umgehen die Sperre nicht', async (t) => {
  const s = await start(t, { zugangscode: 'Fritten-2026' });
  const antworten = await Promise.all(Array.from({ length: 40 }, (_, i) => post(s.url, '/api/login', { code: `falsch-${i}` })));
  const status = antworten.map((a) => a.status);
  assert.equal(status.filter((x) => x === 401).length, 10, 'genau 10 Versuche werden geprüft');
  assert.equal(status.filter((x) => x === 429).length, 30);
  erwarteFehler(await post(s.url, '/api/login', { code: 'Fritten-2026' }), 429, /Minute/);
});

test('Anmelde-Bremse: X-Forwarded-For zählt nur hinter einem vertrauten Proxy', async (t) => {
  // ohne TRUST_PROXY: alle Anfragen kommen von 127.0.0.1, gefälschte Kopfzeilen helfen nicht
  const s = await start(t, { zugangscode: 'Fritten-2026' });
  for (let i = 0; i < 10; i++) {
    erwarteFehler(await post(s.url, '/api/login', { code: 'falsch' }, { 'X-Forwarded-For': `198.51.100.${i}` }), 401);
  }
  erwarteFehler(await post(s.url, '/api/login', { code: 'Fritten-2026' }, { 'X-Forwarded-For': '198.51.100.99' }), 429);

  // TRUST_PROXY=1 bzw. eine RAILWAY_*-Variable schalten das Vertrauen ein
  for (const env of [{ TRUST_PROXY: '1' }, { RAILWAY_ENVIRONMENT: 'production' }]) {
    const p = await start(t, { zugangscode: 'Fritten-2026', env });
    for (let i = 0; i < 10; i++) {
      erwarteFehler(await post(p.url, '/api/login', { code: 'falsch' }, { 'X-Forwarded-For': '198.51.100.1' }), 401);
    }
    erwarteFehler(await post(p.url, '/api/login', { code: 'Fritten-2026' }, { 'X-Forwarded-For': '198.51.100.1' }), 429);
    assert.equal((await post(p.url, '/api/login', { code: 'Fritten-2026' }, { 'X-Forwarded-For': '198.51.100.2' })).status, 200);
  }
});

test('Herkunftsprüfung: Änderungen mit fremdem Origin werden abgelehnt', async (t) => {
  const s = await start(t);
  const host = `127.0.0.1:${s.port}`;

  erwarteFehler(await post(s.url, '/api/messungen', messung(), { Origin: 'https://boese.example' }), 403, /Herkunft/);
  erwarteFehler(await post(s.url, '/api/messungen', messung(), { Origin: 'null' }), 403);
  erwarteFehler(await post(s.url, '/api/messungen', messung(), { Origin: `http://127.0.0.1:${s.port + 1}` }), 403);
  erwarteFehler(await put(s.url, '/api/einstellungen', { grenzwert: 30 }, { Origin: 'http://localhost' }), 403);
  erwarteFehler(await anfrage(s.url, '/api/messungen/abcdefgh', { methode: 'DELETE', kopf: { Origin: 'https://boese.example' } }), 403);
  erwarteFehler(await post(s.url, '/api/login', { code: 'x' }, { Origin: 'https://boese.example' }), 403);
  erwarteFehler(await anfrage(s.url, '/api/logout', { methode: 'POST', kopf: { Origin: 'https://boese.example' } }), 403);
  assert.equal((await anfrage(s.url, '/api/state')).json.rev, 0);

  // gleicher Host (so sendet es der Browser) und Anfragen ohne Origin sind erlaubt
  assert.equal((await post(s.url, '/api/messungen', messung(), { Origin: `http://${host}` })).status, 201);
  assert.equal((await post(s.url, '/api/messungen', messung(), { Origin: `HTTP://${host}` })).status, 201);
  assert.equal((await post(s.url, '/api/messungen', messung())).status, 201);
  // Lesen ist nicht betroffen
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { Origin: 'https://boese.example' } })).status, 200);

  // hinter einem Proxy: öffentlicher Hostname im Host-Header, https im Origin
  const oeffentlich = { Host: 'frittieroel.example.ch', Origin: 'https://frittieroel.example.ch' };
  assert.equal((await post(s.url, '/api/messungen', messung(), oeffentlich)).status, 201);
  erwarteFehler(await post(s.url, '/api/messungen', messung(), { ...oeffentlich, Origin: 'https://frittieroel.example.ch.boese.example' }), 403);
});

// ---------------------------------------------------------------------------------------------
// Statische Dateien und Sicherheits-Kopfzeilen

async function baueTestApp(t) {
  const wurzel = await tempOrdner(t, 'fk-public-');
  const publicDir = path.join(wurzel, 'public');
  await fs.mkdir(path.join(publicDir, 'js'), { recursive: true });
  await fs.mkdir(path.join(publicDir, 'css'), { recursive: true });
  await fs.mkdir(path.join(publicDir, 'icons'), { recursive: true });
  const html = `<!doctype html><html lang="de-CH"><title>Frittieröl-Kontrolle</title>${'<p>Inhalt</p>'.repeat(200)}</html>`;
  await fs.writeFile(path.join(publicDir, 'index.html'), html);
  await fs.writeFile(path.join(publicDir, 'js', 'app.js'), `export const x = 1; // ${'x'.repeat(1000)}\n`);
  await fs.writeFile(path.join(publicDir, 'css', 'app.css'), `body { margin: 0; } /* ${'x'.repeat(1000)} */\n`);
  await fs.writeFile(path.join(publicDir, 'sw.js'), 'self.addEventListener("install", () => {});\n');
  await fs.writeFile(path.join(publicDir, 'manifest.webmanifest'), '{"name":"Frittieröl-Kontrolle"}');
  await fs.writeFile(path.join(publicDir, 'icons', 'icon-192.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
  await fs.writeFile(path.join(publicDir, 'icons', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await fs.writeFile(path.join(publicDir, '.geheim'), 'versteckt');
  await fs.writeFile(path.join(wurzel, 'ausserhalb.txt'), 'nicht ausliefern');
  // Symbolischer Link nach aussen (unter Windows ohne Sonderrechte nicht möglich → dann ohne diesen Fall)
  await fs.symlink(path.join(wurzel, 'ausserhalb.txt'), path.join(publicDir, 'link.txt')).catch(() => {});
  return { publicDir, html };
}

test('Statische Dateien: MIME-Typen, ETag/304, gzip, Cache-Regeln', async (t) => {
  const { publicDir, html } = await baueTestApp(t);
  const s = await start(t, { publicDir });

  const start1 = await anfrage(s.url, '/');
  assert.equal(start1.status, 200);
  assert.equal(start1.kopf['content-type'], 'text/html; charset=utf-8');
  assert.equal(start1.kopf['cache-control'], 'no-cache');
  assert.equal(start1.text, html);
  assert.ok(start1.kopf.etag);
  erwarteSicherheitsKopfzeilen(start1);
  assert.equal((await anfrage(s.url, '/index.html')).text, html);
  assert.equal((await anfrage(s.url, '/?simulator=1')).text, html);

  const erwartet = [
    ['/js/app.js', 'text/javascript; charset=utf-8', 'no-cache'],
    ['/css/app.css', 'text/css; charset=utf-8', 'no-cache'],
    ['/sw.js', 'text/javascript; charset=utf-8', 'no-cache'],
    ['/manifest.webmanifest', 'application/manifest+json; charset=utf-8', 'no-cache'],
    ['/icons/icon-192.png', 'image/png', 'public, max-age=2592000'],
    ['/icons/icon.svg', 'image/svg+xml', 'public, max-age=2592000'],
  ];
  for (const [pfad, typ, cache] of erwartet) {
    const antwort = await anfrage(s.url, pfad);
    assert.equal(antwort.status, 200, pfad);
    assert.equal(antwort.kopf['content-type'], typ, pfad);
    assert.equal(antwort.kopf['cache-control'], cache, pfad);
    erwarteSicherheitsKopfzeilen(antwort);
  }

  // ETag → 304 ohne Inhalt
  const bedingt = await anfrage(s.url, '/', { kopf: { 'If-None-Match': start1.kopf.etag } });
  assert.equal(bedingt.status, 304);
  assert.equal(bedingt.puffer.length, 0);
  assert.equal(bedingt.kopf.etag, start1.kopf.etag);
  assert.equal(bedingt.kopf['cache-control'], 'no-cache');
  assert.equal((await anfrage(s.url, '/', { kopf: { 'If-None-Match': '"anderes"' } })).status, 200);
  // geänderte Datei → neues ETag, neuer Inhalt (Updates kommen an)
  await fs.writeFile(path.join(publicDir, 'index.html'), `${html}<!-- neu -->`);
  const neu = await anfrage(s.url, '/', { kopf: { 'If-None-Match': start1.kopf.etag } });
  assert.equal(neu.status, 200);
  assert.notEqual(neu.kopf.etag, start1.kopf.etag);
  assert.match(neu.text, /<!-- neu -->$/);

  // gzip für Text, nicht für Bilder
  const gz = await anfrage(s.url, '/js/app.js', { kopf: { 'Accept-Encoding': 'br, gzip' } });
  assert.equal(gz.kopf['content-encoding'], 'gzip');
  assert.match(gz.kopf.vary, /Accept-Encoding/i);
  assert.match(zlib.gunzipSync(gz.puffer).toString('utf8'), /^export const x = 1;/);
  assert.ok(gz.puffer.length < 500);
  assert.equal((await anfrage(s.url, '/icons/icon-192.png', { kopf: { 'Accept-Encoding': 'gzip' } })).kopf['content-encoding'], undefined);
  assert.equal((await anfrage(s.url, '/js/app.js')).kopf['content-encoding'], undefined);

  // HEAD
  const head = await anfrage(s.url, '/js/app.js', { methode: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.puffer.length, 0);
  assert.ok(Number(head.kopf['content-length']) > 1000);
});

test('Statische Dateien: unbekannte Pfade 404, kein Ausbruch aus public/, nur GET/HEAD', async (t) => {
  const { publicDir } = await baueTestApp(t);
  const s = await start(t, { publicDir });
  const nichtDa = [
    '/gibt-es-nicht', '/gibt-es-nicht.html', '/js', '/js/', '/icons/', '/index.html/', '/heute',
    '/../ausserhalb.txt', '/..%2fausserhalb.txt', '/%2e%2e/ausserhalb.txt', '/js/../../ausserhalb.txt', '/js/..%2f..%2fausserhalb.txt',
    '/..\\ausserhalb.txt', '/%5c..%5causserhalb.txt', '//ausserhalb.txt', '/.geheim', '/%2egeheim', '/js/%00', '/index.html%00.png',
    '/%E0%A4%A', '/link.txt', `/${'a/'.repeat(2000)}`, '/index.html.', '/index.html%20', '/index.html::$DATA', '/C:/Windows/win.ini',
    '/../../../../etc/passwd', '/%2e%2e/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2f..%2f..%2fetc%2fpasswd',
  ];
  for (const pfad of nichtDa) {
    const antwort = await anfrage(s.url, pfad);
    assert.equal(antwort.status, 404, pfad);
    assert.ok(!antwort.text.includes('nicht ausliefern') && !antwort.text.includes('versteckt') && !antwort.text.includes('root:'), pfad);
    erwarteSicherheitsKopfzeilen(antwort);
  }
  // Datendateien des Servers sind über HTTP nicht erreichbar
  for (const pfad of ['/daten.json', '/data/daten.json', '/sitzungen.json', '/server/server.js', '/package.json']) {
    assert.equal((await anfrage(s.url, pfad)).status, 404, pfad);
  }
  for (const methode of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const antwort = await anfrage(s.url, '/index.html', { methode });
    assert.equal(antwort.status, 405, methode);
    assert.equal(antwort.kopf.allow, 'GET, HEAD');
  }
  assert.equal((await anfrage(s.url, '/')).status, 200);
});

test('Statische Dateien: das echte public/-Verzeichnis wird ausgeliefert', async (t) => {
  const s = await start(t);
  const zeit = await anfrage(s.url, '/js/shared/zeit.js');
  assert.equal(zeit.status, 200);
  assert.equal(zeit.kopf['content-type'], 'text/javascript; charset=utf-8');
  assert.equal(zeit.kopf['cache-control'], 'no-cache');
  assert.match(zeit.text, /export function tagKey/);
  assert.equal((await anfrage(s.url, '/js/ble/testo-protokoll.js')).status, 200);
});

test('Sicherheits-Kopfzeilen auf jeder Antwort', async (t) => {
  const s = await start(t);
  const antworten = [
    await anfrage(s.url, '/api/health'),
    await anfrage(s.url, '/api/state'),
    await anfrage(s.url, '/api/gibt-es-nicht'),
    await anfrage(s.url, '/gibt-es-nicht'),
    await post(s.url, '/api/messungen', messung()),
    await post(s.url, '/api/messungen', { kaputt: true }),
    await anfrage(s.url, '/api/messungen', { methode: 'POST', roh: '{', kopf: { 'Content-Type': 'application/json' } }),
    await anfrage(s.url, '/api/export.pdf?von=2026-01-01&bis=2026-01-02'),
    await anfrage(s.url, '/api/export.xlsx?von=2026-01-01&bis=2026-01-02'),
    await anfrage(s.url, '/api/export.pdf'),
    await anfrage(s.url, '/api/backup'),
    await anfrage(s.url, '/api/state', { methode: 'DELETE' }),
    await anfrage(s.url, '/js/shared/zeit.js'),
    await anfrage(s.url, '/', { methode: 'POST' }),
  ];
  for (const antwort of antworten) {
    erwarteSicherheitsKopfzeilen(antwort);
    assert.equal(antwort.kopf['x-frame-options'], 'DENY');
    assert.equal(antwort.kopf['access-control-allow-origin'], undefined);
    assert.equal(antwort.kopf['strict-transport-security'], undefined, 'HSTS nur über HTTPS');
  }
});

// ---------------------------------------------------------------------------------------------
// Export, Backup, Wiederherstellung über HTTP

test('Export über HTTP: Dateityp, Dateiname und Prüfung des Zeitraums', async (t) => {
  const s = await start(t);
  await put(s.url, '/api/einstellungen', { betriebName: 'Restaurant Löwen' });
  await post(s.url, '/api/messungen', messung({ tpm: 26 }));
  await post(s.url, '/api/oelwechsel', { id: uuid(), fritteuseId: 'f1', zeit: jetztIso() });
  const heute = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date());

  const xlsx = await anfrage(s.url, `/api/export.xlsx?von=2020-01-01&bis=${heute}`);
  assert.equal(xlsx.status, 200);
  assert.equal(xlsx.kopf['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(xlsx.kopf['content-disposition'], `attachment; filename="Frittieroel-Kontrolle_2020-01-01_${heute}.xlsx"`);
  assert.equal(xlsx.kopf['cache-control'], 'no-store');
  assert.equal(Number(xlsx.kopf['content-length']), xlsx.puffer.length);
  assert.equal(xlsx.puffer.subarray(0, 2).toString('latin1'), 'PK'); // ZIP-Container

  const pdf = await anfrage(s.url, `/api/export.pdf?von=${heute}&bis=${heute}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.kopf['content-type'], 'application/pdf');
  assert.equal(pdf.kopf['content-disposition'], `attachment; filename="Frittieroel-Kontrolle_${heute}_${heute}.pdf"`);
  assert.equal(pdf.puffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(pdf.puffer.subarray(-32).toString('latin1'), /%%EOF\s*$/);

  for (const endung of ['xlsx', 'pdf']) {
    for (const [abfrage, muster] of [
      ['', /JJJJ-MM-TT/],
      ['?von=2026-01-01', /JJJJ-MM-TT/],
      ['?bis=2026-01-01', /JJJJ-MM-TT/],
      ['?von=01.12.2026&bis=31.12.2026', /JJJJ-MM-TT/],
      ['?von=2026-02-30&bis=2026-03-01', /JJJJ-MM-TT/],
      ['?von=2026-1-1&bis=2026-1-2', /JJJJ-MM-TT/],
      ['?von=2026-12-02&bis=2026-12-01', /nicht nach/],
      ['?von=2015-01-01&bis=2026-12-01', /3700 Tage/],
    ]) {
      erwarteFehler(await anfrage(s.url, `/api/export.${endung}${abfrage}`), 400, muster);
    }
    // genau 3700 Tage sind erlaubt
    assert.equal((await anfrage(s.url, `/api/export.${endung}?von=2020-01-01&bis=2030-02-16`)).status, 200);
  }
});

test('Backup herunterladen und wiederherstellen', async (t) => {
  const s = await start(t);
  await put(s.url, '/api/einstellungen', { betriebName: 'Original', grenzwert: 23 });
  const m = (await post(s.url, '/api/messungen', messung({ tpm: 25 }))).json.messung;
  const weg = (await post(s.url, '/api/messungen', messung({ tpm: 11 }))).json.messung;
  await anfrage(s.url, `/api/messungen/${weg.id}`, { methode: 'DELETE' });
  const o = (await post(s.url, '/api/oelwechsel', { id: uuid(), fritteuseId: 'f1', zeit: jetztIso(), bemerkung: 'neu' })).json.oelwechsel;

  const backup = await anfrage(s.url, '/api/backup');
  assert.equal(backup.status, 200);
  assert.match(backup.kopf['content-type'], /^application\/json/);
  assert.match(backup.kopf['content-disposition'], /^attachment; filename="frittieroel-backup-\d{4}-\d{2}-\d{2}\.json"$/);
  const inhalt = backup.json;
  assert.deepEqual(Object.keys(inhalt), ['version', 'rev', 'einstellungen', 'fritteusen', 'messungen', 'oelwechsel']);
  assert.equal(inhalt.version, 1);
  assert.equal(inhalt.rev, 5);
  assert.equal(inhalt.messungen.length, 2, 'das Backup enthält auch gelöschte Einträge');
  assert.equal(backup.text, await fs.readFile(path.join(s.dataDir, 'daten.json'), 'utf8'));

  // weiterarbeiten, dann zurück zum Backup
  await post(s.url, '/api/messungen', messung({ fritteuseId: 'f3' }));
  await put(s.url, '/api/einstellungen', { betriebName: 'Geändert' });
  const strom = await oeffneEreignisse(s.url);
  t.after(() => strom.schliessen());
  await strom.warteAuf((e) => e.name === 'bereit');

  // ungültige Backups ändern nichts
  erwarteFehler(await post(s.url, '/api/restore', { version: 1 }), 400, /Backup/);
  erwarteFehler(await post(s.url, '/api/restore', { ...inhalt, messungen: [{ id: 'x' }] }), 400, /Messung 1/);
  erwarteFehler(await anfrage(s.url, '/api/restore', { methode: 'POST', roh: backup.text, kopf: { 'Content-Type': 'text/plain' } }), 415);
  assert.equal((await anfrage(s.url, '/api/state')).json.einstellungen.betriebName, 'Geändert');

  const restore = await anfrage(s.url, '/api/restore', { methode: 'POST', roh: backup.text, kopf: { 'Content-Type': 'application/json' } });
  assert.equal(restore.status, 200);
  assert.deepEqual(restore.json, { ok: true, rev: 8 });
  const ereignis = await strom.warteAuf((e) => e.name === 'aenderung');
  assert.deepEqual(ereignis.daten, { rev: 8, typ: 'alles', aktion: 'neu-laden', daten: null });

  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 8);
  assert.equal(state.einstellungen.betriebName, 'Original');
  assert.equal(state.einstellungen.grenzwert, 23);
  assert.deepEqual(state.messungen, [m]);
  assert.deepEqual(state.oelwechsel, [o]);

  // die Daten von vor der Wiederherstellung liegen im Backup-Ordner
  const kopien = (await fs.readdir(path.join(s.dataDir, 'backups'))).filter((n) => n.startsWith('vor-wiederherstellung-'));
  assert.equal(kopien.length, 1);
  const kopie = JSON.parse(await fs.readFile(path.join(s.dataDir, 'backups', kopien[0]), 'utf8'));
  assert.equal(kopie.einstellungen.betriebName, 'Geändert');
  assert.equal(kopie.rev, 7);
});

test('Wiederherstellung: grosse Backups bis 20 MB werden angenommen, darüber 413', async (t) => {
  const s = await start(t);
  const basis = (await anfrage(s.url, '/api/backup')).json;
  const zeit = '2026-11-01T07:00:00.000Z';
  basis.messungen = Array.from({ length: 9000 }, (_, i) => ({
    id: `gross-${String(i).padStart(6, '0')}`, fritteuseId: `f${(i % 3) + 1}`, zeit, tpm: 12.5, temp: 170, grenzwert: 24, ueberschritten: false,
    quelle: 'bluetooth', geraet: 'testo 270 BT mit einem recht langen Gerätenamen', erkennung: 'auto-hold', visum: 'MK', erstelltAm: zeit,
  }));
  const text = JSON.stringify(basis);
  assert.ok(text.length > 2 * 1024 * 1024, 'grösser als die normale Grenze von 1 MB');
  const restore = await anfrage(s.url, '/api/restore', { methode: 'POST', roh: text, kopf: { 'Content-Type': 'application/json' } });
  assert.equal(restore.status, 200, restore.text);
  assert.equal((await anfrage(s.url, '/api/state', { kopf: { 'Accept-Encoding': 'gzip' } })).kopf['content-encoding'], 'gzip');

  const zuGross = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/restore', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': 20 * 1024 * 1024 + 1 } }, (res) => {
      res.resume();
      res.on('end', () => { req.destroy(); resolve(res.statusCode); });
    });
    req.on('error', reject);
    req.write('{');
  });
  assert.equal(zuGross, 413);
});

// ---------------------------------------------------------------------------------------------
// Neustart und Start-Fehler

test('Daten überleben einen Neustart des Servers', async (t) => {
  const dataDir = await tempOrdner(t);
  let s = await start(t, { dataDir });
  const m = (await post(s.url, '/api/messungen', messung({ tpm: 28.1 }))).json.messung;
  await put(s.url, '/api/einstellungen', { betriebName: 'Bleibt' });
  await s.schliessen();

  s = await start(t, { dataDir });
  const state = (await anfrage(s.url, '/api/state')).json;
  assert.equal(state.rev, 2);
  assert.deepEqual(state.messungen, [m]);
  assert.equal(state.einstellungen.betriebName, 'Bleibt');
  // rev zählt weiter
  assert.equal((await post(s.url, '/api/messungen', messung())).json.rev, 3);
});

test('Start-Fehler: ungültiger Port und belegter Port werden gemeldet', async (t) => {
  const dataDir = await tempOrdner(t);
  await assert.rejects(starteServer({ port: 'abc', dataDir, still: true, env: {} }), /PORT/);
  await assert.rejects(starteServer({ port: 70000, dataDir, still: true, env: {} }), /PORT/);
  const s = await start(t, { dataDir });
  const dataDir2 = await tempOrdner(t);
  await assert.rejects(starteServer({ port: s.port, host: '127.0.0.1', dataDir: dataDir2, still: true, env: {} }), /konnte nicht/);
});

test('Umgebungsvariablen: DATA_DIR und PORT werden verwendet, Railway-Volume als Datenverzeichnis', async (t) => {
  const dataDir = await tempOrdner(t);
  const s = await starteServer({ host: '127.0.0.1', still: true, env: { DATA_DIR: dataDir, PORT: '0' } });
  t.after(() => s.schliessen());
  await post(s.url, '/api/messungen', messung());
  assert.equal(JSON.parse(await fs.readFile(path.join(dataDir, 'daten.json'), 'utf8')).messungen.length, 1);

  // auf Railway ohne DATA_DIR: das angehängte Volume wird verwendet, damit die Daten einen Redeploy überleben
  const volume = await tempOrdner(t);
  const r = await starteServer({ port: 0, host: '127.0.0.1', still: true, env: { RAILWAY_ENVIRONMENT: 'production', RAILWAY_VOLUME_MOUNT_PATH: volume } });
  t.after(() => r.schliessen());
  await post(r.url, '/api/messungen', messung());
  assert.equal(JSON.parse(await fs.readFile(path.join(volume, 'daten.json'), 'utf8')).messungen.length, 1);
});
