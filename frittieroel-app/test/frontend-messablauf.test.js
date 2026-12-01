// Tests der Entscheidungslogik des Messablaufs (ohne DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anDerReihe, Messablauf, baueMessung, baueOelwechsel, quelleFuer, werteText, meldungGespeichert,
  alarmText, warnungText, lokalUeberschritten, fortschritt, gleicheZuordnung, pruefungNoetig,
  zuordnungText, zeitAusEingabe, pruefeHandwerte, zuordnungVerfehlt,
} from '../public/js/messablauf.js';
import { fritteusenStatus } from '../public/js/shared/status.js';
import { fuerDatetimeLocal } from '../public/js/shared/zeit.js';

const ZONE = 'Europe/Zurich';
const JETZT = new Date('2026-12-01T09:00:00Z'); // 10:00 in Zürich

function state({ messungen = [], oelwechsel = [], fritteusen } = {}) {
  return {
    rev: 1,
    einstellungen: { betriebName: '', betriebAdresse: '', grenzwert: 24, zeitzone: ZONE, kanalzuordnung: null },
    fritteusen: fritteusen ?? [
      { id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true },
      { id: 'f2', name: 'Fritteuse 2', reihenfolge: 2, aktiv: true },
      { id: 'f3', name: 'Fritteuse 3', reihenfolge: 3, aktiv: true },
    ],
    messungen,
    oelwechsel,
    server: { zugangscodeAktiv: false, version: 'test' },
  };
}

let laufNr = 0;
function messung(fritteuseId, zeit, tpm = 18.5, extra = {}) {
  laufNr += 1;
  return { id: `m${laufNr}`, fritteuseId, zeit, tpm, temp: 172, grenzwert: 24, ueberschritten: tpm > 24, quelle: 'bluetooth', erstelltAm: zeit, ...extra };
}

test('anDerReihe: ohne Handwahl die erste offene Fritteuse', () => {
  const liste = fritteusenStatus(state(), JETZT);
  assert.equal(anDerReihe(liste), 'f1');
});

test('anDerReihe: Handwahl hat Vorrang, auch wenn die Fritteuse schon erledigt ist', () => {
  const s = state({ messungen: [messung('f2', '2026-12-01T07:00:00Z')] });
  const liste = fritteusenStatus(s, JETZT);
  assert.equal(anDerReihe(liste, { handwahl: 'f2' }), 'f2');
  assert.equal(anDerReihe(liste, { handwahl: 'f3' }), 'f3');
});

test('anDerReihe: Handwahl einer unbekannten oder inaktiven Fritteuse wird ignoriert', () => {
  const s = state({ fritteusen: [
    { id: 'f1', name: 'A', reihenfolge: 1, aktiv: true },
    { id: 'f2', name: 'B', reihenfolge: 2, aktiv: false },
  ] });
  const liste = fritteusenStatus(s, JETZT);
  assert.equal(anDerReihe(liste, { handwahl: 'f2' }), 'f1');
  assert.equal(anDerReihe(liste, { handwahl: 'gibt-es-nicht' }), 'f1');
});

test('anDerReihe: nach der gemessenen Fritteuse geht es umlaufend zur nächsten offenen', () => {
  const s = state({ messungen: [messung('f2', '2026-12-01T07:00:00Z')] });
  const liste = fritteusenStatus(s, JETZT);
  assert.equal(anDerReihe(liste, { zeiger: 'f2' }), 'f3');
  const s2 = state({ messungen: [messung('f2', '2026-12-01T07:00:00Z'), messung('f3', '2026-12-01T07:01:00Z')] });
  assert.equal(anDerReihe(fritteusenStatus(s2, JETZT), { zeiger: 'f3' }), 'f1');
});

test('anDerReihe: null, wenn alle gemessen sind und keine gewählt ist', () => {
  const s = state({ messungen: ['f1', 'f2', 'f3'].map((f) => messung(f, '2026-12-01T07:00:00Z')) });
  assert.equal(anDerReihe(fritteusenStatus(s, JETZT)), null);
  assert.equal(anDerReihe(fritteusenStatus(s, JETZT), { zeiger: 'f3' }), null);
});

