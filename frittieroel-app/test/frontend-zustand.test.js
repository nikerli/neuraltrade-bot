// Tests des lokalen Zustands: SSE-Abgleich, Outbox (offline-sicher), Zwischenspeicher – ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Zustand, neueId, leererState, istState, setzeEin, entferne, wendeInhaltAn, wendeEreignisAn,
  lokalerEintrag, mitAusstehenden, outboxEntscheid, leseOutbox, syncStatus,
  SCHLUESSEL_STATE, SCHLUESSEL_OUTBOX,
} from '../public/js/zustand.js';
import { fritteusenStatus } from '../public/js/shared/status.js';

// ---------------------------------------------------------------- Hilfen

function serverState(rev = 5, extra = {}) {
  return {
    rev,
    einstellungen: { betriebName: 'Testbetrieb', betriebAdresse: '', grenzwert: 24, zeitzone: 'Europe/Zurich', kanalzuordnung: null },
    fritteusen: [
      { id: 'f1', name: 'Fritteuse 1', reihenfolge: 1, aktiv: true },
      { id: 'f2', name: 'Fritteuse 2', reihenfolge: 2, aktiv: true },
      { id: 'f3', name: 'Fritteuse 3', reihenfolge: 3, aktiv: true },
    ],
    messungen: [],
    oelwechsel: [],
    server: { zugangscodeAktiv: false, version: 'test' },
    ...extra,
  };
}

function speicherAttrappe(anfang = {}) {
  const daten = new Map(Object.entries(anfang));
  return {
    daten,
    getItem: (k) => (daten.has(k) ? daten.get(k) : null),
    setItem: (k, v) => { daten.set(k, String(v)); },
    removeItem: (k) => { daten.delete(k); },
  };
}

const netzFehler = () => Object.assign(new Error('Keine Verbindung zum Server.'), { netzwerk: true, status: 0 });
const httpFehler = (status, text = 'Fehler', vomServer = true) => Object.assign(new Error(text), { netzwerk: false, status, vomServer });

/** Server-Attrappe mit demselben Verhalten wie die echte API (idempotent, rev + 1 je Änderung). */
function apiAttrappe(start = serverState()) {
  const api = {
    server: structuredClone(start),
    offline: false,
    naechsterFehler: null,   // einmaliger Fehler für die nächste Änderung
    aufrufe: [],
    ereignisse: null,        // { aufBereit, aufAenderung, aufFehler } nach oeffneEreignisse
    geschlossen: false,
    async state() {
      api.aufrufe.push('state');
      if (api.offline) throw netzFehler();
      return structuredClone(api.server);
    },
    async gesund() {
      if (api.offline) throw netzFehler();
      return { ok: true };
    },
    async messungAnlegen(m) {
      api.aufrufe.push(`messung:${m.id}`);
      if (api.offline) throw netzFehler();
      if (api.naechsterFehler) { const f = api.naechsterFehler; api.naechsterFehler = null; throw f; }
      const vorhanden = api.server.messungen.find((x) => x.id === m.id);
      if (vorhanden) return { messung: structuredClone(vorhanden), rev: api.server.rev };
      const messung = { ...m, grenzwert: api.server.einstellungen.grenzwert, ueberschritten: m.tpm > api.server.einstellungen.grenzwert, erstelltAm: '2026-12-01T08:00:00.000Z', vomServer: true };
      api.server.messungen.push(messung);
      api.server.rev += 1;
      return { messung: structuredClone(messung), rev: api.server.rev };
    },
    async oelwechselAnlegen(o) {
      api.aufrufe.push(`oelwechsel:${o.id}`);
      if (api.offline) throw netzFehler();
      if (api.naechsterFehler) { const f = api.naechsterFehler; api.naechsterFehler = null; throw f; }
      const oelwechsel = { ...o, erstelltAm: '2026-12-01T08:00:00.000Z' };
      api.server.oelwechsel.push(oelwechsel);
      api.server.rev += 1;
      return { oelwechsel: structuredClone(oelwechsel), rev: api.server.rev };
    },
    async messungAendern(id, { fritteuseId }) {
      if (api.offline) throw netzFehler();
      const m = api.server.messungen.find((x) => x.id === id);
      if (!m) throw httpFehler(404, 'Messung nicht gefunden');
      m.fritteuseId = fritteuseId;
      m.geaendertAm = '2026-12-01T09:00:00.000Z';
      api.server.rev += 1;
      return { messung: structuredClone(m), rev: api.server.rev };
    },
    async messungLoeschen(id) {
      if (api.offline) throw netzFehler();
      api.server.messungen = api.server.messungen.filter((x) => x.id !== id);
      api.server.rev += 1;
      return { ok: true, rev: api.server.rev };
    },
    async oelwechselLoeschen(id) {
      if (api.offline) throw netzFehler();
      api.server.oelwechsel = api.server.oelwechsel.filter((x) => x.id !== id);
      api.server.rev += 1;
      return { ok: true, rev: api.server.rev };
    },
    async einstellungenSpeichern(teil) {
      if (api.offline) throw netzFehler();
      Object.assign(api.server.einstellungen, teil);
      api.server.rev += 1;
      return { einstellungen: structuredClone(api.server.einstellungen), rev: api.server.rev };
    },
    async fritteusenSpeichern(liste) {
      if (api.offline) throw netzFehler();
      api.server.fritteusen = liste.map((f, i) => ({ id: f.id ?? `neu${i}`, name: f.name, reihenfolge: i + 1, aktiv: f.aktiv !== false }));
      api.server.rev += 1;
      return { fritteusen: structuredClone(api.server.fritteusen), rev: api.server.rev };
    },
    async wiederherstellen() {
      if (api.offline) throw netzFehler();
      api.server.rev += 1;
      return { ok: true, rev: api.server.rev };
    },
    oeffneEreignisse(rueckrufe) {
      api.ereignisse = rueckrufe;
      api.geschlossen = false;
      return { schliessen: () => { api.geschlossen = true; }, geschlossen: () => api.geschlossen };
    },
  };
  return api;
}

