// Tests der Kanalzuordnung (welcher Wert ist TPM, welcher Temperatur?) und der Messerkennung
// (wann ist EINE Messung abgeschlossen?) – mit künstlicher Zeit, ohne Bluetooth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KanalZuordnung } from '../public/js/ble/kanal-zuordnung.js';
import { MessErkennung } from '../public/js/ble/mess-erkennung.js';
import { STATUS_KEIN_WERT } from '../public/js/ble/testo-protokoll.js';

const benannt = (name, wert, status = 0) => ({ art: 'werte', name, werte: [{ schluessel: name, name, id: null, wert, status }] });
const liste = (...kanaele) => ({
  art: 'werte', name: 'Measurement.Values',
  werte: kanaele.map(([id, wert, status = 0x0100]) => ({ schluessel: `Measurement.Values#${id}`, name: 'Measurement.Values', id, wert, status })),
});
const typen = (ereignisse) => ereignisse.map((e) => e.typ);

// ------------------------------------------------------------------ Kanalzuordnung

test('Zuordnung über Namen: TPM + Temperature, Messwert erst wenn beide da sind', () => {
  const k = new KanalZuordnung();
  const r1 = k.verarbeite(benannt('TPM', 18.5), 1000);
  assert.equal(r1.messwert, undefined);
  const r2 = k.verarbeite(benannt('Temperature', 172.34), 1050);
  assert.deepEqual(r2.neuErkannt, { tpm: 'TPM', temp: 'Temperature', bestaetigt: false, art: 'name' });
  assert.deepEqual(r2.messwert, { tpm: 18.5, temp: 172.3, t: 1050, hold: false });
});

test('Zuordnung über Wertebereiche bei eindeutiger Kanal-Liste, Batterie-Kanal wird ignoriert', () => {
  const k = new KanalZuordnung();
  const r = k.verarbeite(liste([0x41, 18.5], [0x03, 172.0], [0x26, 87, 0]), 0);
  assert.equal(r.neuErkannt.art, 'wertebereich');
  assert.equal(r.neuErkannt.tpm, 'Measurement.Values#65');
  assert.equal(r.neuErkannt.temp, 'Measurement.Values#3');
  assert.deepEqual(r.messwert, { tpm: 18.5, temp: 172, t: 0, hold: false });
});

test('Nicht eindeutig (zwei mögliche TPM-Kanäle) -> Rückfrage statt Raten', () => {
  const k = new KanalZuordnung();
  const r = k.verarbeite(liste([1, 18.5], [2, 24.0], [3, 172.0]), 0);
  assert.equal(r.messwert, undefined);
  assert.equal(r.neuErkannt, undefined);
  assert.equal(r.unklar.length, 3);
  // Nach der Auswahl durch den Benutzer funktioniert es
  k.setZuordnung({ tpm: 'Measurement.Values#1', temp: 'Measurement.Values#3', bestaetigt: true });
  const r2 = k.verarbeite(liste([1, 18.6], [2, 24.0], [3, 171.5]), 1000);
  assert.deepEqual(r2.messwert, { tpm: 18.6, temp: 171.5, t: 1000, hold: false });
});

test('Gespeicherte Zuordnung wird direkt verwendet; "kein Messwert" wird gemeldet', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'Measurement.Values#65', temp: 'Measurement.Values#3', bestaetigt: true } });
  assert.deepEqual(k.verarbeite(liste([0x41, 20.1], [0x03, 165.0]), 5).messwert, { tpm: 20.1, temp: 165, t: 5, hold: false });
  const r = k.verarbeite(liste([0x41, 0, STATUS_KEIN_WERT], [0x03, 0, STATUS_KEIN_WERT]), 900);
  assert.equal(r.ungueltig, true);
  assert.equal(r.messwert, undefined);
});

test('Fremdes testo-Gerät (405i: Velocity/Temperature/BatteryLevel) ergibt keine Frittieröl-Messung', () => {
  const k = new KanalZuordnung();
  const r1 = k.verarbeite(benannt('Velocity', 0.06, 2), 0);
  const r2 = k.verarbeite(benannt('Temperature', 25.3, 1), 300);
  const r3 = k.verarbeite(benannt('BatteryLevel', 95.3, null), 600);
  for (const r of [r1, r2, r3]) {
    assert.equal(r.messwert, undefined);
    assert.equal(r.neuErkannt, undefined);
  }
});