test('Messablauf: drei Messungen nacheinander landen bei f1, f2, f3 – danach «zuordnen»', () => {
  const ablauf = new Messablauf({ jetzt: () => JETZT });
  let s = state();
  for (const erwartet of ['f1', 'f2', 'f3']) {
    const e = ablauf.entscheide(s);
    assert.deepEqual(e, { aktion: 'speichern', fritteuseId: erwartet });
    s = { ...s, messungen: s.messungen.concat([messung(erwartet, '2026-12-01T08:30:00Z')]) };
    ablauf.nachMessung(s, erwartet);
  }
  assert.deepEqual(ablauf.entscheide(s), { aktion: 'zuordnen' });
  assert.equal(ablauf.aktuelle(s), null);
});

test('Messablauf: andere Reihenfolge von Hand – nach f3 folgt f1, dann f2', () => {
  const ablauf = new Messablauf({ jetzt: () => JETZT });
  let s = state();
  ablauf.waehle(s, 'f3');
  assert.equal(ablauf.aktuelle(s), 'f3');
  s = { ...s, messungen: [messung('f3', '2026-12-01T08:30:00Z')] };
  ablauf.nachMessung(s, 'f3');
  assert.equal(ablauf.handwahl, null, 'Handwahl wird nach der Messung aufgehoben');
  assert.equal(ablauf.aktuelle(s), 'f1');
  s = { ...s, messungen: s.messungen.concat([messung('f1', '2026-12-01T08:31:00Z')]) };
  ablauf.nachMessung(s, 'f1');
  assert.equal(ablauf.aktuelle(s), 'f2');
});

test('Messablauf: von Hand gewählte, bereits erledigte Fritteuse bekommt eine weitere Messung', () => {
  const ablauf = new Messablauf({ jetzt: () => JETZT });
  const s = state({ messungen: ['f1', 'f2', 'f3'].map((f) => messung(f, '2026-12-01T07:00:00Z')) });
  assert.deepEqual(ablauf.entscheide(s), { aktion: 'zuordnen' });
  ablauf.waehle(s, 'f2');
  assert.deepEqual(ablauf.entscheide(s), { aktion: 'speichern', fritteuseId: 'f2' });
});

test('Messablauf: misst ein anderes Handy, springt «an der Reihe» automatisch weiter', () => {
  const ablauf = new Messablauf({ jetzt: () => JETZT });
  let s = state();
  assert.equal(ablauf.aktuelle(s), 'f1');
  s = { ...s, messungen: [messung('f1', '2026-12-01T08:00:00Z')] }; // kam über den Server
  assert.equal(ablauf.aktuelle(s), 'f2');
});

test('Messablauf: Handwahl und Zeiger gelten nur für den laufenden Tag', () => {
  let jetzt = new Date('2026-12-01T21:00:00Z'); // 22:00 in Zürich
  const ablauf = new Messablauf({ jetzt: () => jetzt });
  const s = state({ messungen: [messung('f1', '2026-12-01T20:00:00Z'), messung('f2', '2026-12-01T20:05:00Z')] });
  ablauf.nachMessung(s, 'f2');
  ablauf.waehle(s, 'f3');
  assert.equal(ablauf.aktuelle(s), 'f3');
  jetzt = new Date('2026-12-01T23:30:00Z'); // 00:30 am 2. Dezember in Zürich
  assert.equal(ablauf.aktuelle(s), 'f1', 'neuer Tag: alle offen, es beginnt wieder bei der ersten');
  assert.equal(ablauf.handwahl, null);
  assert.equal(ablauf.zeiger, null);
});

test('baueMessung: Datensatz für den Server', () => {
  const m = baueMessung({
    id: 'abc-12345', fritteuseId: 'f2',
    wert: { tpm: 18.46, temp: 171.96, erkennung: 'einzelwert', zeit: new Date('2026-12-01T07:14:03Z') },
    quelle: 'bluetooth', geraeteName: 'T270BT SN:123', visum: ' MK ',
  });
  assert.deepEqual(m, {
    id: 'abc-12345', fritteuseId: 'f2', zeit: '2026-12-01T07:14:03.000Z', tpm: 18.5, temp: 172,
    quelle: 'bluetooth', erkennung: 'einzelwert', geraet: 'T270BT SN:123', visum: 'MK',
  });
});