function neuerZustand({ api = apiAttrappe(), speicher = speicherAttrappe() } = {}) {
  const zustand = new Zustand({ api, speicher, cacheVerzoegerungMs: 0, wiederholenMs: 3600000, jetzt: () => new Date('2026-12-01T08:00:00Z') });
  return { zustand, api, speicher };
}

const messDaten = (id, fritteuseId = 'f1', tpm = 18.5) => ({
  id, fritteuseId, zeit: '2026-12-01T07:14:00.000Z', tpm, temp: 172, quelle: 'bluetooth',
});

// ---------------------------------------------------------------- reine Funktionen

test('neueId: gültige, unterschiedliche UUIDs – auch ohne crypto.randomUUID (http im LAN)', () => {
  const muster = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const a = neueId();
  assert.match(a, muster);
  const ohneUuid = { getRandomValues: (b) => globalThis.crypto.getRandomValues(b) };
  const b = neueId(ohneUuid);
  const c = neueId(ohneUuid);
  assert.match(b, muster);
  assert.notEqual(b, c);
  assert.match(neueId(null), muster);
  assert.match(a, /^[A-Za-z0-9_-]{8,64}$/, 'passt zur id-Regel des Servers');
});

test('istState / leererState', () => {
  assert.equal(istState(leererState()), true);
  assert.equal(istState(null), false);
  assert.equal(istState({ rev: 1 }), false);
  assert.equal(istState({ ...leererState(), messungen: 'x' }), false);
});