test('Veralteter Partnerwert wird nicht mit einem neuen kombiniert', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'TPM', temp: 'Temperature', bestaetigt: true } });
  k.verarbeite(benannt('TPM', 18.5), 0);
  k.verarbeite(benannt('Temperature', 172), 50);
  // 60 s später: nur der TPM-Wert der nächsten Fritteuse ist schon da
  assert.equal(k.verarbeite(benannt('TPM', 22.0), 60000).messwert, undefined);
  assert.deepEqual(k.verarbeite(benannt('Temperature', 168), 60040).messwert, { tpm: 22, temp: 168, t: 60040, hold: false });
});

test('Hold-Meldung des Geräts wird am Messwert vermerkt', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'TPM', temp: 'Temperature', bestaetigt: true } });
  k.verarbeite({ art: 'werte', name: 'AutoHold', werte: [{ schluessel: 'AutoHold', name: 'AutoHold', id: null, wert: 1, status: null }] }, 0);
  k.verarbeite(benannt('TPM', 18.5), 10);
  assert.equal(k.verarbeite(benannt('Temperature', 172), 20).messwert.hold, true);
});

test('Gespeicherte Zuordnung passt nicht zum Gerät: nach kurzer Wartezeit neu erkannt (Einzelwert-Schub)', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'Measurement.Values#65', temp: 'Measurement.Values#3', bestaetigt: true } });
  // Das Gerät meldet auf anderen Kanälen – ohne Neuerkennung käme still nie ein Messwert an
  assert.deepEqual(k.verarbeite(benannt('TPM', 25.5), 0), {});
  assert.deepEqual(k.verarbeite(benannt('Temperature', 168.4), 40), {});
  assert.deepEqual(k.pruefe(1000), {}); // noch zu früh
  const r = k.pruefe(2600);
  assert.deepEqual(r.neuErkannt, { tpm: 'TPM', temp: 'Temperature', bestaetigt: false, art: 'name', ersetzt: true });
  assert.deepEqual(r.messwert, { tpm: 25.5, temp: 168.4, t: 2600, hold: false });
  assert.equal(k.zuordnung.tpm, 'TPM');
  assert.equal(k.zuordnung.bestaetigt, false);
  assert.equal(k.zuordnung.ersetzt, undefined);
  assert.deepEqual(k.pruefe(3200), {}); // nur einmal
  // danach normaler Betrieb mit der neuen Zuordnung
  k.verarbeite(benannt('TPM', 19.0), 60000);
  assert.deepEqual(k.verarbeite(benannt('Temperature', 170), 60050).messwert, { tpm: 19, temp: 170, t: 60050, hold: false });
});

test('Neuerkennung auch bei trägem Zeitgeber (Handy im Hintergrund); sehr alte Beobachtungen verfallen', () => {
  const zuordnung = { tpm: 'Alt#1', temp: 'Alt#2', bestaetigt: true };
  const k = new KanalZuordnung({ zuordnung });
  k.verarbeite(benannt('TPM', 25.5), 0);
  k.verarbeite(benannt('Temperature', 168.4), 40);
  const r = k.pruefe(9000); // Zeitgeber kam erst nach 9 s wieder zum Zug
  assert.equal(r.neuErkannt.tpm, 'TPM');
  assert.deepEqual(r.messwert, { tpm: 25.5, temp: 168.4, t: 9000, hold: false });

  const k2 = new KanalZuordnung({ zuordnung });
  k2.verarbeite(benannt('TPM', 25.5), 0);
  k2.verarbeite(benannt('Temperature', 168.4), 40);
  assert.deepEqual(k2.pruefe(60000), {}); // eine Minute später wird nichts mehr daraus abgeleitet
  assert.equal(k2.zuordnung.tpm, 'Alt#1');
  assert.equal(k2.fremdSeit, null);
});

