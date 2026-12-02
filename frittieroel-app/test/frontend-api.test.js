// Tests des Server-Zugriffs (api.js) mit einer fetch-Attrappe – ohne Browser und ohne Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { erstelleApi, ApiFehler, exportAdresse } from '../public/js/api.js';

function antwort(status, daten) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (daten === undefined) throw new SyntaxError('kein JSON');
      return daten;
    },
  };
}

function fetchAttrappe(antworten) {
  const aufrufe = [];
  const holen = async (adresse, optionen) => {
    aufrufe.push({ adresse, optionen });
    const naechste = antworten.shift();
    if (naechste instanceof Error) throw naechste;
    return naechste;
  };
  return { holen, aufrufe };
}

test('GET /api/state: liefert die Daten, sendet keinen Body', async () => {
  const { holen, aufrufe } = fetchAttrappe([antwort(200, { rev: 3 })]);
  const api = erstelleApi({ fetch: holen });
  assert.deepEqual(await api.state(), { rev: 3 });
  assert.equal(aufrufe[0].adresse, '/api/state');
  assert.equal(aufrufe[0].optionen.method, 'GET');
  assert.equal(aufrufe[0].optionen.body, undefined);
  assert.equal(aufrufe[0].optionen.credentials, 'same-origin');
  assert.equal(aufrufe[0].optionen.cache, 'no-store');
});

test('Änderungen senden JSON mit dem verlangten Inhaltstyp', async () => {
  const { holen, aufrufe } = fetchAttrappe([
    antwort(201, { messung: { id: 'm1' }, rev: 4 }),
    antwort(200, { messung: { id: 'm1' }, rev: 5 }),
    antwort(200, { ok: true, rev: 6 }),
    antwort(200, { einstellungen: {}, rev: 7 }),
    antwort(200, { fritteusen: [], rev: 8 }),
    antwort(200, { ok: true }),
    antwort(200, { ok: true, rev: 9 }),
  ]);
  const api = erstelleApi({ fetch: holen });
  await api.messungAnlegen({ id: 'm1', tpm: 18.5 });
  await api.messungAendern('m1', { fritteuseId: 'f2' });
  await api.messungLoeschen('m 1/..');
  await api.einstellungenSpeichern({ grenzwert: 22 });
  await api.fritteusenSpeichern([{ name: 'A' }]);
  await api.abmelden();
  await api.wiederherstellen('{"version":1}');

  assert.deepEqual(aufrufe.map((a) => `${a.optionen.method} ${a.adresse}`), [
    'POST /api/messungen',
    'PATCH /api/messungen/m1',
    'DELETE /api/messungen/m%201%2F..',
    'PUT /api/einstellungen',
    'PUT /api/fritteusen',
    'POST /api/logout',
    'POST /api/restore',
  ]);
  for (const a of aufrufe) assert.equal(a.optionen.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(aufrufe[0].optionen.body), { id: 'm1', tpm: 18.5 });
  assert.deepEqual(JSON.parse(aufrufe[1].optionen.body), { fritteuseId: 'f2' });
  assert.deepEqual(JSON.parse(aufrufe[4].optionen.body), { fritteusen: [{ name: 'A' }] });
  assert.equal(aufrufe[5].optionen.body, '{}');
  assert.equal(aufrufe[6].optionen.body, '{"version":1}', 'Backup wird unverändert gesendet');
});

test('Fehlertext des Servers wird übernommen', async () => {
  const { holen } = fetchAttrappe([antwort(400, { fehler: 'TPM-Wert ausserhalb 0–40' })]);
  const api = erstelleApi({ fetch: holen });
  await assert.rejects(() => api.messungAnlegen({}), (e) => {
    assert.ok(e instanceof ApiFehler);
    assert.equal(e.status, 400);
    assert.equal(e.netzwerk, false);
    assert.equal(e.message, 'TPM-Wert ausserhalb 0–40');
    return true;
  });
});

test('Fehler ohne JSON-Antwort bekommen einen verständlichen deutschen Text', async () => {
  const { holen } = fetchAttrappe([antwort(502, undefined), antwort(429, undefined), antwort(404, {})]);
  const api = erstelleApi({ fetch: holen });
  await assert.rejects(() => api.state(), (e) => e.status === 502 && /Fehler \(502\)/.test(e.message));
  await assert.rejects(() => api.anmelden('x'), (e) => e.status === 429 && /Zu viele Versuche/.test(e.message));
  await assert.rejects(() => api.messungLoeschen('x'), (e) => e.status === 404 && /nicht gefunden/.test(e.message));
});

