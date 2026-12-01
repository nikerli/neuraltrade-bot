// Zusammenspiel Messgeraet (Web-Bluetooth-Schicht) + Simulator, mit echter Uhr.
// Prüft den ganzen Weg: verbinden -> Startbefehle -> Rahmen in Stücken -> Zuordnung -> Messung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Messgeraet } from '../public/js/ble/messgeraet.js';
import { SimulatorBluetooth } from '../public/js/ble/simulator.js';
import { CMD } from '../public/js/ble/testo-protokoll.js';

function aufbau(optionen = {}) {
  const sim = new SimulatorBluetooth({ verzoegerungMs: 20 });
  const geraet = new Messgeraet({ bluetooth: sim, ...optionen });
  const ereignisse = [];
  for (const typ of ['status', 'live', 'messung', 'bereit', 'abbruch', 'zuordnung', 'unklar', 'antwortfehlt']) {
    geraet.addEventListener(typ, (e) => ereignisse.push({ typ, ...e.detail }));
  }
  return { sim, geraet, ereignisse };
}

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
async function warteAuf(bedingung, ms = 8000, was = 'Bedingung') {
  const ende = Date.now() + ms;
  while (Date.now() < ende) {
    if (bedingung()) return;
    await warte(25);
  }
  assert.fail(`Zeitlimit: ${was}`);
}

test('ohne Bluetooth: unterstuetzt() ist false und verbinden() meldet es verständlich', async () => {
  assert.equal(Messgeraet.unterstuetzt(undefined), false);
  const geraet = new Messgeraet({ bluetooth: undefined });
  await assert.rejects(() => geraet.verbinden(), (e) => e.code === 'nicht-unterstuetzt');
});

test('verbinden sendet die drei Startbefehle und meldet den Status', async () => {
  const { sim, geraet, ereignisse } = aufbau();
  await geraet.verbinden();
  assert.equal(geraet.status, 'verbunden');
  assert.equal(geraet.istSimulator, true);
  assert.match(geraet.geraeteName, /T270BT/);
  assert.deepEqual(sim.empfangeneBefehle.map((b) => b.cmd), [CMD.SITZUNG, CMD.START, CMD.ABONNIEREN]);
  assert.deepEqual(sim.empfangeneBefehle.map((b) => b.seq), [0, 1, 2]);
  assert.deepEqual(ereignisse.filter((e) => e.typ === 'status').map((e) => e.status), ['verbinde', 'verbunden']);
  await geraet.trennen();
  assert.equal(geraet.status, 'getrennt');
});

test('Einzelwert-Messung: Zuordnung wird automatisch erkannt, genau eine Messung gemeldet', async () => {
  const { sim, geraet, ereignisse } = aufbau();
  await geraet.verbinden();
  await sim.simuliereMessung({ tpm: 18.5, temp: 172.0, modus: 'einzelwert' });
  await warteAuf(() => ereignisse.some((e) => e.typ === 'messung'), 6000, 'Messung');
  const zuordnung = ereignisse.find((e) => e.typ === 'zuordnung');
  assert.equal(zuordnung.zuordnung.bestaetigt, false);
  const messungen = ereignisse.filter((e) => e.typ === 'messung');
  assert.equal(messungen.length, 1);
  assert.deepEqual([messungen[0].tpm, messungen[0].temp, messungen[0].erkennung], [18.5, 172, 'einzelwert']);
  assert.ok(messungen[0].zeit instanceof Date);
  assert.ok(ereignisse.some((e) => e.typ === 'live'));
  // Das Diagnose-Protokoll enthält gesendete und empfangene Daten
  const text = geraet.protokoll.alsText();
  assert.match(text, /\[senden\] 5600030000000c69023e81/);
  assert.match(text, /\[empfang\]/);
  assert.match(text, /MESSUNG erkannt/);
  await geraet.trennen();
});

test('Benannte Einzelwerte ("TPM" / "Temperature") werden ebenfalls erkannt', async () => {
  const { sim, geraet, ereignisse } = aufbau();
  await geraet.verbinden();
  await sim.simuliereMessung({ tpm: 25.5, temp: 168.4, modus: 'benannt' });
  await warteAuf(() => ereignisse.some((e) => e.typ === 'messung'), 6000, 'Messung');
  const m = ereignisse.filter((e) => e.typ === 'messung');
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].tpm, m[0].temp], [25.5, 168.4]);
  assert.deepEqual(geraet.zuordnung.tpm, 'TPM');
  await geraet.trennen();
});