test('setzeEin / entferne ändern die Ausgangsliste nicht', () => {
  const liste = [{ id: 'a', w: 1 }, { id: 'b', w: 2 }];
  assert.deepEqual(setzeEin(liste, { id: 'b', w: 3 }), [{ id: 'a', w: 1 }, { id: 'b', w: 3 }]);
  assert.deepEqual(setzeEin(liste, { id: 'c', w: 4 }).map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(entferne(liste, 'a'), [{ id: 'b', w: 2 }]);
  assert.equal(liste.length, 2);
  assert.equal(liste[1].w, 2);
});

test('wendeEreignisAn: lückenlose Änderungen werden übernommen', () => {
  let s = serverState(5);
  let r = wendeEreignisAn(s, { rev: 6, typ: 'messung', aktion: 'upsert', daten: { id: 'm1', fritteuseId: 'f1', tpm: 20 } });
  assert.equal(r.neuLaden, false);
  assert.equal(r.state.rev, 6);
  assert.equal(r.state.messungen.length, 1);
  assert.equal(s.messungen.length, 0, 'Ausgangszustand bleibt unverändert');
  s = r.state;
  r = wendeEreignisAn(s, { rev: 7, typ: 'messung', aktion: 'upsert', daten: { id: 'm1', fritteuseId: 'f2', tpm: 20 } });
  assert.equal(r.state.messungen.length, 1);
  assert.equal(r.state.messungen[0].fritteuseId, 'f2');
  r = wendeEreignisAn(r.state, { rev: 8, typ: 'oelwechsel', aktion: 'upsert', daten: { id: 'o1', fritteuseId: 'f1' } });
  assert.equal(r.state.oelwechsel.length, 1);
  r = wendeEreignisAn(r.state, { rev: 9, typ: 'messung', aktion: 'loeschen', daten: { id: 'm1' } });
  assert.equal(r.state.messungen.length, 0);
  r = wendeEreignisAn(r.state, { rev: 10, typ: 'einstellungen', aktion: 'upsert', daten: { ...s.einstellungen, grenzwert: 22 } });
  assert.equal(r.state.einstellungen.grenzwert, 22);
  r = wendeEreignisAn(r.state, { rev: 11, typ: 'fritteusen', aktion: 'upsert', daten: [{ id: 'f1', name: 'Neu', reihenfolge: 1, aktiv: true }] });
  assert.deepEqual(r.state.fritteusen.map((f) => f.name), ['Neu']);
  assert.equal(r.state.rev, 11);
});

test('wendeEreignisAn: Lücke, «alles», unbekannter Typ und defekte Ereignisse verlangen Neuladen', () => {
  const s = serverState(5);
  assert.equal(wendeEreignisAn(s, { rev: 7, typ: 'messung', aktion: 'upsert', daten: { id: 'm1' } }).neuLaden, true);
  assert.equal(wendeEreignisAn(s, { rev: 6, typ: 'alles', aktion: 'neu-laden', daten: null }).neuLaden, true);
  assert.equal(wendeEreignisAn(s, { rev: 6, typ: 'neuartig', aktion: 'upsert', daten: {} }).neuLaden, true);
  assert.equal(wendeEreignisAn(s, null).neuLaden, true);
  assert.equal(wendeEreignisAn(s, { typ: 'messung' }).neuLaden, true);
  assert.equal(wendeEreignisAn(s, { rev: 7, typ: 'messung', aktion: 'upsert', daten: { id: 'm1' } }).state, s);
});

test('wendeEreignisAn: bereits enthaltene Revisionen werden still übergangen', () => {
  const s = serverState(5);
  const r = wendeEreignisAn(s, { rev: 5, typ: 'messung', aktion: 'upsert', daten: { id: 'm1' } });
  assert.equal(r.neuLaden, false);
  assert.equal(r.state, s);
  assert.equal(wendeEreignisAn(s, { rev: 3, typ: 'alles' }).neuLaden, true, '«alles» lädt immer neu');
});

test('wendeInhaltAn: unbekannte Kombination ergibt null', () => {
  assert.equal(wendeInhaltAn(serverState(), { typ: 'messung', aktion: 'unbekannt', daten: {} }), null);
  assert.equal(wendeInhaltAn(serverState(), { typ: 'fritteusen', aktion: 'upsert', daten: 'keine Liste' }), null);
});

test('lokalerEintrag: Grenzwert und «überschritten» werden lokal gestempelt', () => {
  const e = { grenzwert: 24 };
  const jetzt = new Date('2026-12-01T08:00:00Z');
  const ok = lokalerEintrag('messung', messDaten('m1', 'f1', 24), e, jetzt);
  assert.equal(ok.grenzwert, 24);
  assert.equal(ok.ueberschritten, false, 'genau auf dem Grenzwert ist nicht überschritten');
  assert.equal(ok.erstelltAm, '2026-12-01T08:00:00.000Z');
  const hoch = lokalerEintrag('messung', messDaten('m2', 'f1', 24.06), e, jetzt);
  assert.equal(hoch.tpm, 24.1);
  assert.equal(hoch.ueberschritten, true);
  const strenger = lokalerEintrag('messung', messDaten('m3', 'f1', 23), { grenzwert: 22 }, jetzt);
  assert.equal(strenger.ueberschritten, true);
  const hand = lokalerEintrag('messung', { ...messDaten('m4'), temp: null, quelle: 'manuell' }, e, jetzt);
  assert.equal(hand.temp, null);
  const oel = lokalerEintrag('oelwechsel', { id: 'o1', fritteuseId: 'f1', zeit: '2026-12-01T07:00:00.000Z' }, e, jetzt);
  assert.deepEqual(oel, { id: 'o1', fritteuseId: 'f1', zeit: '2026-12-01T07:00:00.000Z', erstelltAm: '2026-12-01T08:00:00.000Z' });
});

test('mitAusstehenden: Outbox-Einträge erscheinen markiert, aber nie doppelt', () => {
  const lokal = lokalerEintrag('messung', messDaten('m1'), { grenzwert: 24 });
  const outbox = [{ art: 'messung', daten: messDaten('m1'), lokal }];
  const leer = serverState(5);
  const sicht = mitAusstehenden(leer, outbox);
  assert.equal(sicht.messungen.length, 1);
  assert.equal(sicht.messungen[0]._ausstehend, true);
  assert.equal(leer.messungen.length, 0);
  // Der Server kennt den Eintrag schon (Antwort kam, Outbox noch nicht geleert): Server-Fassung gewinnt.
  const mitServer = serverState(6, { messungen: [{ ...lokal, vomServer: true }] });
  const sicht2 = mitAusstehenden(mitServer, outbox);
  assert.equal(sicht2.messungen.length, 1);
  assert.equal(sicht2.messungen[0].vomServer, true);
  assert.equal(sicht2.messungen[0]._ausstehend, undefined);
  assert.equal(mitAusstehenden(leer, []), leer);
});

test('mitAusstehenden: eine offline erfasste Messung zählt sofort als «heute gemessen»', () => {
  const lokal = lokalerEintrag('messung', messDaten('m1', 'f1'), { grenzwert: 24 });
  const sicht = mitAusstehenden(serverState(), [{ art: 'messung', daten: messDaten('m1', 'f1'), lokal }]);
  const status = fritteusenStatus(sicht, new Date('2026-12-01T09:00:00Z'));
  assert.equal(status[0].erledigt, true);
  assert.equal(status[1].erledigt, false);
});

test('outboxEntscheid', () => {
  assert.equal(outboxEntscheid(netzFehler()), 'behalten');
  assert.equal(outboxEntscheid(httpFehler(500)), 'behalten');
  assert.equal(outboxEntscheid(httpFehler(503)), 'behalten');
  assert.equal(outboxEntscheid(httpFehler(429)), 'behalten');
  assert.equal(outboxEntscheid(httpFehler(401)), 'anmelden');
  assert.equal(outboxEntscheid(httpFehler(400)), 'verwerfen');
  assert.equal(outboxEntscheid(httpFehler(404)), 'verwerfen');
  assert.equal(outboxEntscheid(httpFehler(413)), 'verwerfen');
  assert.equal(outboxEntscheid(httpFehler(404, 'Application not found', false)), 'behalten', 'Fehlerseite eines Proxys: Messung behalten');
  assert.equal(outboxEntscheid(httpFehler(400, 'Bad Request', false)), 'behalten');
  assert.equal(outboxEntscheid(httpFehler(403)), 'behalten', 'Herkunftsprüfung: Messung nicht verlieren');
  assert.equal(outboxEntscheid(new Error('irgendwas')), 'behalten');
  assert.equal(outboxEntscheid(undefined), 'behalten');
});

test('leseOutbox: defekter Speicherinhalt führt nie zu einem Absturz', () => {
  assert.deepEqual(leseOutbox(null), []);
  assert.deepEqual(leseOutbox('kein json'), []);
  assert.deepEqual(leseOutbox('{"a":1}'), []);
  const gut = { art: 'messung', daten: { id: 'm1' }, lokal: { id: 'm1' } };
  assert.deepEqual(leseOutbox(JSON.stringify([gut, null, { art: 'x' }, { art: 'messung', daten: { id: 'a' }, lokal: { id: 'b' } }])), [gut]);
});

test('syncStatus', () => {
  assert.equal(syncStatus({ online: true, ausstehend: 0 }), 'online');
  assert.equal(syncStatus({ online: false, ausstehend: 0 }), 'offline');
  assert.equal(syncStatus({ online: true, ausstehend: 2 }), 'ausstehend');
  assert.equal(syncStatus({ online: false, ausstehend: 1 }), 'ausstehend');
});

// ---------------------------------------------------------------- Zustand

test('Zustand: laden, Zwischenspeicher schreiben, beim nächsten Start offline anzeigen', async () => {
  const { zustand, api, speicher } = neuerZustand();
  assert.equal(zustand.geladen, false);
  assert.equal(await zustand.ladeState(), true);
  assert.equal(zustand.geladen, true);
  assert.equal(zustand.online, true);
  assert.equal(zustand.state.fritteusen.length, 3);
  assert.ok(speicher.daten.has(SCHLUESSEL_STATE));

  api.offline = true;
  const zweiter = new Zustand({ api, speicher, cacheVerzoegerungMs: 0 });
  zweiter.ladeCache();
  assert.equal(zweiter.geladen, true);
  assert.equal(zweiter.ausCache, true);
  assert.equal(zweiter.state.einstellungen.betriebName, 'Testbetrieb');
  assert.equal(await zweiter.ladeState(), false);
  assert.equal(zweiter.online, false);
  assert.equal(zweiter.syncStatus, 'offline');
  assert.equal(zweiter.state.fritteusen.length, 3, 'Daten aus dem Zwischenspeicher bleiben sichtbar');
});

test('Zustand: defekter Zwischenspeicher wird ignoriert', () => {
  const speicher = speicherAttrappe({ [SCHLUESSEL_STATE]: '{kaputt', [SCHLUESSEL_OUTBOX]: 'auch kaputt' });
  const { zustand } = neuerZustand({ speicher });
  zustand.ladeCache();
  assert.equal(zustand.geladen, false);
  assert.deepEqual(zustand.outbox, []);
  assert.equal(zustand.state.fritteusen.length, 0);
});

test('Zustand: Messung erscheint sofort, wird übertragen und durch die Server-Fassung ersetzt', async () => {
  const { zustand, api, speicher } = neuerZustand();
  await zustand.ladeState();
  let aenderungen = 0;
  zustand.addEventListener('aenderung', () => { aenderungen += 1; });

  const lokal = zustand.erfasseMessung(messDaten('m-0000001', 'f1', 18.5));
  assert.equal(lokal.ueberschritten, false);
  assert.equal(zustand.state.messungen.length, 1, 'sofort sichtbar');
  assert.equal(zustand.state.messungen[0]._ausstehend, true);
  assert.equal(zustand.syncStatus, 'ausstehend');
  assert.equal(JSON.parse(speicher.daten.get(SCHLUESSEL_OUTBOX)).length, 1, 'Outbox ist gesichert, bevor gesendet wird');

  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 0);
  assert.equal(zustand.syncStatus, 'online');
  assert.equal(zustand.state.messungen.length, 1);
  assert.equal(zustand.state.messungen[0].vomServer, true);
  assert.equal(zustand.state.messungen[0]._ausstehend, undefined);
  assert.equal(zustand.state.rev, 6);
  assert.equal(speicher.daten.get(SCHLUESSEL_OUTBOX), '[]');
  assert.ok(aenderungen >= 2);
  assert.equal(api.server.messungen.length, 1);
});

