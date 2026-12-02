// Frittieröl-Kontrolle – HTTP-Server (ohne Framework, nur Node-Bordmittel).
//
// - JSON-API unter /api/* (Messungen, Ölwechsel, Einstellungen, Fritteusen, Export, Backup)
// - Echtzeit-Abgleich über Server-Sent Events (/api/events)
// - statische Dateien der App aus public/
// - optionaler Zugangsschutz über die Umgebungsvariable ZUGANGSCODE
//
// Start:  node server/server.js      (Umgebungsvariablen: PORT, HOST, DATA_DIR, ZUGANGSCODE, ZEITZONE, TRUST_PROXY)
// Tests:  import { starteServer } from './server/server.js'

import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ApiFehler, istObjekt } from './fehler.js';
import { erzeugeLog } from './log.js';
import { Speicher } from './speicher.js';
import { Zugang } from './zugang.js';
import { EreignisVerteiler } from './ereignisse.js';
import { StatischeDateien, nimmtGzipAn } from './statisch.js';
import {
  pruefeMessungEingabe, pruefeMessungAenderung, pruefeOelwechselEingabe, pruefeEinstellungenEingabe,
  pruefeFritteusenEingabe, pruefeLoginEingabe, pruefeBackup,
} from './validierung.js';
import { pruefeZeitraum, baueExportDaten } from './export-daten.js';
import { erzeugeXlsx, xlsxDateiname, XLSX_MIME } from './export-xlsx.js';
import { erzeugePdf, pdfDateiname, PDF_MIME } from './export-pdf.js';
import { tagKey, istGueltigeZeitzone, STANDARD_ZEITZONE } from '../public/js/shared/zeit.js';
import { formatWert } from '../public/js/shared/status.js';

const gzip = promisify(zlib.gzip);

const PROJEKT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(path.join(PROJEKT, 'package.json'), 'utf8')).version ?? '0.0.0');
  } catch {
    return '0.0.0';
  }
})();

const BODY_LIMIT = 1024 * 1024;              // 1 MB
const BODY_LIMIT_RESTORE = 20 * 1024 * 1024; // 20 MB
const SCHLIESS_FRIST_MS = 3000;

const SICHERHEITS_KOPFZEILEN = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
    + "connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'Permissions-Policy': 'bluetooth=(self)',
  'X-Frame-Options': 'DENY',
});

const ID = '([A-Za-z0-9_-]{1,64})';

// ---------------------------------------------------------------------------------------------
// Kleine HTTP-Helfer

function sendeJson(res, status, daten, kopfzeilen = null) {
  const koerper = Buffer.from(JSON.stringify(daten), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': koerper.length,
    'Cache-Control': 'no-store',
    ...kopfzeilen,
  });
  res.end(koerper);
}

function sendeFehler(res, status, text, kopfzeilen = null) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  sendeJson(res, status, { fehler: text }, kopfzeilen);
}

function sendeDatei(res, puffer, mime, dateiname) {
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': puffer.length,
    'Content-Disposition': `attachment; filename="${dateiname}"`,
    'Cache-Control': 'no-store',
  });
  res.end(puffer);
}

/** Trennt Pfad und Abfrage, ohne den Pfad umzudeuten. */
function zerlegeUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/')) throw new Error('ungültige URL');
  const i = url.indexOf('?');
  return {
    pfad: i < 0 ? url : url.slice(0, i),
    suche: new URLSearchParams(i < 0 ? '' : url.slice(i + 1)),
  };
}

function ersterWert(kopfzeile) {
  const wert = Array.isArray(kopfzeile) ? kopfzeile[0] : kopfzeile;
  return typeof wert === 'string' ? wert.split(',')[0].trim() : '';
}

const istHttps = (req) => req.socket.encrypted === true || ersterWert(req.headers['x-forwarded-proto']).toLowerCase() === 'https';

