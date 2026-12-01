// Tests der DOM-freien Logik hinter den Ansichten «Verlauf» und «Export».
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baueVerlauf, gruppiereNachTag, filterFritteusen, fritteusenName, quelleText, SEITENGROESSE,
} from '../public/js/ui/verlauf-logik.js';
import {
  zeitraumFuer, standardZeitraum, pruefeZeitraum, zaehleEintraege, zaehlText, wochentag, SCHNELLWAHLEN,
} from '../public/js/ui/export-logik.js';

const ZONE = 'Europe/Zurich';

function state(extra = {}) {
  return {
    rev: 1,
    einstellungen: { betriebName: '', betriebAdresse: '', grenzwert: 24, zeitzone: ZONE, kanalzuordnung: null },
    fritteusen: [
      { id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true },
      { id: 'f2', name: 'Fritteuse 2', reihenfolge: 2, aktiv: true },
      { id: 'alt', name: 'Alte Fritteuse', reihenfolge: 3, aktiv: false },
      { id: 'leer', name: 'Nie benutzt', reihenfolge: 4, aktiv: false },
    ],
    messungen: [
      { id: 'm1', fritteuseId: 'f1', zeit: '2026-11-30T07:00:00.000Z', tpm: 18, temp: 170, grenzwert: 24, ueberschritten: false, quelle: 'bluetooth' },
      { id: 'm2', fritteuseId: 'f2', zeit: '2026-11-30T22:30:00.000Z', tpm: 25, temp: 171, grenzwert: 24, ueberschritten: true, quelle: 'bluetooth' }, // 23:30 Ortszeit
      { id: 'm3', fritteuseId: 'f1', zeit: '2026-11-30T23:30:00.000Z', tpm: 19, temp: 172, grenzwert: 24, ueberschritten: false, quelle: 'manuell' },  // 00:30 am 1.12.
      { id: 'm4', fritteuseId: 'alt', zeit: '2026-12-01T08:00:00.000Z', tpm: 20, temp: 173, grenzwert: 24, ueberschritten: false, quelle: 'simulator' },
      { id: 'm5', fritteuseId: 'f1', zeit: '2026-12-01T08:00:00.000Z', tpm: 21, temp: 174, grenzwert: 24, ueberschritten: false, quelle: 'bluetooth', _ausstehend: true },
    ],
    oelwechsel: [
      { id: 'o1', fritteuseId: 'f2', zeit: '2026-12-01T08:00:00.000Z', bemerkung: 'ersetzt' },
      { id: 'o2', fritteuseId: 'weg', zeit: '2026-10-01T08:00:00.000Z' },
    ],
    server: { zugangscodeAktiv: false, version: 'test' },
    ...extra,
  };
}

// ---------------------------------------------------------------- Verlauf

test('baueVerlauf: Messungen und Ölwechsel gemischt, neueste zuerst', () => {
  const liste = baueVerlauf(state());
  assert.deepEqual(liste.map((e) => e.id), ['o1', 'm4', 'm5', 'm3', 'm2', 'm1', 'o2']);
  assert.equal(liste[0].art, 'oelwechsel');
  assert.equal(liste[0].fritteuseName, 'Fritteuse 2');
  assert.equal(liste[1].fritteuseName, 'Alte Fritteuse', 'inaktive Fritteusen behalten ihren Namen');
  assert.equal(liste[2].ausstehend, true);
  assert.equal(liste[3].ausstehend, false);
  assert.equal(liste[6].fritteuseName, 'Unbekannte Fritteuse');
});

test('baueVerlauf: Filter nach Fritteuse', () => {
  assert.deepEqual(baueVerlauf(state(), { fritteuseId: 'f1' }).map((e) => e.id), ['m5', 'm3', 'm1']);
  assert.deepEqual(baueVerlauf(state(), { fritteuseId: 'f2' }).map((e) => e.id), ['o1', 'm2']);
  assert.deepEqual(baueVerlauf(state(), { fritteuseId: 'leer' }), []);
});

test('gruppiereNachTag: Tagesgrenze in der Betriebs-Zeitzone, nicht in UTC', () => {
  const gruppen = gruppiereNachTag(baueVerlauf(state()), ZONE);
  assert.deepEqual(gruppen.map((g) => [g.tag, g.eintraege.map((e) => e.id)]), [
    ['2026-12-01', ['o1', 'm4', 'm5', 'm3']],
    ['2026-11-30', ['m2', 'm1']],
    ['2026-10-01', ['o2']],
  ]);
});

test('filterFritteusen: aktive zuerst, inaktive nur mit Einträgen', () => {
  assert.deepEqual(filterFritteusen(state()).map((f) => f.id), ['f1', 'f2', 'alt']);
});

test('fritteusenName / quelleText', () => {
  assert.equal(fritteusenName(state(), 'alt'), 'Alte Fritteuse');
  assert.equal(fritteusenName(state(), 'x'), 'Unbekannte Fritteuse');
  assert.equal(quelleText('bluetooth'), 'Bluetooth');
  assert.equal(quelleText('manuell'), 'Von Hand');
  assert.match(quelleText('simulator'), /Test/);
  assert.equal(SEITENGROESSE, 150);
});