test('Wertestrom mit Auto-Hold: eine Messung, danach "bereit" beim Herausziehen', async () => {
  const { sim, geraet, ereignisse } = aufbau();
  await geraet.verbinden();
  const lauf = sim.simuliereMessung({ tpm: 21.3, temp: 175.0, modus: 'strom', angleichMs: 1500, haltenMs: 6500, schrittMs: 500 });
  await warteAuf(() => ereignisse.some((e) => e.typ === 'messung'), 12000, 'Messung');
  await lauf;
  const m = ereignisse.filter((e) => e.typ === 'messung');
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].tpm, m[0].temp, m[0].erkennung], [21.3, 175, 'eingefroren']);
  await sim.simuliereHerausziehen();
  await warteAuf(() => ereignisse.some((e) => e.typ === 'bereit'), 2000, 'bereit');
  await geraet.trennen();
});

test('Verbindungsabbruch: verbindet selbst neu und misst danach weiter', async () => {
  const { sim, geraet, ereignisse } = aufbau({ zuordnung: { tpm: 'Measurement.Values#65', temp: 'Measurement.Values#3', bestaetigt: true } });
  await geraet.verbinden();
  sim.trenneVerbindung();
  await warteAuf(() => geraet.status === 'neuverbinden', 1000, 'neuverbinden');
  await warteAuf(() => geraet.status === 'verbunden', 8000, 'wieder verbunden');
  await warteAuf(() => sim.abonniert, 3000, 'abonniert');
  await sim.simuliereMessung({ tpm: 19.9, temp: 170.0 });
  await warteAuf(() => ereignisse.some((e) => e.typ === 'messung'), 6000, 'Messung nach Neuverbinden');
  assert.equal(ereignisse.filter((e) => e.typ === 'zuordnung').length, 0); // gespeicherte Zuordnung verwendet
  await geraet.trennen();
  assert.deepEqual(ereignisse.filter((e) => e.typ === 'status').map((e) => e.status),
    ['verbinde', 'verbunden', 'neuverbinden', 'verbunden', 'getrennt']);
});

test('Gespeicherte Zuordnung eines anderen Geräts: Messung kommt trotzdem an, Zuordnung wird neu gemeldet', async () => {
  const { sim, geraet, ereignisse } = aufbau({ zuordnung: { tpm: 'Alt.Kanal#1', temp: 'Alt.Kanal#2', bestaetigt: true } });
  await geraet.verbinden();
  await sim.simuliereMessung({ tpm: 22.4, temp: 169.0, modus: 'einzelwert' });
  await warteAuf(() => ereignisse.some((e) => e.typ === 'messung'), 9000, 'Messung trotz unpassender Zuordnung');
  const m = ereignisse.filter((e) => e.typ === 'messung');
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].tpm, m[0].temp], [22.4, 169]);
  const z = ereignisse.filter((e) => e.typ === 'zuordnung');
  assert.equal(z.length, 1);
  assert.equal(z[0].zuordnung.bestaetigt, false);
  assert.equal(z[0].zuordnung.ersetzt, true);
  assert.match(geraet.protokoll.alsText(), /passt nicht zu diesem Gerät – neu erkannt/);
  await geraet.trennen();
});

test('fehlgeschlagener Verbindungsaufbau endet sauber im Zustand "getrennt"', async () => {
  const { sim, geraet } = aufbau();
  sim.verbindenScheitert = true;
  await assert.rejects(() => geraet.verbinden(), (e) => e.code === 'fehler' && /fehlgeschlagen/.test(e.message));
  assert.equal(geraet.status, 'getrennt');
});

test('GATT-Übersicht listet Dienst und Merkmale', async () => {
  const { geraet } = aufbau();
  await geraet.verbinden();
  const text = await geraet.gattUebersicht();
  assert.match(text, /Dienst fff0/);
  assert.match(text, /Merkmal fff1 \[write,writeWithoutResponse\]/);
  assert.match(text, /Merkmal fff2 \[notify\]/);
  await geraet.trennen();
});