/** Liest den Body bis zur Obergrenze. */
function leseBody(req, limit) {
  return new Promise((resolve, reject) => {
    const zuGross = () => new ApiFehler(413, `Die Anfrage ist zu gross (höchstens ${Math.round(limit / 1024 / 1024)} MB).`, { Connection: 'close' });
    if (Number(req.headers['content-length']) > limit) {
      reject(zuGross());
      return;
    }
    const teile = [];
    let gesamt = 0;
    let fertig = false;
    const ende = (fn, wert) => {
      if (fertig) return;
      fertig = true;
      fn(wert);
    };
    req.on('data', (teil) => {
      if (fertig) return;
      gesamt += teil.length;
      if (gesamt > limit) ende(reject, zuGross());
      else teile.push(teil);
    });
    req.on('end', () => ende(resolve, Buffer.concat(teile)));
    req.on('error', () => ende(reject, new ApiFehler(400, 'Die Anfrage wurde abgebrochen.')));
    req.on('close', () => ende(reject, new ApiFehler(400, 'Die Anfrage wurde abgebrochen.')));
  });
}

async function leseJsonBody(req, limit) {
  const kodierung = String(req.headers['content-encoding'] ?? 'identity').trim().toLowerCase();
  if (kodierung !== 'identity' && kodierung !== '') throw new ApiFehler(415, 'Komprimierte Anfragen werden nicht unterstützt.');
  const puffer = await leseBody(req, limit);
  let daten;
  try {
    daten = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(puffer));
  } catch {
    throw new ApiFehler(400, 'Ungültiges JSON in der Anfrage.');
  }
  if (!istObjekt(daten)) throw new ApiFehler(400, 'Die Anfrage muss ein JSON-Objekt enthalten.');
  return daten;
}

function wahl(...werte) {
  for (const wert of werte) if (wert !== undefined && wert !== null) return wert;
  return undefined;
}

// ---------------------------------------------------------------------------------------------

/**
 * Startet den Server.
 * @param {object} optionen  überschreiben die Umgebungsvariablen:
 *   port, host, dataDir, zugangscode, zeitzone, still (true = keine Protokollausgabe);
 *   für Tests zusätzlich: publicDir, trustProxy, env (Ersatz für process.env), pingMs
 * @returns {Promise<{ url: string, port: number, schliessen: () => Promise<void> }>}
 */