// ---------------------------------------------------------------- Export

test('wochentag: Montag = 0 … Sonntag = 6', () => {
  assert.equal(wochentag('2026-11-30'), 0); // Montag
  assert.equal(wochentag('2026-12-01'), 1); // Dienstag
  assert.equal(wochentag('2026-12-06'), 6); // Sonntag
});

test('zeitraumFuer: alle Schnellwahlen', () => {
  const heute = '2026-12-01'; // Dienstag
  assert.deepEqual(zeitraumFuer('heute', heute), { von: '2026-12-01', bis: '2026-12-01' });
  assert.deepEqual(zeitraumFuer('woche', heute), { von: '2026-11-30', bis: '2026-12-01' });
  assert.deepEqual(zeitraumFuer('monat', heute), { von: '2026-12-01', bis: '2026-12-01' });
  assert.deepEqual(zeitraumFuer('letzter-monat', heute), { von: '2026-11-01', bis: '2026-11-30' });
  assert.deepEqual(zeitraumFuer('jahr', heute), { von: '2026-01-01', bis: '2026-12-01' });
  for (const w of SCHNELLWAHLEN) assert.equal(pruefeZeitraum(...Object.values(zeitraumFuer(w.id, heute))).ok, true, w.id);
});

test('zeitraumFuer: Jahreswechsel, Schaltjahr und Wochenanfang am Montag', () => {
  assert.deepEqual(zeitraumFuer('letzter-monat', '2027-01-15'), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(zeitraumFuer('letzter-monat', '2028-03-10'), { von: '2028-02-01', bis: '2028-02-29' });
  assert.deepEqual(zeitraumFuer('letzter-monat', '2027-03-31'), { von: '2027-02-01', bis: '2027-02-28' });
  assert.deepEqual(zeitraumFuer('woche', '2026-11-30'), { von: '2026-11-30', bis: '2026-11-30' });
  assert.deepEqual(zeitraumFuer('woche', '2027-01-03'), { von: '2026-12-28', bis: '2027-01-03' }); // Sonntag
});

test('standardZeitraum: erster des Monats bis heute – in der Betriebs-Zeitzone', () => {
  // 30.11. 23:30 UTC ist in Zürich bereits der 1. Dezember
  assert.deepEqual(standardZeitraum(new Date('2026-11-30T23:30:00Z'), ZONE), { von: '2026-12-01', bis: '2026-12-01' });
  assert.deepEqual(standardZeitraum(new Date('2026-12-15T10:00:00Z'), ZONE), { von: '2026-12-01', bis: '2026-12-15' });
});

test('pruefeZeitraum', () => {
  assert.deepEqual(pruefeZeitraum('2026-12-01', '2026-12-31'), { ok: true });
  assert.deepEqual(pruefeZeitraum('2026-12-01', '2026-12-01'), { ok: true });
  assert.equal(pruefeZeitraum('2026-12-02', '2026-12-01').ok, false);
  assert.match(pruefeZeitraum('2026-12-02', '2026-12-01').fehler, /«Von» darf nicht nach «Bis»/);
  assert.equal(pruefeZeitraum('', '2026-12-01').ok, false);
  assert.equal(pruefeZeitraum('2026-02-30', '2026-12-01').ok, false);
  assert.equal(pruefeZeitraum('2010-01-01', '2026-12-01').ok, false, 'zu lange Spanne');
});

test('zaehleEintraege: Tagesgrenze in Ortszeit, ohne Testdaten, Ausstehende getrennt', () => {
  const s = state();
  // 30. November: m1 (08:00) und m2 (23:30) – m3 gehört schon zum 1. Dezember
  assert.deepEqual(zaehleEintraege(s, '2026-11-30', '2026-11-30'), { messungen: 2, oelwechsel: 0, ueberschritten: 1, ausstehend: 0, test: 0 });
  // 1. Dezember: m3 zählt, m4 ist Simulator, m5 noch nicht übertragen, o1 Ölwechsel
  assert.deepEqual(zaehleEintraege(s, '2026-12-01', '2026-12-01'), { messungen: 1, oelwechsel: 1, ueberschritten: 0, ausstehend: 1, test: 1 });
  assert.deepEqual(zaehleEintraege(s, '2026-01-01', '2026-12-31'), { messungen: 3, oelwechsel: 2, ueberschritten: 1, ausstehend: 1, test: 1 });
  assert.deepEqual(zaehleEintraege(s, '2025-01-01', '2025-12-31'), { messungen: 0, oelwechsel: 0, ueberschritten: 0, ausstehend: 0, test: 0 });
});

test('zaehlText: Einzahl und Mehrzahl', () => {
  assert.equal(zaehlText({ messungen: 1, oelwechsel: 1 }), '1 Messung und 1 Ölwechsel');
  assert.equal(zaehlText({ messungen: 12, oelwechsel: 0 }), '12 Messungen und 0 Ölwechsel');
  assert.equal(zaehlText({ messungen: 0, oelwechsel: 3 }), '0 Messungen und 3 Ölwechsel');
});
