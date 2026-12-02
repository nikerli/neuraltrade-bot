// End-zu-End-Tests im echten Browser (Chromium via Playwright) gegen den echten Server.
// Das Messgerät wird durch den eingebauten Simulator ersetzt, der dasselbe Bluetooth-Protokoll
// spricht – so läuft der komplette Weg vom "Eintauchen" bis zur gespeicherten, zugeordneten und
// auf dem zweiten Handy sichtbaren Messung.
//
// Aufruf:  npm run test:e2e      (benötigt Playwright; ohne Playwright werden die Tests übersprungen)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { starteServer } from '../server/server.js';

const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require('playwright')); } catch { /* Playwright nicht installiert */ }
const ohnePlaywright = chromium ? false : 'Playwright ist nicht installiert';

const HANDY = { width: 390, height: 844 };
let browser;
const aufraeumen = [];

before(async () => {
  if (chromium) browser = await chromium.launch();
});

after(async () => {
  for (const f of aufraeumen.reverse()) await f().catch(() => {});
  if (browser) await browser.close();
});

async function neuerServer(optionen = {}) {
  const dataDir = optionen.dataDir ?? await mkdtemp(path.join(tmpdir(), 'fk-e2e-'));
  const server = await starteServer({ port: 0, host: '127.0.0.1', dataDir, still: true, ...optionen });
  aufraeumen.push(async () => { await server.schliessen(); await rm(dataDir, { recursive: true, force: true }); });
  return { server, dataDir, url: server.url };
}

async function handy(url, { simulator = false } = {}) {
  const kontext = await browser.newContext({ viewport: HANDY, acceptDownloads: true, serviceWorkers: 'block', locale: 'de-CH', timezoneId: 'Europe/Zurich' });
  aufraeumen.push(() => kontext.close());
  const seite = await kontext.newPage();
  const fehler = [];
  seite.on('pageerror', (e) => fehler.push(`pageerror: ${e.message}`));
  seite.on('console', (m) => { if (m.type() === 'error') fehler.push(`console: ${m.text()}`); });
  await seite.goto(url + (simulator ? '/?simulator=1' : '/'));
  await seite.waitForSelector('[data-testid^="fritteuse-"]');
  return { seite, kontext, fehler };
}

const karte = (id, zusatz = '') => `[data-testid="fritteuse-${id}"]${zusatz}`;
const T = { timeout: 15000 };

async function verbinde(seite) {
  await seite.click('[data-testid="verbinden"]');
  await seite.waitForFunction(() => window.__geraet?.status === 'verbunden' && window.__sim?.abonniert, null, T);
}

async function messe(seite, optionen) {
  await seite.evaluate((o) => window.__sim.simuliereMessung(o), optionen);
}

async function zustand(url) {
  const antwort = await fetch(`${url}/api/state`);
  assert.equal(antwort.status, 200);
  return antwort.json();
}

/** Wartet, bis der Server-Stand die Bedingung erfüllt (Abfrage von aussen, nicht im Browser). */
async function warteAufZustand(url, bedingung, was, ms = 15000) {
  const ende = Date.now() + ms;
  let s;
  do {
    s = await zustand(url);
    if (bedingung(s)) return s;
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < ende);
  assert.fail(`Zeitlimit: ${was}`);
}

async function schliesseAlarmFallsOffen(seite) {
  const spaeter = seite.locator('[data-testid="alarm-spaeter"]');
  if (await spaeter.isVisible().catch(() => false)) await spaeter.click();
}