test('baueMessung: von Hand ohne Temperatur, ohne Gerät und ohne leeres Visum', () => {
  const m = baueMessung({
    id: 'abc-12345', fritteuseId: 'f1', wert: { tpm: 20, temp: null, zeit: new Date('2026-12-01T07:14:00Z') },
    quelle: 'manuell', geraeteName: 'T270BT', visum: '',
  });
  assert.deepEqual(m, { id: 'abc-12345', fritteuseId: 'f1', zeit: '2026-12-01T07:14:00.000Z', tpm: 20, temp: null, quelle: 'manuell' });
});

test('baueMessung: zu lange Texte werden auf die Grenzen des Servers gekürzt', () => {
  const m = baueMessung({
    id: 'abc-12345', fritteuseId: 'f1', wert: { tpm: 20, temp: 170, erkennung: 'x'.repeat(40), zeit: new Date('2026-12-01T07:14:00Z') },
    quelle: 'simulator', geraeteName: 'g'.repeat(100), visum: 'v'.repeat(30),
  });
  assert.equal(m.erkennung.length, 20);
  assert.equal(m.geraet.length, 60);
  assert.equal(m.visum.length, 12);
});

test('baueOelwechsel: leere Felder werden weggelassen', () => {
  assert.deepEqual(
    baueOelwechsel({ id: 'o-1234567', fritteuseId: 'f3', zeit: new Date('2026-12-01T08:00:00Z'), visum: '', bemerkung: '  ' }),
    { id: 'o-1234567', fritteuseId: 'f3', zeit: '2026-12-01T08:00:00.000Z' });
  assert.deepEqual(
    baueOelwechsel({ id: 'o-1234567', fritteuseId: 'f3', zeit: '2026-12-01T08:00:00Z', visum: 'MK', bemerkung: ' Öl ersetzt ' }),
    { id: 'o-1234567', fritteuseId: 'f3', zeit: '2026-12-01T08:00:00.000Z', visum: 'MK', bemerkung: 'Öl ersetzt' });
});

test('quelleFuer: Simulator-Messungen sind Testdaten', () => {
  assert.equal(quelleFuer(true), 'simulator');
  assert.equal(quelleFuer(false), 'bluetooth');
});

test('Texte: Schweizer Schreibweise mit Punkt und einer Nachkommastelle', () => {
  assert.equal(werteText(18.5, 172), '18.5 % TPM · 172.0 °C');
  assert.equal(werteText(18, null), '18.0 % TPM');
  assert.equal(meldungGespeichert('Fritteuse 1', { tpm: 18.5, temp: 172 }), 'Fritteuse 1 gespeichert: 18.5 % TPM · 172.0 °C');
  assert.equal(alarmText('Fritteuse 2', { tpm: 26.5, grenzwert: 24 }), 'Fritteuse 2: 26.5 % TPM – Grenzwert 24.0 % überschritten');
  assert.equal(
    warnungText({ tpm: 26.5, grenzwert: 24, zeit: '2026-12-01T07:14:00Z' }, ZONE),
    '26.5 % TPM am 01.12.2026 – Grenzwert 24.0 % überschritten');
});

test('Texte enthalten kein «ß»', () => {
  const texte = [
    werteText(1, 50), meldungGespeichert('F', { tpm: 1, temp: 50 }), alarmText('F', { tpm: 30, grenzwert: 24 }),
    zuordnungText(null), zuordnungText({ tpm: 'a', temp: 'b', bestaetigt: true }),
    fortschritt([]).text, pruefeHandwerte('', '').fehler, pruefeHandwerte('5', '10').fehler,
    zeitAusEingabe('', JETZT).fehler,
  ];
  for (const t of texte) assert.ok(!t.includes('ß'), t);
});

test('lokalUeberschritten: strikt grösser als der Grenzwert, nach Rundung auf eine Stelle', () => {
  assert.equal(lokalUeberschritten(24, { grenzwert: 24 }), false);
  assert.equal(lokalUeberschritten(24.04, { grenzwert: 24 }), false);
  assert.equal(lokalUeberschritten(24.06, { grenzwert: 24 }), true);
  assert.equal(lokalUeberschritten(24.1, { grenzwert: 24 }), true);
});