test('Zustand: offline erfasst, bleibt in der Outbox und wird nach «wieder online» genau einmal gespeichert', async () => {
  const { zustand, api, speicher } = neuerZustand();
  await zustand.ladeState();
  api.offline = true;
  zustand.erfasseMessung(messDaten('m-0000001', 'f1'));
  zustand.erfasseMessung(messDaten('m-0000002', 'f2'));
  zustand.erfasseOelwechsel({ id: 'o-0000001', fritteuseId: 'f1', zeit: '2026-12-01T07:30:00.000Z' });
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 3);
  assert.equal(zustand.online, false);
  assert.equal(zustand.syncStatus, 'ausstehend');
  assert.equal(zustand.state.messungen.length, 2);
  assert.equal(zustand.state.oelwechsel.length, 1);

  // App wird geschlossen und neu geöffnet – immer noch offline
  const neu = new Zustand({ api, speicher, cacheVerzoegerungMs: 0 });
  neu.ladeCache();
  assert.equal(neu.ausstehend, 3, 'Outbox überlebt den Neustart');
  assert.equal(neu.state.messungen.length, 2);
  assert.equal(fritteusenStatus(neu.state, new Date('2026-12-01T09:00:00Z')).filter((s) => s.erledigt).length, 2);

  api.offline = false;
  assert.equal(await neu.pruefeVerbindung(), true);
  await neu.sendeAusstehende();
  assert.equal(neu.ausstehend, 0);
  assert.equal(api.server.messungen.length, 2);
  assert.equal(api.server.oelwechsel.length, 1);
  assert.deepEqual(api.server.messungen.map((m) => m.id), ['m-0000001', 'm-0000002'], 'Reihenfolge bleibt erhalten');
  assert.equal(neu.state.messungen.length, 2);
  assert.equal(neu.state.messungen.every((m) => !m._ausstehend), true);
});