test('Passende gespeicherte Zuordnung wird nie ersetzt, egal in welcher Reihenfolge die Kanäle kommen', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'TPM', temp: 'Temperature', bestaetigt: true } });
  // Schub in ungünstiger Reihenfolge: zwei fremde, plausible Werte, dann die gespeicherten Kanäle
  k.verarbeite(benannt('Sollwert', 24.0), 0);
  k.verarbeite(benannt('Umgebung', 45.0), 20);
  assert.deepEqual(k.pruefe(500), {});
  k.verarbeite(benannt('TPM', 18.5), 600);
  const r = k.verarbeite(benannt('Temperature', 172), 640);
  assert.deepEqual(r.messwert, { tpm: 18.5, temp: 172, t: 640, hold: false });
  assert.deepEqual(k.pruefe(3500), {});
  assert.equal(k.zuordnung.tpm, 'TPM');
  assert.equal(k.zuordnung.bestaetigt, true);
  // Fühler nicht im Öl ("kein Messwert" auf den gespeicherten Kanälen) zählt als Lebenszeichen
  k.verarbeite(benannt('TPM', 0, STATUS_KEIN_WERT), 100000);
  k.verarbeite(benannt('Sollwert', 24.0), 100100);
  k.verarbeite(benannt('Umgebung', 45.0), 100200);
  assert.deepEqual(k.pruefe(103000), {});
  // Schub mit den gespeicherten Kanälen zuerst: Auch in dem Augenblick, in dem die gespeicherten
  // Werte gerade "alt" werden und die fremden noch "frisch" sind, wird nichts ersetzt.
  k.verarbeite(benannt('TPM', 19.5), 200000);
  k.verarbeite(benannt('Temperature', 171), 200020);
  k.verarbeite(benannt('Sollwert', 24.0), 200040);
  k.verarbeite(benannt('Umgebung', 45.0), 200060);
  for (let t = 200500; t <= 215000; t += 10) assert.deepEqual(k.pruefe(t), {});
  assert.equal(k.zuordnung.tpm, 'TPM');
  assert.equal(k.zuordnung.bestaetigt, true);
});

test('Zuordnung, die an diesem Gerät schon Messwerte geliefert hat, wird nie automatisch ersetzt', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'Measurement.Values#65', temp: 'Measurement.Values#3', bestaetigt: true } });
  assert.deepEqual(k.verarbeite(liste([0x41, 18.5], [0x03, 172.0]), 0).messwert, { tpm: 18.5, temp: 172, t: 0, hold: false });
  // 10 s später: Zusatzwerte (z.B. Sollwert, Umgebung) auf anderen Kanälen
  assert.deepEqual(k.verarbeite(benannt('Sollwert', 24.0), 10000), {});
  assert.deepEqual(k.verarbeite(benannt('Umgebung', 45.0), 10040), {});
  assert.deepEqual(k.pruefe(13000), {});
  assert.deepEqual(k.pruefe(16000), {});
  assert.equal(k.zuordnung.tpm, 'Measurement.Values#65');
  assert.equal(k.zuordnung.bestaetigt, true);
  // Nach der Wahl eines (anderen) Geräts beginnt die Beobachtung neu
  k.neuesGeraet();
  k.verarbeite(benannt('TPM', 20.5), 20000);
  k.verarbeite(benannt('Temperature', 168.4), 20040);
  assert.equal(k.pruefe(22600).neuErkannt.tpm, 'TPM');
});

test('Unpassende gespeicherte Zuordnung und mehrdeutige Werte -> Rückfrage statt Raten', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'TPM', temp: 'Temperature', bestaetigt: true } });
  assert.deepEqual(k.verarbeite(liste([1, 18.5], [2, 24.0], [3, 172.0]), 0), {});
  const r = k.pruefe(2600);
  assert.equal(r.unklar.length, 3);
  assert.equal(r.neuErkannt, undefined);
  assert.equal(r.messwert, undefined);
  assert.equal(k.zuordnung.tpm, 'TPM'); // unverändert, bis der Benutzer gewählt hat
  assert.deepEqual(k.pruefe(3000), {}); // nicht bei jedem Zeitgeber-Takt erneut
  assert.equal(k.fremdSeit, null);
  // Kommen weiter Werte, wird nach der nächsten Wartezeit erneut nachgefragt
  k.verarbeite(liste([1, 18.5], [2, 24.0], [3, 172.0]), 4000);
  assert.deepEqual(k.pruefe(5000), {});
  assert.equal(k.pruefe(6600).unklar.length, 3);
});

test('Unpassende Zuordnung im Wertestrom: Kanal-Liste wird nach der Wartezeit übernommen', () => {
  const k = new KanalZuordnung({ zuordnung: { tpm: 'TPM', temp: 'Temperature', bestaetigt: true } });
  for (let t = 0; t <= 2500; t += 500) assert.deepEqual(k.verarbeite(liste([0x41, 21.3], [0x03, 175.0], [0x26, 90, 0]), t), {});
  const r = k.pruefe(2500);
  assert.equal(r.neuErkannt.art, 'wertebereich');
  assert.deepEqual(r.messwert, { tpm: 21.3, temp: 175, t: 2500, hold: false });
  assert.deepEqual(k.verarbeite(liste([0x41, 21.4], [0x03, 175.0]), 3000).messwert, { tpm: 21.4, temp: 175, t: 3000, hold: false });
});