test('fortschritt: Text und Zahlen', () => {
  const s = state({ messungen: [messung('f1', '2026-12-01T07:00:00Z')] });
  assert.deepEqual(fortschritt(fritteusenStatus(s, JETZT)), { gesamt: 3, erledigt: 1, alle: false, text: 'Heute: 1 von 3 gemessen' });
  const alle = state({ messungen: ['f1', 'f2', 'f3'].map((f) => messung(f, '2026-12-01T07:00:00Z')) });
  assert.deepEqual(fortschritt(fritteusenStatus(alle, JETZT)), { gesamt: 3, erledigt: 3, alle: true, text: 'Alle Fritteusen sind heute gemessen' });
  assert.equal(fortschritt([]).alle, false);
});

test('gleicheZuordnung: verglichen werden nur die Kanäle', () => {
  assert.equal(gleicheZuordnung(null, null), true);
  assert.equal(gleicheZuordnung(null, undefined), true);
  assert.equal(gleicheZuordnung(null, { tpm: 'a', temp: 'b' }), false);
  assert.equal(gleicheZuordnung({ tpm: 'a', temp: 'b', bestaetigt: false }, { tpm: 'a', temp: 'b', bestaetigt: true, art: 'name' }), true);
  assert.equal(gleicheZuordnung({ tpm: 'a', temp: 'b' }, { tpm: 'b', temp: 'a' }), false);
});

test('pruefungNoetig: nur für Gerätewerte und nur solange die Zuordnung unbestätigt ist', () => {
  const erkannt = { tpm: 'a', temp: 'b', bestaetigt: false };
  assert.equal(pruefungNoetig(erkannt, 'bluetooth'), true);
  assert.equal(pruefungNoetig(erkannt, 'simulator'), true);
  assert.equal(pruefungNoetig(erkannt, 'manuell'), false);
  assert.equal(pruefungNoetig({ ...erkannt, bestaetigt: true }, 'bluetooth'), false);
  assert.equal(pruefungNoetig(null, 'bluetooth'), false);
});

test('zuordnungText', () => {
  assert.match(zuordnungText(null), /Noch nicht zugeordnet/);
  assert.equal(zuordnungText({ tpm: 'TPM', temp: 'Temperature', bestaetigt: false }), 'TPM = TPM, Temperatur = Temperature (automatisch erkannt)');
  assert.equal(zuordnungText({ tpm: 'X#65', temp: 'X#3', bestaetigt: true }), 'TPM = X#65, Temperatur = X#3 (bestätigt)');
});

test('zeitAusEingabe: laufende Minute ergibt den genauen aktuellen Zeitpunkt', () => {
  const jetzt = new Date(2026, 11, 1, 8, 14, 37, 250);
  const r = zeitAusEingabe(fuerDatetimeLocal(jetzt), jetzt);
  assert.equal(r.zeit.getTime(), jetzt.getTime());
});

test('zeitAusEingabe: Ölwechsel in einer früheren Minute zählt bis zum Ende dieser Minute', () => {
  const jetzt = new Date(2026, 11, 1, 8, 20, 5);
  const r = zeitAusEingabe('2026-12-01T08:14', jetzt, { endeDerMinute: true });
  assert.equal(r.zeit.getTime(), new Date(2026, 11, 1, 8, 14, 59).getTime());
  // ... und liegt damit nach einer Messung aus derselben Minute
  assert.ok(r.zeit.getTime() > new Date(2026, 11, 1, 8, 14, 30).getTime());
  const messzeit = zeitAusEingabe('2026-12-01T08:14', jetzt);
  assert.equal(messzeit.zeit.getTime(), new Date(2026, 11, 1, 8, 14, 0).getTime());
});

test('zeitAusEingabe: Zukunft, leere und zu alte Angaben werden abgelehnt', () => {
  const jetzt = new Date(2026, 11, 1, 8, 20, 5);
  assert.ok(zeitAusEingabe('2026-12-01T08:21', jetzt).fehler);
  assert.ok(zeitAusEingabe('2026-12-02T08:00', jetzt, { endeDerMinute: true }).fehler);
  assert.ok(zeitAusEingabe('', jetzt).fehler);
  assert.ok(zeitAusEingabe('unsinn', jetzt).fehler);
  assert.ok(zeitAusEingabe('2019-12-31T23:59', jetzt).fehler);
  assert.ok(zeitAusEingabe('2026-11-30T23:59', jetzt).zeit instanceof Date);
});