test('Zustand: Serverfehler 500 behält den Eintrag, 400 verwirft ihn mit Meldung', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  const verworfen = [];
  zustand.addEventListener('verworfen', (e) => verworfen.push(e.detail));

  api.naechsterFehler = httpFehler(500, 'Serverfehler');
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 1);
  assert.equal(verworfen.length, 0);
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 0);

  api.naechsterFehler = httpFehler(400, 'Unbekannte Fritteuse');
  zustand.erfasseMessung(messDaten('m-0000002', 'gibt-es-nicht'));
  zustand.erfasseMessung(messDaten('m-0000003', 'f3'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 0, 'abgelehnter Eintrag blockiert die folgenden nicht');
  assert.equal(verworfen.length, 1);
  assert.equal(verworfen[0].text, 'Unbekannte Fritteuse');
  assert.equal(verworfen[0].daten.id, 'm-0000002');
  assert.deepEqual(api.server.messungen.map((m) => m.id), ['m-0000001', 'm-0000003']);
  assert.equal(zustand.state.messungen.some((m) => m.id === 'm-0000002'), false);
});

test('Zustand: 401 behält den Eintrag (Anmeldung nötig)', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  api.naechsterFehler = httpFehler(401, 'Nicht angemeldet');
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 1);
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 0);
});

test('Zustand: gleichzeitige Sendeaufrufe übertragen jeden Eintrag nur einmal', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.erfasseMessung(messDaten('m-0000001'));
  zustand.erfasseMessung(messDaten('m-0000002', 'f2'));
  await Promise.all([zustand.sendeAusstehende(), zustand.sendeAusstehende(), zustand.sendeAusstehende()]);
  await zustand.sendeAusstehende();
  assert.equal(api.aufrufe.filter((a) => a === 'messung:m-0000001').length, 1);
  assert.equal(api.aufrufe.filter((a) => a === 'messung:m-0000002').length, 1);
  assert.equal(api.server.messungen.length, 2);
});