// ------------------------------------------------------------------ Messerkennung

test('Einzelwert: ein Wert, dann Ruhe -> genau eine Messung', () => {
  const m = new MessErkennung();
  assert.deepEqual(typen(m.wert({ tpm: 18.5, temp: 172, t: 0 })), ['live']);
  assert.deepEqual(m.tick(1000), []);
  const e = m.tick(2600);
  assert.equal(e.length, 1);
  assert.deepEqual({ typ: e[0].typ, tpm: e[0].tpm, temp: e[0].temp, erkennung: e[0].erkennung },
    { typ: 'messung', tpm: 18.5, temp: 172, erkennung: 'einzelwert' });
  assert.deepEqual(m.tick(5000), []);
  assert.deepEqual(m.tick(60000), []);
});

test('Einzelwert: drei Fritteusen nacheinander ergeben drei Messungen, Wiederholungen keine', () => {
  const m = new MessErkennung();
  const messungen = [];
  const sammle = (ereignisse) => messungen.push(...ereignisse.filter((e) => e.typ === 'messung'));
  let t = 0;
  for (const [tpm, temp] of [[18.5, 172], [21.0, 168.5], [25.5, 175.2]]) {
    sammle(m.wert({ tpm, temp, t }));
    sammle(m.wert({ tpm, temp, t: t + 300 })); // Gerät wiederholt den Endwert kurz
    for (let k = 1; k <= 8; k++) sammle(m.tick(t + 300 + k * 500));
    t += 45000;
  }
  assert.deepEqual(messungen.map((x) => [x.tpm, x.temp]), [[18.5, 172], [21, 168.5], [25.5, 175.2]]);
});

test('Einzelwert: zufällig gleiche Werte in der nächsten Fritteuse zählen nach einer Pause als neue Messung', () => {
  const m = new MessErkennung();
  m.wert({ tpm: 18.5, temp: 172, t: 0 });
  assert.equal(m.tick(3000)[0].typ, 'messung');
  assert.deepEqual(typen(m.wert({ tpm: 18.5, temp: 172, t: 40000 })), ['live']);
  assert.equal(m.tick(43000)[0].typ, 'messung');
});

test('Wertestrom mit Auto-Hold: eine Messung beim Einfrieren, keine weitere bis zum Herausziehen', () => {
  const m = new MessErkennung();
  const alle = [];
  let t = 0;
  // Angleichzeit: Werte steigen
  for (const tpm of [14.2, 15.8, 16.9, 17.6, 18.1, 18.4]) {
    alle.push(...m.wert({ tpm, temp: 150 + tpm, t }));
    t += 800;
  }
  assert.ok(!alle.some((e) => e.typ === 'messung'));
  // Auto-Hold: derselbe Wert wird 12 s lang wiederholt
  for (let i = 0; i < 15; i++) {
    alle.push(...m.wert({ tpm: 18.5, temp: 172, t }));
    alle.push(...m.tick(t + 400));
    t += 800;
  }
  const messungen = alle.filter((e) => e.typ === 'messung');
  assert.equal(messungen.length, 1);
  assert.equal(messungen[0].erkennung, 'eingefroren');
  assert.deepEqual([messungen[0].tpm, messungen[0].temp], [18.5, 172]);
  // Fühler raus -> bereit; nächste Fritteuse -> zweite Messung
  assert.deepEqual(typen(m.ungueltig(t)), ['bereit']);
  const zweite = [];
  for (let i = 0; i < 10; i++) { zweite.push(...m.wert({ tpm: 22.0, temp: 168, t })); t += 800; }
  assert.equal(zweite.filter((e) => e.typ === 'messung').length, 1);
});