test('pruefeHandwerte: TPM Pflicht 0–40, Temperatur freiwillig 40–200, Komma erlaubt', () => {
  assert.deepEqual(pruefeHandwerte('18,5', ''), { tpm: 18.5, temp: null });
  assert.deepEqual(pruefeHandwerte('18.46', '171.96'), { tpm: 18.5, temp: 172 });
  assert.deepEqual(pruefeHandwerte('0', '40'), { tpm: 0, temp: 40 });
  assert.deepEqual(pruefeHandwerte('40', '200'), { tpm: 40, temp: 200 });
  assert.ok(pruefeHandwerte('', '170').fehler);
  assert.ok(pruefeHandwerte('abc', '').fehler);
  assert.ok(pruefeHandwerte('40.1', '').fehler);
  assert.ok(pruefeHandwerte('-1', '').fehler);
  assert.ok(pruefeHandwerte('20', '39.9').fehler);
  assert.ok(pruefeHandwerte('20', '201').fehler);
});

// ---------------------------------------------------------------- Sicherheitsnetz Kanalzuordnung

test('zuordnungVerfehlt: gespeicherte Zuordnung nennt Kanäle, die das Gerät nicht sendet', () => {
  const t = 1_000_000;
  const kanal = (id, wert, extra = {}) => ({ schluessel: `Measurement.Values#${id}`, name: 'Measurement.Values', id, wert, status: 0x0100, t, ...extra });
  const benannt = (name, wert, extra = {}) => ({ schluessel: name, name, id: null, wert, status: 0x0100, t, ...extra });
  const fremd = { tpm: 'Foo#1', temp: 'Foo#2', bestaetigt: true };
  const passend = { tpm: 'Measurement.Values#65', temp: 'Measurement.Values#3', bestaetigt: true };
  const werte = [kanal(65, 18.5), kanal(3, 172), kanal(38, 87, { status: 0 })];

  // Messwerte kommen an, aber auf anderen Kanälen als gespeichert -> verfehlt
  assert.equal(zuordnungVerfehlt(werte, fremd, t + 500), true);
  assert.equal(zuordnungVerfehlt([benannt('TPM', 18.5), benannt('Temperature', 172)], fremd, t + 500), true);
  // passende Zuordnung, keine Zuordnung oder gar keine Werte -> alles in Ordnung
  assert.equal(zuordnungVerfehlt(werte, passend, t + 500), false);
  assert.equal(zuordnungVerfehlt(werte, null, t + 500), false);
  assert.equal(zuordnungVerfehlt([], fremd, t + 500), false);
  assert.equal(zuordnungVerfehlt(undefined, fremd, t + 500), false);
  // ein zugeordneter Kanal wurde irgendwann gemeldet (auch als «kein Wert») -> Zuordnung gehört zu diesem Gerät
  assert.equal(zuordnungVerfehlt([...werte, { schluessel: 'Foo#1', name: 'Foo', id: 1, wert: 0, status: 0x0800, t: t - 60000 }], fremd, t + 500), false);
  // veraltete Werte, «kein Messwert» und nur ein Wertebereich zählen nicht als laufende Messung
  assert.equal(zuordnungVerfehlt(werte, fremd, t + 60000), false);
  assert.equal(zuordnungVerfehlt([kanal(65, 0, { status: 0x0800 }), kanal(3, 0, { status: 0x0800 }), kanal(38, 87, { status: 0 })], fremd, t + 500), false);
  assert.equal(zuordnungVerfehlt([kanal(65, 18.5), kanal(66, 20.1)], fremd, t + 500), false);
  // Batterie, Grenzwerte und Ähnliches sind keine Messwerte: Batterie 87 % + Alarmgrenze 24 % lösen nichts aus
  assert.equal(zuordnungVerfehlt([kanal(38, 87, { status: 0 }), kanal(39, 24)], fremd, t + 500), false);
  assert.equal(zuordnungVerfehlt([benannt('Battery', 87), benannt('AlarmLimit', 24)], fremd, t + 500), false);
});
