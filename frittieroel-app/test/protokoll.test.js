// Tests des Bluetooth-Protokolls gegen ECHTE, öffentlich dokumentierte Mitschnitte von
// testo-Geräten (549i, 405i, 558s). Quellen siehe public/js/ble/testo-protokoll.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crc16Modbus, baueFrame, startBefehle, hex, vonHex, FrameSammler, dekodiere,
  baueEinzelwertPush, baueKanallistePush, kodiereText, CMD, STATUS_KEIN_WERT,
} from '../public/js/ble/testo-protokoll.js';

const naheBei = (ist, soll, toleranz = 1e-4) => assert.ok(Math.abs(ist - soll) <= toleranz, `${ist} ≉ ${soll}`);

test('CRC-16/MODBUS: bekannter Prüfwert', () => {
  assert.equal(crc16Modbus(new TextEncoder().encode('123456789')), 0x4b37);
});

test('Startbefehle stimmen Byte für Byte mit den Mitschnitten überein', () => {
  // testo 549i / 405i: alle Sequenznummern 0
  assert.deepEqual(startBefehle('null').map(hex), [
    '5600030000000c69023e81',
    '200000000000077b',
    '110000000000035a',
  ]);
  // testo 558s: erste zwei Befehle mit Sequenz 0 und 1
  const fortlaufend = startBefehle('fortlaufend').map(hex);
  assert.equal(fortlaufend[0], '5600030000000c69023e81');
  assert.equal(fortlaufend[1], '2001000000003abb');
  // Abonnieren mit Sequenz 4 wie im 558s-Mitschnitt
  assert.equal(hex(baueFrame(CMD.ABONNIEREN, 4)), '110400000000f29a');
});

test('Schreibbefehl "ZeroPressure" (549i) wird identisch aufgebaut', () => {
  const nutzdaten = new Uint8Array([...kodiereText('ZeroPressure'), 0x01]);
  assert.equal(
    hex(baueFrame(CMD.SCHREIBEN, 0, nutzdaten)),
    '05001300000004ca0c0000005a65726f507265737375726501' + '62e5',
  );
});

test('549i: DifferentialPressure über zwei Benachrichtigungen', () => {
  const sammler = new FrameSammler();
  const teil1 = vonHex('10 80 20 00 00 00 08 95 14 00 00 00 44 69 66 66 65 72 65 6e');
  const teil2 = vonHex('74 69 61 6c 50 72 65 73 73 75 72 65 00 d0 e9 45 00 00 37 37');
  assert.deepEqual(sammler.fuettere(teil1, 0), []);
  const frames = sammler.fuettere(teil2, 10);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].crcOk, true);
  const n = dekodiere(frames[0]);
  assert.equal(n.art, 'werte');
  assert.equal(n.name, 'DifferentialPressure');
  assert.equal(n.werte.length, 1);
  assert.equal(n.werte[0].schluessel, 'DifferentialPressure');
  naheBei(n.werte[0].wert, 7482.0, 0.01); // Pa
  assert.equal(n.werte[0].status, 0);
});

test('405i: Velocity, Temperature, BatteryLevel in je drei Stücken', () => {
  const zyklen = {
    Velocity: ['10801400000006a5', '0800000056656c6f63697479dbe7763d0200', '051a'],
    Temperature: ['10801700000006e1', '0b00000054656d7065726174757265746eca410100', '0000'],
    BatteryLevel: ['108016000000071d', '0c000000426174746572794c6576656cde89be42', '29e2'],
  };
  const sammler = new FrameSammler();
  const nachrichten = [];
  let t = 0;
  for (const stuecke of Object.values(zyklen)) {
    for (const s of stuecke) {
      for (const f of sammler.fuettere(vonHex(s), t += 5)) nachrichten.push({ f, n: dekodiere(f) });
    }
  }
  assert.deepEqual(nachrichten.map((x) => x.n.name), ['Velocity', 'Temperature', 'BatteryLevel']);
  naheBei(nachrichten[0].n.werte[0].wert, 0.0603, 1e-3);
  assert.equal(nachrichten[0].n.werte[0].status, 2);
  naheBei(nachrichten[1].n.werte[0].wert, 25.304, 1e-2);
  naheBei(nachrichten[2].n.werte[0].wert, 95.27, 1e-2);
  assert.equal(nachrichten[2].n.werte[0].status, null);
  // Alle drei Mitschnitte bestehen die CRC-Prüfung (auch die Temperatur mit CRC 0000).
  assert.deepEqual(nachrichten.map((x) => x.f.crcOk), [true, true, true]);
});