test('Wertestrom ohne Einfrieren: Rückfallebene "stabil" frühestens nach 20 s', () => {
  const m = new MessErkennung();
  const alle = [];
  let t = 0;
  for (let i = 0; i < 40; i++) {
    const tpm = i < 10 ? 14 + i * 0.45 : 18.5 + (i % 2 ? 0.1 : -0.1); // pendelt sich ein, rauscht leicht
    const temp = 170 + (i % 3) * 0.3;
    const e = m.wert({ tpm: Math.round(tpm * 10) / 10, temp, t });
    alle.push(...e.map((x) => ({ ...x, i })));
    t += 800;
  }
  const messungen = alle.filter((e) => e.typ === 'messung');
  assert.equal(messungen.length, 1);
  assert.equal(messungen[0].erkennung, 'stabil');
  assert.ok(messungen[0].t >= 20000);
  assert.ok(Math.abs(messungen[0].tpm - 18.5) <= 0.11);
});

test('Wertestrom reisst ab: keine automatische Speicherung, sondern einmalige Rückfrage', () => {
  const m = new MessErkennung();
  let t = 0;
  for (const tpm of [14.2, 15.8, 16.9]) { m.wert({ tpm, temp: 160, t }); t += 800; }
  assert.deepEqual(m.tick(t + 3000), []);
  const e = m.tick(t + 6000);
  assert.deepEqual(typen(e), ['abbruch']);
  assert.equal(e[0].tpm, 16.9);
  assert.deepEqual(m.tick(t + 9000), []); // nur einmal
  m.abbruchErledigt(false, t + 9500);
  assert.deepEqual(typen(m.wert({ tpm: 18.5, temp: 172, t: t + 20000 })), ['live']);
});

test('Werte ausserhalb des Messbereichs gelten als "nicht im Öl"', () => {
  const m = new MessErkennung();
  assert.deepEqual(m.wert({ tpm: 18.5, temp: 35, t: 0 }), []);
  assert.deepEqual(m.wert({ tpm: 55, temp: 170, t: 100 }), []);
  assert.deepEqual(m.wert({ tpm: NaN, temp: 170, t: 200 }), []);
  assert.deepEqual(m.tick(5000), []);
  m.wert({ tpm: 18.5, temp: 172, t: 6000 });
  // Fühler rutscht vor dem Endwert aus dem Öl -> abgebrochen, nichts gespeichert
  const e = m.wert({ tpm: 18.5, temp: 39, t: 6500 });
  assert.deepEqual(e, [{ typ: 'bereit', abgebrochen: true, t: 6500 }]);
  assert.deepEqual(m.tick(20000), []);
});

test('Hold-Meldung schliesst die Messung sofort ab', () => {
  const m = new MessErkennung();
  m.wert({ tpm: 17.0, temp: 170, t: 0 });
  const e = m.wert({ tpm: 18.5, temp: 172, t: 800, hold: true });
  assert.deepEqual(typen(e), ['live', 'messung']);
  assert.equal(e[1].erkennung, 'hold');
  assert.deepEqual(m.wert({ tpm: 18.5, temp: 172, t: 1600, hold: true }), []);
});

test('Nach dem Wiederverbinden wird der bereits gespeicherte Wert nicht doppelt erfasst', () => {
  // Gerät mit laufenden Werten
  const strom = new MessErkennung();
  let t = 0;
  for (let i = 0; i < 8; i++) { strom.wert({ tpm: 18.5, temp: 172, t }); t += 800; }
  strom.neuVerbunden(t + 30000);
  const nachher = [];
  for (let i = 0; i < 8; i++) { nachher.push(...strom.wert({ tpm: 18.5, temp: 172, t: t + 30500 + i * 800 })); }
  assert.equal(nachher.filter((e) => e.typ === 'messung').length, 0);

  // Gerät mit Einzelwerten, das den Endwert nach dem Wiederverbinden noch einmal sendet
  const einzel = new MessErkennung();
  einzel.wert({ tpm: 18.5, temp: 172, t: 0 });
  assert.equal(einzel.tick(3000)[0].typ, 'messung');
  einzel.neuVerbunden(60000);
  assert.deepEqual(einzel.wert({ tpm: 18.5, temp: 172, t: 61000 }), []);
  assert.deepEqual(einzel.tick(70000), []);
});