test('FERTIG-Kriterium: testo nacheinander in 3 Fritteusen – alles automatisch gespeichert, richtig zugeordnet, zweites Handy sieht es sofort', { skip: ohnePlaywright, timeout: 120000 }, async () => {
  const { url } = await neuerServer();
  const a = await handy(url, { simulator: true });
  const b = await handy(url, { simulator: true });

  // Beim Öffnen: alle drei offen, Fritteuse 1 ist an der Reihe
  for (const id of ['f1', 'f2', 'f3']) await a.seite.waitForSelector(karte(id, '[data-status="offen"]'));
  await a.seite.waitForSelector(karte('f1', '[data-aktiv="true"]'));
  assert.match(await a.seite.textContent('[data-testid="fortschritt"]'), /0 von 3/);

  await verbinde(a.seite);

  // Fritteuse 1: Gerät sendet nur den gehaltenen Endwert
  await messe(a.seite, { tpm: 18.5, temp: 172.0, modus: 'einzelwert' });
  await a.seite.waitForSelector(karte('f1', '[data-status="erledigt"]'), T);
  await a.seite.waitForSelector(karte('f2', '[data-aktiv="true"]'), T); // springt zur nächsten offenen
  assert.match(await a.seite.textContent(`${karte('f1')} [data-testid="wert-tpm"]`), /18\.5/);
  assert.match(await a.seite.textContent(`${karte('f1')} [data-testid="wert-temp"]`), /172\.0/);

  // Fritteuse 2: Gerät sendet laufende Werte und friert bei Auto-Hold ein
  const strom = messe(a.seite, { tpm: 21.3, temp: 168.4, modus: 'strom', angleichMs: 1500, haltenMs: 6000, schrittMs: 500 });
  await a.seite.waitForSelector(karte('f2', '[data-status="erledigt"]'), T);
  await strom;
  await a.seite.evaluate(() => window.__sim.simuliereHerausziehen());
  await a.seite.waitForSelector(karte('f3', '[data-aktiv="true"]'), T);

  // Fritteuse 3
  await messe(a.seite, { tpm: 12.0, temp: 175.5, modus: 'einzelwert' });
  await a.seite.waitForSelector(karte('f3', '[data-status="erledigt"]'), T);
  await a.seite.waitForFunction(() => /Alle/.test(document.querySelector('[data-testid="fortschritt"]').textContent), null, T);

  // Zweites Handy zeigt dieselben Messungen ohne Neuladen
  for (const id of ['f1', 'f2', 'f3']) await b.seite.waitForSelector(karte(id, '[data-status="erledigt"]'), T);
  assert.match(await b.seite.textContent(`${karte('f2')} [data-testid="wert-tpm"]`), /21\.3/);
  assert.match(await b.seite.textContent(`${karte('f3')} [data-testid="wert-temp"]`), /175\.5/);

  // Auf dem Server liegt genau je eine Messung pro Fritteuse mit den richtigen Werten
  const s = await zustand(url);
  const proFritteuse = Object.fromEntries(s.messungen.map((m) => [m.fritteuseId, [m.tpm, m.temp]]));
  assert.equal(s.messungen.length, 3);
  assert.deepEqual(proFritteuse, { f1: [18.5, 172], f2: [21.3, 168.4], f3: [12, 175.5] });
  assert.ok(s.messungen.every((m) => m.ueberschritten === false && m.quelle === 'simulator'));
  assert.deepEqual(a.fehler, []);
  assert.deepEqual(b.fehler, []);
});