test('405i: lose Bytes vor der Handshake-Antwort werden übersprungen', () => {
  const sammler = new FrameSammler();
  assert.deepEqual(sammler.fuettere(vonHex('0020'), 0), []);
  const frames = sammler.fuettere(vonHex('07000000000001ac'), 5);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].cmd, CMD.ANTWORT);
  assert.equal(dekodiere(frames[0]).art, 'antwort');
  assert.equal(sammler.verworfen, 2);
});

test('558s-Format: Measurement.Values mit Kanal-Liste', () => {
  const frame = baueKanallistePush('Measurement.Values', [
    { id: 0x03, wert: 19.53, status: 0x0100 },
    { id: 0x04, wert: 0, status: STATUS_KEIN_WERT },
    { id: 0x26, wert: 87, status: 0 },
  ]);
  // Aufbau wie im README des 558s beschrieben: Kopf 10 80, dann Länge, CRC, Name ...
  assert.equal(frame[0], 0x10);
  assert.equal(frame[1], 0x80);
  const sammler = new FrameSammler();
  // in ungünstigen Stücken (1 Byte, Rest in 7er-Stücken) anliefern
  const frames = [];
  frames.push(...sammler.fuettere(frame.subarray(0, 1), 0));
  for (let i = 1; i < frame.length; i += 7) frames.push(...sammler.fuettere(frame.subarray(i, i + 7), i));
  assert.equal(frames.length, 1);
  const n = dekodiere(frames[0]);
  assert.equal(n.name, 'Measurement.Values');
  assert.deepEqual(n.werte.map((w) => w.schluessel), ['Measurement.Values#3', 'Measurement.Values#4', 'Measurement.Values#38']);
  naheBei(n.werte[0].wert, 19.53, 1e-4);
  assert.equal(n.werte[1].status, STATUS_KEIN_WERT);
});

test('Mehrere Rahmen in einer Benachrichtigung und Müll dazwischen', () => {
  const a = baueEinzelwertPush('TPM', 18.5, 0);
  const b = baueEinzelwertPush('Temperature', 172.3, 0);
  const muell = Uint8Array.from([0xde, 0xad, 0xbe]);
  const alles = new Uint8Array([...a, ...muell, ...b]);
  const frames = new FrameSammler().fuettere(alles, 0);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames.map((f) => dekodiere(f).name), ['TPM', 'Temperature']);
});

test('Angefangener Rahmen verfällt nach einer Pause', () => {
  const sammler = new FrameSammler({ verfallMs: 1000 });
  const a = baueEinzelwertPush('TPM', 18.5, 0);
  assert.deepEqual(sammler.fuettere(a.subarray(0, 12), 0), []);
  // 5 s später kommt ein vollständiger neuer Rahmen
  const frames = sammler.fuettere(baueEinzelwertPush('TPM', 21.0, 0), 5000);
  assert.equal(frames.length, 1);
  naheBei(dekodiere(frames[0]).werte[0].wert, 21.0);
});

test('Rahmen mit falscher Nutzdaten-CRC wird geliefert, aber markiert', () => {
  const frame = baueEinzelwertPush('TPM', 18.5, 0);
  frame[frame.length - 1] ^= 0xff;
  const frames = new FrameSammler().fuettere(frame, 0);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].crcOk, false);
});

test('Unbekannter Aufbau wird nicht geraten, sondern als unbekannt gemeldet', () => {
  const frame = baueFrame(CMD.PUSH, 0x80, new Uint8Array([...kodiereText('Errorstate'), 1, 2, 3]));
  const n = dekodiere(new FrameSammler().fuettere(frame, 0)[0]);
  assert.equal(n.art, 'unbekannt');
  assert.equal(n.name, 'Errorstate');
  assert.equal(n.werte.length, 0);
  assert.ok(n.rohHex.length > 0);
});

test('Textmeldung und Antwort mit Text', () => {
  const push = baueFrame(CMD.PUSH, 0x80, new Uint8Array([...kodiereText('DeviceName'), ...kodiereText('T270BT')]));
  const n1 = dekodiere(new FrameSammler().fuettere(push, 0)[0]);
  assert.equal(n1.art, 'text');
  assert.equal(n1.text, 'T270BT');
  const antwort = baueFrame(CMD.ANTWORT, 2, new Uint8Array([...kodiereText('FirmwareVersion'), ...kodiereText('1.02')]));
  const n2 = dekodiere(new FrameSammler().fuettere(antwort, 0)[0]);
  assert.equal(n2.art, 'antwort');
  assert.equal(n2.text, '1.02');
});