test('Netzwerkfehler werden als solche gekennzeichnet', async () => {
  const { holen } = fetchAttrappe([new TypeError('Failed to fetch')]);
  const api = erstelleApi({ fetch: holen });
  await assert.rejects(() => api.state(), (e) => e instanceof ApiFehler && e.netzwerk === true && e.status === 0);
});

test('Erfolg ohne JSON gilt als Fehler (z.B. Anmeldeseite eines vorgeschalteten Dienstes)', async () => {
  const { holen } = fetchAttrappe([antwort(200, undefined)]);
  const api = erstelleApi({ fetch: holen });
  await assert.rejects(() => api.state(), (e) => e instanceof ApiFehler && !e.netzwerk);
});

test('401 ruft aufNichtAngemeldet – ausser beim Anmelden selbst', async () => {
  const { holen } = fetchAttrappe([antwort(401, { fehler: 'Nicht angemeldet' }), antwort(401, { fehler: 'Falscher Code' })]);
  const api = erstelleApi({ fetch: holen });
  let gerufen = 0;
  api.aufNichtAngemeldet = () => { gerufen += 1; };
  await assert.rejects(() => api.state(), (e) => e.status === 401);
  assert.equal(gerufen, 1);
  await assert.rejects(() => api.anmelden('falsch'), (e) => e.status === 401 && e.message === 'Falscher Code');
  assert.equal(gerufen, 1);
});

test('Zeitlimit: eine hängende Anfrage wird abgebrochen und als Netzwerkfehler gemeldet', async () => {
  const holen = (adresse, optionen) => new Promise((_, ablehnen) => {
    optionen.signal.addEventListener('abort', () => ablehnen(new DOMException('abgebrochen', 'AbortError')));
  });
  const api = erstelleApi({ fetch: holen, zeitlimitMs: 20 });
  await assert.rejects(() => api.state(), (e) => e.netzwerk === true);
});

test('oeffneEreignisse: verteilt «bereit» und «aenderung», meldet Fehler, lässt sich schliessen', () => {
  const quellen = [];
  class Quelle {
    constructor(adresse) { this.adresse = adresse; this.readyState = 1; this.hoerer = {}; this.zu = false; quellen.push(this); }
    addEventListener(typ, fn) { this.hoerer[typ] = fn; }
    close() { this.zu = true; this.readyState = 2; }
  }
  const api = erstelleApi({ fetch: async () => antwort(200, {}), EreignisQuelle: Quelle });
  const empfangen = [];
  const kanal = api.oeffneEreignisse({
    aufBereit: (d) => empfangen.push(['bereit', d]),
    aufAenderung: (d) => empfangen.push(['aenderung', d]),
    aufFehler: (d) => empfangen.push(['fehler', d]),
  });
  const q = quellen[0];
  assert.equal(q.adresse, '/api/events');
  q.hoerer.bereit({ data: '{"rev":7}' });
  q.hoerer.aenderung({ data: '{"rev":8,"typ":"messung","aktion":"upsert","daten":{"id":"m1"}}' });
  q.hoerer.aenderung({ data: 'kein json' });
  q.hoerer.error({});
  assert.deepEqual(empfangen, [
    ['bereit', { rev: 7 }],
    ['aenderung', { rev: 8, typ: 'messung', aktion: 'upsert', daten: { id: 'm1' } }],
    ['aenderung', null],
    ['fehler', { geschlossen: false }],
  ]);
  assert.equal(kanal.geschlossen(), false);
  kanal.schliessen();
  assert.equal(q.zu, true);
  assert.equal(kanal.geschlossen(), true);
});

test('oeffneEreignisse: ohne EventSource-Unterstützung gibt es null (die App lädt dann regelmässig neu)', () => {
  const api = erstelleApi({ fetch: async () => antwort(200, {}), EreignisQuelle: undefined });
  assert.equal(api.oeffneEreignisse({}), null);
});

test('exportAdresse', () => {
  assert.equal(exportAdresse('xlsx', '2026-12-01', '2026-12-31'), '/api/export.xlsx?von=2026-12-01&bis=2026-12-31');
  assert.equal(exportAdresse('pdf', '2026-01-01', '2026-12-01'), '/api/export.pdf?von=2026-01-01&bis=2026-12-01');
});