test('Grenzwert-Warnung: deutlicher Alarm, bleibt sichtbar bis ein Ölwechsel erfasst ist', { skip: ohnePlaywright, timeout: 90000 }, async () => {
  const { url } = await neuerServer();
  const a = await handy(url, { simulator: true });
  const b = await handy(url, { simulator: true });
  await verbinde(a.seite);

  await messe(a.seite, { tpm: 25.5, temp: 174.0 }); // über dem Standard-Grenzwert 24 %
  await a.seite.waitForSelector('[data-testid="dialog-alarm"]', { state: 'visible', ...T });
  assert.match(await a.seite.textContent('[data-testid="dialog-alarm"]'), /Öl wechseln/);
  assert.match(await a.seite.textContent('[data-testid="dialog-alarm"]'), /25\.5/);
  await a.seite.click('[data-testid="alarm-spaeter"]');

  await a.seite.waitForSelector(karte('f1', '[data-warnung="true"]'), T);
  await b.seite.waitForSelector(karte('f1', '[data-warnung="true"]'), T); // auch auf dem zweiten Handy
  const s1 = await zustand(url);
  assert.equal(s1.messungen[0].ueberschritten, true);
  assert.equal(s1.messungen[0].grenzwert, 24);

  // Die Warnung übersteht ein Neuladen
  await a.seite.reload();
  await a.seite.waitForSelector(karte('f1', '[data-warnung="true"]'), T);

  // Ölwechsel erfassen -> Warnung verschwindet überall
  await a.seite.click(`[data-testid="oelwechsel-f1"]`);
  await a.seite.waitForSelector('[data-testid="dialog-oelwechsel"]', { state: 'visible', ...T });
  await a.seite.click('[data-testid="oelwechsel-speichern"]');
  await a.seite.waitForSelector(karte('f1', '[data-warnung="false"]'), T);
  await b.seite.waitForSelector(karte('f1', '[data-warnung="false"]'), T);
  const s2 = await zustand(url);
  assert.equal(s2.oelwechsel.length, 1);
  assert.equal(s2.oelwechsel[0].fritteuseId, 'f1');
  assert.ok(Math.abs(Date.parse(s2.oelwechsel[0].zeit) - Date.now()) < 120000);
  assert.deepEqual(a.fehler, []);
});

test('Reihenfolge von Hand wechseln; Messung ohne offene Fritteuse wird nachgefragt', { skip: ohnePlaywright, timeout: 90000 }, async () => {
  const { url } = await neuerServer();
  const a = await handy(url, { simulator: true });
  await verbinde(a.seite);

  // Zuerst Fritteuse 3 antippen und messen
  await a.seite.click(`${karte('f3')} >> text=Fritteuse 3`);
  await a.seite.waitForSelector(karte('f3', '[data-aktiv="true"]'), T);
  await messe(a.seite, { tpm: 15.0, temp: 170.0 });
  await a.seite.waitForSelector(karte('f3', '[data-status="erledigt"]'), T);
  // danach geht es bei der nächsten offenen weiter (umlaufend: Fritteuse 1)
  await a.seite.waitForSelector(karte('f1', '[data-aktiv="true"]'), T);
  await messe(a.seite, { tpm: 16.0, temp: 171.0 });
  await a.seite.waitForSelector(karte('f1', '[data-status="erledigt"]'), T);
  await a.seite.waitForSelector(karte('f2', '[data-aktiv="true"]'), T);
  await messe(a.seite, { tpm: 17.0, temp: 172.0 });
  await a.seite.waitForSelector(karte('f2', '[data-status="erledigt"]'), T);

  let s = await zustand(url);
  assert.deepEqual(Object.fromEntries(s.messungen.map((m) => [m.fritteuseId, m.tpm])), { f3: 15, f1: 16, f2: 17 });

  // Alle erledigt: eine weitere Messung wird nicht stillschweigend irgendwo abgelegt
  await messe(a.seite, { tpm: 19.0, temp: 169.0 });
  await a.seite.waitForSelector('[data-testid="dialog-zuordnen"]', { state: 'visible', ...T });
  await a.seite.click('[data-testid="zuordnen-f2"]');
  s = await warteAufZustand(url, (z) => z.messungen.filter((m) => m.fritteuseId === 'f2').length === 2, 'zweite Messung für Fritteuse 2');
  assert.equal(s.messungen.length, 4);
  assert.deepEqual(a.fehler, []);
});