test('Zustand: SSE-Ereignis und HTTP-Antwort derselben Messung ergeben keinen doppelten Eintrag', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.verbindeEreignisse();
  api.ereignisse.aufBereit({ rev: 5 });

  // 1. Fall: das SSE-Ereignis kommt vor der HTTP-Antwort
  const original = api.messungAnlegen;
  api.messungAnlegen = async (m) => {
    const antwort = await original(m);
    api.ereignisse.aufAenderung({ rev: antwort.rev, typ: 'messung', aktion: 'upsert', daten: antwort.messung });
    return antwort;
  };
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.state.messungen.length, 1);
  assert.equal(zustand.state.rev, 6);

  // 2. Fall: die HTTP-Antwort kommt zuerst, das SSE-Ereignis danach
  api.messungAnlegen = original;
  zustand.erfasseMessung(messDaten('m-0000002', 'f2'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.state.rev, 7);
  const vorher = api.aufrufe.filter((a) => a === 'state').length;
  api.ereignisse.aufAenderung({ rev: 7, typ: 'messung', aktion: 'upsert', daten: api.server.messungen[1] });
  assert.equal(zustand.state.messungen.length, 2);
  assert.equal(api.aufrufe.filter((a) => a === 'state').length, vorher, 'kein unnötiges Neuladen');
});

test('Zustand: Änderungen anderer Handys kommen über SSE an; eine Lücke löst Neuladen aus', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.verbindeEreignisse();
  api.ereignisse.aufBereit({ rev: 5 });
  assert.equal(zustand.ereignisseOffen, true);
  const ladungen = () => api.aufrufe.filter((a) => a === 'state').length;
  const start = ladungen();

  // anderes Handy misst Fritteuse 1
  const fremd = await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  api.ereignisse.aufAenderung({ rev: fremd.rev, typ: 'messung', aktion: 'upsert', daten: fremd.messung });
  assert.equal(zustand.state.messungen.length, 1);
  assert.equal(ladungen(), start);

  // zwei weitere Änderungen, das erste Ereignis geht verloren -> Lücke
  await api.messungAnlegen(messDaten('fremd-00002', 'f2'));
  const dritte = await api.messungAnlegen(messDaten('fremd-00003', 'f3'));
  api.ereignisse.aufAenderung({ rev: dritte.rev, typ: 'messung', aktion: 'upsert', daten: dritte.messung });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ladungen(), start + 1);
  assert.equal(zustand.state.messungen.length, 3);
  assert.equal(zustand.state.rev, 8);

  // «alles» (nach Wiederherstellen) lädt ebenfalls neu
  api.ereignisse.aufAenderung({ rev: 9, typ: 'alles', aktion: 'neu-laden', daten: null });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ladungen(), start + 2);
});

test('Zustand: nach dem Wiederverbinden des Ereignis-Kanals wird neu geladen und die Outbox gesendet', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.verbindeEreignisse();
  api.ereignisse.aufBereit({ rev: 5 });

  api.offline = true;
  api.ereignisse.aufFehler({ geschlossen: false });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(zustand.online, false);
  assert.equal(zustand.ereignisseOffen, false);
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.ausstehend, 1);

  // inzwischen hat ein anderes Handy gemessen
  api.offline = false;
  await api.messungAnlegen(messDaten('fremd-00001', 'f2'));
  api.offline = true;

  api.offline = false;
  api.ereignisse.aufBereit({ rev: api.server.rev });
  await new Promise((r) => setTimeout(r, 10));
  await zustand.sendeAusstehende();
  assert.equal(zustand.online, true);
  assert.equal(zustand.ausstehend, 0);
  assert.equal(zustand.state.messungen.length, 2);
  assert.equal(api.server.messungen.length, 2);
});

test('Zustand: gestörter Ereignis-Kanal bei erreichbarem Server zeigt nicht «offline»', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.verbindeEreignisse();
  api.ereignisse.aufBereit({ rev: 5 });
  api.ereignisse.aufFehler({ geschlossen: true });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(zustand.ereignisseOffen, false);
  assert.equal(zustand.online, true);
  // Ohne Ereignis-Kanal holt die regelmässige Prüfung den Stand selbst
  await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  await zustand.pruefeVerbindung();
  assert.equal(zustand.state.messungen.length, 1);
});

test('Zustand: Löschen, Verschieben, Einstellungen und Fritteusen brauchen eine Verbindung', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.ladeState();
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();

  await zustand.aendereMessung('m-0000001', 'f3');
  assert.equal(zustand.state.messungen[0].fritteuseId, 'f3');
  await zustand.speichereEinstellungen({ grenzwert: 22 });
  assert.equal(zustand.state.einstellungen.grenzwert, 22);
  await zustand.speichereFritteusen([{ id: 'f1', name: 'Gross' }, { name: 'Neu' }]);
  assert.deepEqual(zustand.state.fritteusen.map((f) => f.name), ['Gross', 'Neu']);
  await zustand.loescheMessung('m-0000001');
  assert.equal(zustand.state.messungen.length, 0);
  assert.equal(zustand.state.rev, api.server.rev);

  api.offline = true;
  await assert.rejects(() => zustand.speichereEinstellungen({ grenzwert: 20 }), /Keine Verbindung zum Server/);
  await assert.rejects(() => zustand.loescheMessung('egal'), /nur mit Verbindung/);
  assert.equal(zustand.state.einstellungen.grenzwert, 22, 'nichts wurde lokal verändert');
  assert.equal(zustand.online, false);
});