export async function starteServer(optionen = {}) {
  const env = optionen.env ?? process.env;
  const log = erzeugeLog(optionen.still === true);
  const aufRailway = Object.keys(env).some((name) => name.startsWith('RAILWAY_'));
  const vertraueProxy = wahl(optionen.trustProxy, env.TRUST_PROXY === '1' || aufRailway);

  const port = Number(wahl(optionen.port, env.PORT === '' ? undefined : env.PORT, 3000));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Ungültiger PORT: ${wahl(optionen.port, env.PORT)}`);
  const host = String(wahl(optionen.host, env.HOST || undefined, '0.0.0.0'));

  // Datenverzeichnis: Option > DATA_DIR > angehängtes Railway-Volume > <Projekt>/data
  const dataDirVorgabe = wahl(optionen.dataDir, env.DATA_DIR || undefined);
  const railwayVolume = env.RAILWAY_VOLUME_MOUNT_PATH || undefined;
  const dataDir = path.resolve(wahl(dataDirVorgabe, railwayVolume, path.join(PROJEKT, 'data')));

  let zeitzone = wahl(optionen.zeitzone, env.ZEITZONE || undefined) ?? null;
  if (zeitzone !== null && !istGueltigeZeitzone(zeitzone)) {
    log.warn(`Unbekannte ZEITZONE «${zeitzone}» – es gilt ${STANDARD_ZEITZONE}.`);
    zeitzone = STANDARD_ZEITZONE;
  }

  // Option zugangscode: undefined = Umgebungsvariable verwenden; null oder '' = ausdrücklich ohne Code
  const zugangscode = String(optionen.zugangscode !== undefined ? optionen.zugangscode ?? '' : env.ZUGANGSCODE ?? '').trim();

  const speicher = await Speicher.oeffne({ dataDir, zeitzone, log });
  const zugang = new Zugang({ dataDir, zugangscode, log });
  await zugang.laden();
  const verteiler = new EreignisVerteiler({ log, pingMs: optionen.pingMs });
  const statisch = new StatischeDateien(optionen.publicDir ?? path.join(PROJEKT, 'public'));
  const serverInfo = Object.freeze({
    zugangscodeAktiv: zugang.aktiv,
    zugangscodeSchwach: zugang.aktiv && (zugangscode.length < 8 || /^\d+$/.test(zugangscode)),
    version: VERSION,
    instanz: randomUUID(), // ändert sich bei jedem Start: offene Geräte laden den Stand dann neu
    ...(speicher.startHinweis ? { startHinweis: speicher.startHinweis } : {}),
  });

  speicher.beiAenderung((ereignis) => verteiler.sende(ereignis));

  // Antwort auf GET /api/state, pro rev einmal berechnet
  let stateCache = { rev: -1, json: null, gz: null };
  const statePuffer = () => {
    if (stateCache.rev !== speicher.rev) {
      const json = Buffer.from(JSON.stringify({ ...speicher.clientDaten(), server: serverInfo }), 'utf8');
      stateCache = { rev: speicher.rev, json, gz: null };
    }
    return stateCache;
  };

  // Exporte laufen nacheinander: Ein Export über viele Jahre braucht spürbar Speicher und Rechenzeit.
  let exportKette = Promise.resolve();
  const nacheinander = (fn) => {
    const lauf = exportKette.then(fn);
    exportKette = lauf.catch(() => {});
    return lauf;
  };

  /**
   * Adresse des Clients für die Anmelde-Bremse. Hinter einem vertrauten Proxy zählt der erste Eintrag von
   * X-Forwarded-For; fehlt diese Kopfzeile, X-Real-IP (Railway nennt X-Real-IP als Kopfzeile für die
   * Adresse des Clients). Ohne das teilten sich alle Handys die Adresse des Proxys – und zehn
   * Fehlversuche einer Person sperrten die Anmeldung für alle.
   */
  const clientAdresse = (req) => {
    let adresse = '';
    if (vertraueProxy) {
      // X-Real-IP setzt der Proxy selbst. Von X-Forwarded-For zählt der LETZTE Eintrag (den hat der
      // vertraute Proxy angehängt) – der erste stammt vom Client und liesse sich frei wählen.
      const roh = req.headers['x-forwarded-for'];
      const kette = String(Array.isArray(roh) ? roh.join(',') : roh ?? '').split(',').map((t) => t.trim()).filter(Boolean);
      adresse = (ersterWert(req.headers['x-real-ip']) || kette[kette.length - 1] || '').slice(0, 64);
    }
    if (!adresse) adresse = req.socket.remoteAddress ?? 'unbekannt';
    return adresse.startsWith('::ffff:') ? adresse.slice(7) : adresse;
  };

  /** Bei Änderungen muss ein vorhandener Origin zum Host passen (Schutz vor fremden Webseiten). */
  const herkunftErlaubt = (req) => {
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    let originHost;
    try { originHost = new URL(origin).host.toLowerCase(); } catch { return false; }
    if (!originHost) return false;
    const erlaubt = [String(req.headers.host ?? '').toLowerCase()];
    if (vertraueProxy) erlaubt.push(ersterWert(req.headers['x-forwarded-host']).toLowerCase());
    // Standard-Ports weglassen, damit «example.ch» und «example.ch:443» als gleich gelten.
    const ohneStandardPort = (h) => h.replace(/:(80|443)$/, '');
    return erlaubt.filter(Boolean).some((h) => ohneStandardPort(h) === ohneStandardPort(originHost));
  };

  /** Wirft 429, solange die Adresse wegen zu vieler Fehlversuche gesperrt ist. */
  const pruefeAnmeldeBremse = (req) => {
    const warten = zugang.aktiv ? zugang.sperreSekunden(clientAdresse(req)) : 0;
    if (warten <= 0) return;
    const minuten = Math.ceil(warten / 60);
    throw new ApiFehler(429, `Zu viele Fehlversuche. Bitte in ${minuten} ${minuten === 1 ? 'Minute' : 'Minuten'} erneut versuchen.`, {
      'Retry-After': String(warten),
    });
  };

  // -------------------------------------------------------------------------------------------
  // Routen

  const routen = [
    { methode: 'GET', muster: /^\/api\/health$/, offen: true, fn: ({ res }) => sendeJson(res, 200, { ok: true }) },

    {
      methode: 'GET', muster: /^\/api\/session$/, offen: true,
      fn: ({ req, res }) => sendeJson(res, 200, { angemeldet: zugang.istAngemeldet(req), zugangscodeNoetig: zugang.aktiv }),
    },

    {
      methode: 'POST', muster: /^\/api\/login$/, offen: true, body: true,
      vorBody: ({ req }) => pruefeAnmeldeBremse(req),
      fn: async ({ req, res, body }) => {
        if (!zugang.aktiv) {
          sendeJson(res, 200, { ok: true });
          return;
        }
        const adresse = clientAdresse(req);
        const code = pruefeLoginEingabe(body);
        // Nochmals unmittelbar vor dem Vergleich prüfen: Viele gleichzeitig gestartete Versuche
        // dürfen die Bremse nicht umgehen.
        pruefeAnmeldeBremse(req);
        if (!zugang.pruefeCode(code)) {
          zugang.fehlversuch(adresse);
          log.warn(`Fehlgeschlagene Anmeldung von ${adresse}`);
          throw new ApiFehler(401, 'Der Zugangscode ist falsch.');
        }
        zugang.erfolg(adresse);
        const token = await zugang.neueSitzung();
        sendeJson(res, 200, { ok: true }, { 'Set-Cookie': zugang.cookie(token, istHttps(req)) });
      },
    },

    {
      methode: 'POST', muster: /^\/api\/logout$/, offen: true,
      fn: async ({ req, res }) => {
        const sitzung = await zugang.beendeSitzung(req);
        verteiler.trenneSitzung(sitzung);
        sendeJson(res, 200, { ok: true }, { 'Set-Cookie': zugang.cookie(null, istHttps(req)) });
      },
    },

    {
      methode: 'GET', muster: /^\/api\/state$/,
      fn: async ({ req, res }) => {
        const state = statePuffer();
        let koerper = state.json;
        const kopfzeilen = {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          Vary: 'Accept-Encoding',
        };
        if (koerper.length > 1024 && nimmtGzipAn(req)) {
          state.gz ??= await gzip(state.json);
          koerper = state.gz;
          kopfzeilen['Content-Encoding'] = 'gzip';
        }
        kopfzeilen['Content-Length'] = koerper.length;
        res.writeHead(200, kopfzeilen);
        res.end(koerper);
      },
    },

    {
      methode: 'GET', muster: /^\/api\/events$/, keinHead: true,
      fn: ({ req, res }) => {
        if (!verteiler.verbinde(req, res, speicher.rev, zugang.aktiv ? zugang.sitzungsHash(req) : null, serverInfo.instanz)) {
          throw new ApiFehler(503, 'Zu viele offene Verbindungen. Bitte später erneut versuchen.', { 'Retry-After': '10' });
        }
      },
    },

    {
      methode: 'POST', muster: /^\/api\/messungen$/, body: true,
      fn: async ({ res, body }) => {
        const { messung, rev, neu } = await speicher.messungAnlegen(pruefeMessungEingabe(body));
        if (neu) log.info(`Messung gespeichert: ${messung.fritteuseId} ${formatWert(messung.tpm)} % TPM (${messung.quelle}, rev ${rev})`);
        sendeJson(res, neu ? 201 : 200, { messung, rev });
      },
    },
    {
      methode: 'PATCH', muster: new RegExp(`^/api/messungen/${ID}$`), body: true,
      fn: async ({ res, body, treffer }) => {
        const { messung, rev } = await speicher.messungAendern(treffer[1], pruefeMessungAenderung(body));
        sendeJson(res, 200, { messung, rev });
      },
    },
    {
      methode: 'DELETE', muster: new RegExp(`^/api/messungen/${ID}$`),
      fn: async ({ res, treffer }) => {
        const { rev } = await speicher.messungLoeschen(treffer[1]);
        log.info(`Messung gelöscht: ${treffer[1]} (rev ${rev})`);
        sendeJson(res, 200, { ok: true, rev });
      },
    },

    {
      methode: 'POST', muster: /^\/api\/oelwechsel$/, body: true,
      fn: async ({ res, body }) => {
        const { oelwechsel, rev, neu } = await speicher.oelwechselAnlegen(pruefeOelwechselEingabe(body));
        if (neu) log.info(`Ölwechsel gespeichert: ${oelwechsel.fritteuseId} (rev ${rev})`);
        sendeJson(res, neu ? 201 : 200, { oelwechsel, rev });
      },
    },
    {
      methode: 'DELETE', muster: new RegExp(`^/api/oelwechsel/${ID}$`),
      fn: async ({ res, treffer }) => {
        const { rev } = await speicher.oelwechselLoeschen(treffer[1]);
        log.info(`Ölwechsel gelöscht: ${treffer[1]} (rev ${rev})`);
        sendeJson(res, 200, { ok: true, rev });
      },
    },

    {
      methode: 'PUT', muster: /^\/api\/einstellungen$/, body: true,
      fn: async ({ res, body }) => {
        const { einstellungen, rev } = await speicher.einstellungenAendern(pruefeEinstellungenEingabe(body));
        sendeJson(res, 200, { einstellungen, rev });
      },
    },
    {
      methode: 'PUT', muster: /^\/api\/fritteusen$/, body: true,
      fn: async ({ res, body }) => {
        const { fritteusen, rev } = await speicher.fritteusenSetzen(pruefeFritteusenEingabe(body));
        sendeJson(res, 200, { fritteusen, rev });
      },
    },

    {
      methode: 'GET', muster: /^\/api\/export\.xlsx$/,
      fn: async ({ res, suche }) => {
        const { von, bis } = pruefeZeitraum(suche.get('von'), suche.get('bis'));
        const puffer = await nacheinander(() => erzeugeXlsx(baueExportDaten(speicher.daten, von, bis, new Date())));
        sendeDatei(res, puffer, XLSX_MIME, xlsxDateiname(von, bis));
      },
    },
    {
      methode: 'GET', muster: /^\/api\/export\.pdf$/,
      fn: async ({ res, suche }) => {
        const { von, bis } = pruefeZeitraum(suche.get('von'), suche.get('bis'));
        const puffer = await nacheinander(() => erzeugePdf(baueExportDaten(speicher.daten, von, bis, new Date())));
        sendeDatei(res, puffer, PDF_MIME, pdfDateiname(von, bis));
      },
    },

    {
      methode: 'GET', muster: /^\/api\/backup$/,
      fn: ({ res }) => {
        const tag = tagKey(new Date(), speicher.daten.einstellungen.zeitzone);
        sendeDatei(res, Buffer.from(speicher.backupText(), 'utf8'), 'application/json; charset=utf-8', `frittieroel-backup-${tag}.json`);
      },
    },
    {
      methode: 'POST', muster: /^\/api\/restore$/, body: true, limit: BODY_LIMIT_RESTORE,
      fn: async ({ res, body }) => {
        const { rev } = await speicher.wiederherstellen(pruefeBackup(body));
        log.info(`Backup wiederhergestellt (rev ${rev})`);
        sendeJson(res, 200, { ok: true, rev });
      },
    },
  ];

  async function behandleApi(req, res, pfad, suche) {
    const passende = routen.filter((r) => r.muster.test(pfad));
    const angemeldet = zugang.istAngemeldet(req);
    if (passende.length === 0) {
      if (!angemeldet) throw new ApiFehler(401, 'Nicht angemeldet');
      throw new ApiFehler(404, 'Diese Adresse gibt es nicht.');
    }
    const methode = req.method === 'HEAD' ? 'GET' : req.method;
    const route = passende.find((r) => r.methode === methode && !(req.method === 'HEAD' && r.keinHead));
    if (!route) {
      const erlaubt = [...new Set(passende.map((r) => r.methode))].join(', ');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { Allow: erlaubt });
        res.end();
        return;
      }
      throw new ApiFehler(405, 'Diese Methode ist hier nicht erlaubt.', { Allow: erlaubt });
    }

    const aenderung = route.methode !== 'GET';
    if (aenderung && !herkunftErlaubt(req)) throw new ApiFehler(403, 'Anfrage von einer fremden Herkunft abgelehnt.');
    if (!route.offen && !angemeldet) throw new ApiFehler(401, 'Nicht angemeldet');

    let body;
    if (aenderung) {
      const hatBody = Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding'] !== undefined;
      if (route.body || hatBody) {
        const typ = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (typ !== 'application/json') throw new ApiFehler(415, 'Content-Type muss application/json sein.');
      }
      if (route.vorBody) route.vorBody({ req });
      if (route.body) body = await leseJsonBody(req, route.limit ?? BODY_LIMIT);
    }
    await route.fn({ req, res, suche, body, treffer: route.muster.exec(pfad) });
  }

  async function behandle(req, res) {
    for (const [name, wert] of Object.entries(SICHERHEITS_KOPFZEILEN)) res.setHeader(name, wert);
    if (istHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');

    let pfad;
    let suche;
    try {
      ({ pfad, suche } = zerlegeUrl(req.url));
    } catch {
      sendeFehler(res, 400, 'Ungültige Adresse.');
      return;
    }

    try {
      if (pfad === '/api' || pfad.startsWith('/api/')) {
        await behandleApi(req, res, pfad, suche);
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new ApiFehler(405, 'Diese Methode ist hier nicht erlaubt.', { Allow: 'GET, HEAD' });
      }
      if (!(await statisch.liefere(req, res, pfad))) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : 'Nicht gefunden');
      }
    } catch (e) {
      if (e instanceof ApiFehler) {
        sendeFehler(res, e.status, e.message, e.kopfzeilen);
      } else {
        log.fehler(`${req.method} ${pfad}:`, e);
        sendeFehler(res, 500, 'Interner Fehler des Servers.');
      }
    }
  }

  const server = http.createServer((req, res) => {
    // Bricht ein Client mitten in der Antwort ab, darf das nie als unbehandelter Fehler enden.
    res.on('error', (e) => log.warn(`Antwort an den Client abgebrochen: ${e.message}`));
    behandle(req, res).catch((e) => {
      log.fehler('Unerwarteter Fehler:', e);
      sendeFehler(res, 500, 'Interner Fehler des Servers.');
    });
  });
  // Hinter einem Proxy (z.B. Railway) bleiben Verbindungen zur App bis zu einer Minute unbenutzt offen.
  // Schlösse der Server sie schon nach den üblichen 5 Sekunden, träfe gelegentlich eine Anfrage auf
  // eine gerade geschlossene Verbindung (Antwort 502). Deshalb länger offen halten als der Proxy.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.on('clientError', (fehler, socket) => {
    if (socket.writable && !socket.destroyed) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    } else {
      socket.destroy();
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (e) {
    await speicher.schliessen();
    throw new Error(`Server konnte nicht auf ${host}:${port} starten: ${e.message}`, { cause: e });
  }

  const echterPort = server.address().port;
  const anzeigeHost = ['0.0.0.0', '::', '127.0.0.1', '::1', 'localhost'].includes(host)
    ? (host === '127.0.0.1' ? '127.0.0.1' : 'localhost')
    : (host.includes(':') ? `[${host}]` : host);
  const url = `http://${anzeigeHost}:${echterPort}`;

  log.info(`Frittieröl-Kontrolle ${VERSION} läuft: ${url} (Adresse ${host}, Port ${echterPort})`);
  log.info(`Datenverzeichnis: ${dataDir} · Zeitzone: ${speicher.daten.einstellungen.zeitzone} · Zugangscode: ${zugang.aktiv ? 'aktiv' : 'NICHT gesetzt'}`);
  if (serverInfo.zugangscodeSchwach) {
    log.laut('Der Zugangscode ist leicht zu erraten (kurz oder nur Ziffern).', 'Empfohlen: mindestens 10 Zeichen mit Buchstaben und Ziffern.');
  }
  if (aufRailway && !zugang.aktiv) {
    log.laut(
      'KEIN ZUGANGSCODE GESETZT!',
      'Die App ist im Internet erreichbar: Jede Person mit dem Link kann Daten sehen und ändern.',
      'Bitte in Railway unter «Variables» die Variable ZUGANGSCODE setzen.',
    );
  } else if (!zugang.aktiv) {
    log.warn('Kein Zugangscode gesetzt (Variable ZUGANGSCODE) – jede Person mit dem Link kann Daten sehen und ändern.');
  }
  if (aufRailway && dataDirVorgabe === undefined) {
    if (railwayVolume) {
      log.info(`DATA_DIR ist nicht gesetzt – verwende das angehängte Railway-Volume: ${dataDir}`);
    } else {
      log.laut(
        'DATA_DIR IST NICHT GESETZT UND ES IST KEIN VOLUME ANGEHÄNGT!',
        `Die Daten liegen in ${dataDir} und gehen bei JEDEM Redeploy VERLOREN.`,
        'Bitte in Railway ein Volume anhängen (z.B. Mount-Pfad /data) – es wird automatisch erkannt.',
      );
    }
  } else if (aufRailway && !railwayVolume) {
    log.warn(`Es wurde kein Railway-Volume erkannt. Liegt ${dataDir} nicht auf einem Volume, gehen die Daten bei jedem Redeploy verloren.`);
  }
  if (speicher.defekteDatei) {
    log.warn(`Die Datendatei war defekt und wurde gesichert als ${speicher.defekteDatei}. ` +
      (speicher.startHinweis?.art === 'aus-backup' ? `Die App läuft mit dem Tages-Backup vom ${speicher.startHinweis.backupTag}.` : 'Die App läuft mit leeren Standarddaten.'));
  }

  let schliessVorgang = null;
  const schliessen = () => {
    schliessVorgang ??= (async () => {
      verteiler.schliessen();
      const zu = new Promise((resolve) => { server.close(() => resolve()); });
      server.closeIdleConnections();
      const frist = setTimeout(() => server.closeAllConnections(), SCHLIESS_FRIST_MS);
      await zu;
      clearTimeout(frist);
      await speicher.schliessen();
      await zugang.schliessen();
      log.info('Server beendet.');
    })();
    return schliessVorgang;
  };

  return { url, port: echterPort, schliessen };
}