test('Passt die gemerkte Kanalzuordnung nicht zum Messgerät, kommt die Messung trotzdem an', { skip: ohnePlaywright, timeout: 90000 }, async () => {
  const { url } = await neuerServer();
  const a = await handy(url, { simulator: true });
  await verbinde(a.seite);
  // Erste Messung: Kanäle werden erkannt und gemerkt (Kanal-Liste)
  await messe(a.seite, { tpm: 18.5, temp: 172.0, modus: 'einzelwert' });
  await a.seite.waitForSelector(karte('f1', '[data-status="erledigt"]'), T);
  // Ein anderes Messgerät wird verbunden: es meldet auf ganz anderen Kanälen (benannte Einzelwerte)
  await a.seite.click('[data-testid="trennen"]');
  await a.seite.waitForFunction(() => window.__geraet?.status === 'getrennt', null, T);
  await verbinde(a.seite);
  await messe(a.seite, { tpm: 20.5, temp: 168.4, modus: 'benannt' });
  await a.seite.waitForSelector(karte('f2', '[data-status="erledigt"]'), T);
  assert.match(await a.seite.textContent(`${karte('f2')} [data-testid="wert-tpm"]`), /20\.5/);
  assert.match(await a.seite.textContent(`${karte('f2')} [data-testid="wert-temp"]`), /168\.4/);
  await a.seite.waitForSelector('[data-testid="banner-pruefen"]', T); // neu erkannt -> einmal prüfen lassen
  const s = await warteAufZustand(url, (z) => z.messungen.length === 2, 'zwei Messungen gespeichert');
  assert.deepEqual(Object.fromEntries(s.messungen.map((m) => [m.fritteuseId, m.tpm])), { f1: 18.5, f2: 20.5 });
  assert.deepEqual(a.fehler, []);
});

test('Ohne Verbindung zum Server geht keine Messung verloren', { skip: ohnePlaywright, timeout: 120000 }, async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'fk-e2e-'));
  aufraeumen.push(() => rm(dataDir, { recursive: true, force: true }));
  let server = await starteServer({ port: 0, host: '127.0.0.1', dataDir, still: true });
  const port = server.port;
  const url = server.url;
  const a = await handy(url, { simulator: true });
  await verbinde(a.seite);

  await server.schliessen(); // WLAN weg / Server nicht erreichbar
  await messe(a.seite, { tpm: 18.5, temp: 172.0 });
  await a.seite.waitForSelector(karte('f1', '[data-status="erledigt"]'), T); // lokal sofort sichtbar
  await a.seite.waitForSelector('[data-testid="sync-status"]:not([data-status="online"])', T);

  server = await starteServer({ port, host: '127.0.0.1', dataDir, still: true });
  aufraeumen.push(() => server.schliessen());
  await a.seite.waitForSelector('[data-testid="sync-status"][data-status="online"]', { timeout: 40000 });
  const s = await zustand(url);
  assert.equal(s.messungen.length, 1);
  assert.deepEqual([s.messungen[0].fritteuseId, s.messungen[0].tpm, s.messungen[0].temp], ['f1', 18.5, 172]);
});

test('Grenzwert ist einstellbar und wirkt auf neue Messungen', { skip: ohnePlaywright, timeout: 90000 }, async () => {
  const { url } = await neuerServer();
  const a = await handy(url, { simulator: true });
  await a.seite.click('[data-testid="tab-einstellungen"]');
  await a.seite.fill('[data-testid="grenzwert-input"]', '20');
  await a.seite.click('[data-testid="grenzwert-speichern"]');
  await warteAufZustand(url, (z) => z.einstellungen.grenzwert === 20, 'Grenzwert 20 gespeichert');
  await a.seite.click('[data-testid="tab-heute"]');
  await verbinde(a.seite);
  await messe(a.seite, { tpm: 21.0, temp: 170.0 });
  await a.seite.waitForSelector('[data-testid="dialog-alarm"]', { state: 'visible', ...T });
  await schliesseAlarmFallsOffen(a.seite);
  const s = await zustand(url);
  assert.equal(s.messungen[0].grenzwert, 20);
  assert.equal(s.messungen[0].ueberschritten, true);
});