test('Verbindungsabbruch in echter Reihenfolge: der gehaltene Wert wird nach dem Neuverbinden nicht doppelt gespeichert', () => {
  const strom = new MessErkennung();
  let t = 0;
  const alle = [];
  for (let i = 0; i < 8; i++) { alle.push(...strom.wert({ tpm: 18.5, temp: 172, t })); t += 800; }
  assert.equal(alle.filter((e) => e.typ === 'messung').length, 1);
  assert.deepEqual(strom.verbindungVerloren(t), []); // abgeschlossene Messung bleibt gesperrt
  strom.neuVerbunden(t + 3000);
  const nachher = [];
  for (let i = 0; i < 20; i++) nachher.push(...strom.wert({ tpm: 18.5, temp: 172, t: t + 3500 + i * 800 }));
  assert.equal(nachher.filter((e) => e.typ === 'messung').length, 0);

  // Eine LAUFENDE Messung wird beim Abbruch verworfen
  const laufend = new MessErkennung();
  laufend.wert({ tpm: 10, temp: 150, t: 0 });
  laufend.wert({ tpm: 12, temp: 160, t: 800 });
  assert.equal(laufend.verbindungVerloren(1000)[0].typ, 'bereit');
});

test('Wertestrom ohne Einfrieren: 90 s im selben Öl ergeben genau eine Messung', () => {
  const e = new MessErkennung();
  const messungen = [];
  for (let i = 0; i * 800 <= 90000; i++) {
    const rauschen = (i % 3 - 1) * 0.1;
    const naehe = Math.min(1, i / 10);
    messungen.push(...e.wert({ tpm: 18.5 * naehe + rauschen, temp: 100 + 72 * naehe + rauschen, t: i * 800 })
      .filter((x) => x.typ === 'messung'));
  }
  assert.equal(messungen.length, 1);
  assert.equal(messungen[0].erkennung, 'stabil');
  // Nächste Fritteuse mit klar anderem Wert wird wieder erkannt
  const naechste = [];
  for (let i = 0; i < 40; i++) naechste.push(...e.wert({ tpm: 22.5 + (i % 3 - 1) * 0.1, temp: 165, t: 100000 + i * 800 }));
  assert.equal(naechste.filter((x) => x.typ === 'messung').length, 1);
});

test('Hold-Meldung: TPM und Temperatur in zwei Rahmen ergeben nur eine Messung', () => {
  const e = new MessErkennung();
  const a = e.wert({ tpm: 18.5, temp: 171.2, t: 3210, hold: true });
  const b = e.wert({ tpm: 18.5, temp: 172.0, t: 3220, hold: true });
  assert.equal(a.filter((x) => x.typ === 'messung').length, 1);
  assert.deepEqual(b, []);
});

test('Gleicher Wert nach einer Pause wird als Wiederholung markiert (App fragt nach)', () => {
  const e = new MessErkennung();
  e.wert({ tpm: 18.5, temp: 172, t: 0 });
  e.wert({ tpm: 18.5, temp: 172, t: 300 }); // Gerät sendet den Endwert doppelt
  const erste = e.tick(3000);
  assert.equal(erste[0].typ, 'messung');
  assert.equal(erste[0].wiederholung, undefined);
  assert.equal(e.stromModus, false); // ein doppelter Wert macht noch keinen Wertestrom
  e.wert({ tpm: 18.5, temp: 172, t: 40000 });
  const zweite = e.tick(43000);
  assert.equal(zweite[0].typ, 'messung');
  assert.equal(zweite[0].wiederholung, true);
  // anderer Wert: normale Messung ohne Markierung
  e.wert({ tpm: 21, temp: 168, t: 80000 });
  assert.equal(e.tick(83000)[0].wiederholung, undefined);
});

test('Verspäteter Zeitgeber: zwei Tauchgänge gehen nicht verloren und behalten ihre Zeit', () => {
  const e = new MessErkennung();
  e.wert({ tpm: 18.5, temp: 172, t: 0 });
  const r = e.wert({ tpm: 21, temp: 168, t: 40000 }); // noch kein tick dazwischen
  const m = r.filter((x) => x.typ === 'messung');
  assert.deepEqual([m.length, m[0].tpm, m[0].t], [1, 18.5, 0]);
  const spaet = e.tick(600000);
  assert.deepEqual([spaet[0].typ, spaet[0].tpm, spaet[0].t], ['messung', 21, 40000]);
});

test('Zweiter abgerissener Wertestrom nach einer überholten Rückfrage wird wieder gemeldet', () => {
  const e = new MessErkennung();
  e.wert({ tpm: 10, temp: 150, t: 0 });
  e.wert({ tpm: 12, temp: 160, t: 800 });
  assert.equal(e.tick(7000)[0].typ, 'abbruch');
  e.wert({ tpm: 11, temp: 151, t: 60000 });
  e.wert({ tpm: 13, temp: 161, t: 60800 });
  assert.equal(e.tick(67000)[0].typ, 'abbruch');
});