test('Zustand: der Grenzwert einer neuen Messung gilt ab der Änderung, alte Messungen bleiben', async () => {
  const { zustand } = neuerZustand();
  await zustand.ladeState();
  const vorher = zustand.erfasseMessung(messDaten('m-0000001', 'f1', 23));
  await zustand.sendeAusstehende();
  assert.equal(vorher.ueberschritten, false);
  await zustand.speichereEinstellungen({ grenzwert: 22 });
  const nachher = zustand.erfasseMessung(messDaten('m-0000002', 'f2', 23));
  assert.equal(nachher.grenzwert, 22);
  assert.equal(nachher.ueberschritten, true);
  await zustand.sendeAusstehende();
  const alt = zustand.state.messungen.find((m) => m.id === 'm-0000001');
  assert.equal(alt.grenzwert, 24);
  assert.equal(alt.ueberschritten, false);
});

test('Zustand: voller Speicher – die Outbox hat Vorrang vor dem Zwischenspeicher', async () => {
  const speicher = speicherAttrappe();
  const { zustand } = neuerZustand({ speicher });
  await zustand.ladeState();
  assert.ok(speicher.daten.has(SCHLUESSEL_STATE));
  // Ab jetzt ist kein Platz mehr, solange der grosse Zwischenspeicher belegt ist.
  const original = speicher.setItem;
  speicher.setItem = (k, v) => {
    if (speicher.daten.has(SCHLUESSEL_STATE)) throw new Error('QuotaExceededError');
    original(k, v);
  };
  zustand.erfasseMessung(messDaten('m-0000001'));
  assert.equal(speicher.daten.has(SCHLUESSEL_STATE), false);
  assert.equal(JSON.parse(speicher.daten.get(SCHLUESSEL_OUTBOX)).length, 1);
  zustand.stoppe();
});

test('Zustand: nach loescheCache() (Abmelden) liegt kein Stand mehr auf dem Gerät, die Outbox bleibt', async () => {
  const { zustand, api, speicher } = neuerZustand();
  await zustand.ladeState();
  api.offline = true;
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.ok(speicher.daten.has(SCHLUESSEL_STATE));
  zustand.loescheCache();
  assert.equal(speicher.daten.has(SCHLUESSEL_STATE), false);
  zustand.cacheJetztSchreiben(); // z.B. beim Verlassen der Seite
  assert.equal(speicher.daten.has(SCHLUESSEL_STATE), false);
  assert.equal(JSON.parse(speicher.daten.get(SCHLUESSEL_OUTBOX)).length, 1, 'noch nicht übertragene Einträge gehen nicht verloren');
});

test('Zustand: funktioniert auch ganz ohne Speicher (privater Modus)', async () => {
  const api = apiAttrappe();
  const zustand = new Zustand({ api, speicher: null, cacheVerzoegerungMs: 0 });
  zustand.ladeCache();
  await zustand.ladeState();
  zustand.erfasseMessung(messDaten('m-0000001'));
  await zustand.sendeAusstehende();
  assert.equal(zustand.state.messungen.length, 1);
  assert.equal(zustand.ausstehend, 0);
});

test('Zustand: starte() lädt, öffnet den Ereignis-Kanal; stoppe() schliesst ihn', async () => {
  const { zustand, api } = neuerZustand();
  assert.equal(await zustand.starte(), true);
  assert.ok(api.ereignisse);
  assert.equal(api.geschlossen, false);
  zustand.stoppe();
  assert.equal(api.geschlossen, true);
});

test('Zustand: auffrischen() lädt den Stand immer neu – auch bei scheinbar offenem Ereignis-Kanal', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.starte();
  api.ereignisse.aufBereit({ rev: 5 });
  assert.equal(zustand.ereignisseOffen, true);
  // Der Kanal ist unbemerkt tot: die Änderung eines anderen Handys kommt nie als Ereignis an.
  await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  assert.equal(zustand.state.messungen.length, 0);
  assert.equal(await zustand.auffrischen(), true); // z.B. die App wird wieder sichtbar
  assert.equal(zustand.state.messungen.length, 1);
  // Hat der Browser den Kanal endgültig geschlossen, wird er dabei neu geöffnet.
  const alteRueckrufe = api.ereignisse;
  api.ereignisse.aufFehler({ geschlossen: true });
  api.geschlossen = true;
  await new Promise((r) => setTimeout(r, 5));
  await zustand.auffrischen();
  assert.notEqual(api.ereignisse, alteRueckrufe, 'Ereignis-Kanal wurde neu geöffnet');
  zustand.stoppe();
});