test('Export: Excel und PDF für einen frei gewählten Zeitraum herunterladen', { skip: ohnePlaywright, timeout: 90000 }, async () => {
  const { url } = await neuerServer();
  // Messungen "wie vom echten Gerät" über mehrere Tage anlegen (Simulator-Einträge wären vom Export ausgeschlossen)
  const post = (pfad, daten) => fetch(`${url}${pfad}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) });
  const tage = ['2026-11-10', '2026-11-11', '2026-11-12'];
  let nr = 0;
  for (const tag of tage) {
    for (const [i, f] of ['f1', 'f2', 'f3'].entries()) {
      const tpm = tag === '2026-11-12' && f === 'f2' ? 26.5 : 15 + i + nr;
      const r = await post('/api/messungen', {
        id: `e2e-messung-${++nr}`, fritteuseId: f, zeit: `${tag}T07:1${i}:00.000Z`, tpm, temp: 170 + i,
        quelle: 'bluetooth', geraet: 'T270BT SN:12345678', visum: 'AM',
      });
      assert.ok(r.ok, await r.text());
    }
  }
  assert.ok((await post('/api/oelwechsel', { id: 'e2e-wechsel-1', fritteuseId: 'f2', zeit: '2026-11-12T08:00:00.000Z', visum: 'AM', bemerkung: 'nach Warnung' })).ok);
  assert.ok((await post('/api/messungen', { id: 'e2e-simulator-1', fritteuseId: 'f1', zeit: '2026-11-11T09:00:00.000Z', tpm: 33.3, temp: 170, quelle: 'simulator' })).ok);

  const a = await handy(url, { simulator: true });
  await a.seite.click('[data-testid="tab-export"]');
  await a.seite.fill('[data-testid="export-von"]', '2026-11-11');
  await a.seite.fill('[data-testid="export-bis"]', '2026-11-12');

  const [xlsxDownload] = await Promise.all([a.seite.waitForEvent('download'), a.seite.click('[data-testid="export-xlsx"]')]);
  assert.match(xlsxDownload.suggestedFilename(), /^Frittieroel-Kontrolle_2026-11-11_2026-11-12\.xlsx$/);
  const ExcelJS = require('exceljs');
  const mappe = new ExcelJS.Workbook();
  await mappe.xlsx.readFile(await xlsxDownload.path());
  const blatt = mappe.worksheets[0];
  const zeilen = [];
  blatt.eachRow((zeile) => zeilen.push(zeile.values.slice(1).map((v) => (v instanceof Date ? v.toISOString() : v))));
  const text = JSON.stringify(zeilen);
  const messZeilen = zeilen.filter((z) => z.includes('Messung'));
  const wechselZeilen = zeilen.filter((z) => z.includes('Ölwechsel'));
  assert.equal(messZeilen.length, 6, text);      // 2 Tage × 3 Fritteusen, ohne Simulator-Eintrag und ohne 10.11.
  assert.equal(wechselZeilen.length, 1, text);
  assert.ok(messZeilen.some((z) => z.includes(26.5) && z.includes('Ja')), text);
  assert.ok(!zeilen.some((z) => z.includes(33.3)), 'Simulator-Eintrag darf nicht im Export stehen');
  for (const spalte of ['Datum', 'Uhrzeit', 'Fritteuse', 'TPM', 'Temperatur', 'überschritten']) {
    assert.ok(text.toLowerCase().includes(spalte.toLowerCase()), `Spalte ${spalte} fehlt`);
  }

  const [pdfDownload] = await Promise.all([a.seite.waitForEvent('download'), a.seite.click('[data-testid="export-pdf"]')]);
  assert.match(pdfDownload.suggestedFilename(), /^Frittieroel-Kontrolle_2026-11-11_2026-11-12\.pdf$/);
  const pdf = await readFile(await pdfDownload.path());
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.length > 2000);
});