// ---------------------------------------------------------------------------------------------
// Direkter Start: node server/server.js

const direktGestartet = (() => {
  if (process.argv[1] === undefined) return false;
  if (import.meta.url === pathToFileURL(process.argv[1]).href) return true;
  // Start über einen symbolischen Link (z.B. /app → /srv/app): echte Pfade vergleichen
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (direktGestartet) {
  try {
    // Am PC: Einstellungen (z.B. ZUGANGSCODE=…) aus einer Datei .env im Projektordner lesen.
    const envDatei = path.join(PROJEKT, '.env');
    if (existsSync(envDatei) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envDatei);
    const laufend = await starteServer();
    let beendet = false;
    const beende = (signal) => {
      if (beendet) return;
      beendet = true;
      console.log(`${new Date().toISOString()} [Frittieröl] ${signal} empfangen – Server wird beendet …`);
      const notbremse = setTimeout(() => process.exit(1), 10000);
      notbremse.unref();
      laufend.schliessen().then(() => process.exit(0), (e) => {
        console.error(e);
        process.exit(1);
      });
    };
    process.on('SIGTERM', () => beende('SIGTERM'));
    process.on('SIGINT', () => beende('SIGINT'));
  } catch (e) {
    console.error(`${new Date().toISOString()} [Frittieröl] FEHLER: Start fehlgeschlagen: ${e.message}`);
    process.exit(1);
  }
}