test('Zustand: lange kein Lebenszeichen des Ereignis-Kanals -> die regelmässige Prüfung lädt neu', async () => {
  const api = apiAttrappe();
  let uhr = Date.parse('2026-12-01T08:00:00Z');
  const zustand = new Zustand({ api, speicher: speicherAttrappe(), cacheVerzoegerungMs: 0, wiederholenMs: 3600000, abgleichMs: 120000, jetzt: () => new Date(uhr) });
  await zustand.starte();
  api.ereignisse.aufBereit({ rev: 5 });
  const ladungen = () => api.aufrufe.filter((a) => a === 'state').length;
  const start = ladungen();

  // Kurz nach dem letzten Abgleich: nur Ausstehendes senden, nicht neu laden.
  uhr += 15000;
  await zustand.pruefeVerbindung();
  assert.equal(ladungen(), start);

  // Ein Ereignis ist ein Lebenszeichen und verschiebt das Neuladen.
  uhr += 100000;
  const fremd = await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  api.ereignisse.aufAenderung({ rev: fremd.rev, typ: 'messung', aktion: 'upsert', daten: fremd.messung });
  uhr += 100000;
  await zustand.pruefeVerbindung();
  assert.equal(ladungen(), start);

  // Zwei Minuten Stille: Der Kanal könnte tot sein -> Stand holen (hier fehlt tatsächlich eine Änderung).
  await api.messungAnlegen(messDaten('fremd-00002', 'f2'));
  uhr += 121000;
  await zustand.pruefeVerbindung();
  assert.equal(ladungen(), start + 1);
  assert.equal(zustand.state.messungen.length, 2);

  // Danach ist wieder Ruhe bis zum nächsten Ablauf.
  uhr += 15000;
  await zustand.pruefeVerbindung();
  assert.equal(ladungen(), start + 1);
  zustand.stoppe();
});

test('Zustand: eine ältere Antwort von /api/state überschreibt keine inzwischen eingetroffene Änderung', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.starte();
  api.ereignisse.aufBereit({ rev: 5 });
  // Das Auffrischen ist unterwegs (Antwort mit Revision 5 steht noch aus) ...
  let gibFrei;
  const original = api.state;
  let ersterAufruf = true;
  api.state = async () => {
    if (!ersterAufruf) return original();
    ersterAufruf = false;
    const alt = structuredClone(api.server);
    await new Promise((r) => { gibFrei = r; });
    api.aufrufe.push('state');
    return alt;
  };
  const laeuft = zustand.auffrischen();
  // ... da misst ein anderes Handy, und das Ereignis kommt vor der alten Antwort an.
  const fremd = await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  api.ereignisse.aufAenderung({ rev: fremd.rev, typ: 'messung', aktion: 'upsert', daten: fremd.messung });
  assert.equal(zustand.state.messungen.length, 1);
  gibFrei();
  assert.equal(await laeuft, true);
  assert.equal(zustand.state.messungen.length, 1, 'die Messung verschwindet nicht wieder');
  assert.equal(zustand.state.rev, 6);
  zustand.stoppe();
});

test('Zustand: wurde der Server zurückgesetzt (kleinere Revision), gilt nach erneutem Nachfragen sein Stand', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.starte();
  api.ereignisse.aufBereit({ rev: 5 });
  const fremd = await api.messungAnlegen(messDaten('fremd-00001', 'f1'));
  api.ereignisse.aufAenderung({ rev: fremd.rev, typ: 'messung', aktion: 'upsert', daten: fremd.messung });
  assert.equal(zustand.state.messungen.length, 1);
  api.server = serverState(2); // Daten auf dem Server neu aufgesetzt
  const vorher = api.aufrufe.filter((a) => a === 'state').length;
  assert.equal(await zustand.auffrischen(), true);
  assert.equal(api.aufrufe.filter((a) => a === 'state').length, vorher + 2, 'einmal nachgefragt');
  assert.equal(zustand.state.rev, 2);
  assert.equal(zustand.state.messungen.length, 0);
  zustand.stoppe();
});

test('Zustand: unveränderter Stand wird beim Auffrischen nicht ersetzt (kein unnötiges Neuzeichnen)', async () => {
  const { zustand, api } = neuerZustand();
  await zustand.starte();
  api.ereignisse.aufBereit({ rev: 5 });
  const vorher = zustand.state;
  await zustand.auffrischen();
  assert.equal(zustand.state, vorher, 'dasselbe Objekt');
  // Eine Änderung ohne neue Revision (Server mit anderem Zugangsschutz neu gestartet) kommt trotzdem an.
  api.server.server.zugangscodeAktiv = true;
  await zustand.auffrischen();
  assert.notEqual(zustand.state, vorher);
  assert.equal(zustand.state.server.zugangscodeAktiv, true);
  zustand.stoppe();
});
