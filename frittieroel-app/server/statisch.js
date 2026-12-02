// Statische Dateien aus public/: richtige MIME-Typen, ETag/304, gzip für Text,
// "no-cache" für alles, was sich mit einem Update ändert, lange Cache-Dauer für Icons.
// Sicher gegen Pfad-Tricks (.., kodierte Schrägstriche, Symlinks nach aussen, versteckte Dateien).

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const gzip = promisify(zlib.gzip);

const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
});

const KOMPRIMIERBAR = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.map', '.txt', '.svg']);
const BILDER = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.woff2']);
const LANGE_CACHE_DAUER = 'public, max-age=2592000'; // 30 Tage
const MAX_DATEI_BYTES = 25 * 1024 * 1024;
const MAX_CACHE_EINTRAEGE = 300;

/** true, wenn der Client gzip annimmt (und nicht mit q=0 ausschliesst). */
export function nimmtGzipAn(req) {
  const kopf = req.headers['accept-encoding'];
  if (typeof kopf !== 'string') return false;
  return kopf.split(',').some((teil) => {
    const [name, ...parameter] = teil.trim().toLowerCase().split(';');
    if (name.trim() !== 'gzip' && name.trim() !== '*') return false;
    const q = parameter.map((p) => p.trim()).find((p) => p.startsWith('q='));
    return q === undefined || Number(q.slice(2)) > 0;
  });
}

function etagPasst(req, etag) {
  const kopf = req.headers['if-none-match'];
  if (typeof kopf !== 'string') return false;
  const ohneSchwach = (wert) => wert.trim().replace(/^W\//, '');
  return kopf.trim() === '*' || kopf.split(',').some((teil) => ohneSchwach(teil) === ohneSchwach(etag));
}

export class StatischeDateien {
  #wurzel;
  #wurzelEcht = null;
  #cache = new Map(); // Pfad → { groesse, mtimeMs, inhalt, gz }

  constructor(wurzel) {
    this.#wurzel = path.resolve(wurzel);
  }

  /** Übersetzt den URL-Pfad in einen Dateipfad innerhalb von public/ – oder null. */
  #dateipfad(urlPfad) {
    let pfad;
    try { pfad = decodeURIComponent(urlPfad); } catch { return null; }
    if (pfad.includes('\0') || pfad.includes('\\')) return null;
    if (pfad.endsWith('/')) pfad += 'index.html';
    const teile = pfad.split('/').filter((t) => t !== '');
    // keine versteckten Dateien, kein "." / ".."; ausserdem nichts, was Windows umdeuten würde
    // (Laufwerke und Datenströme mit ":", Namen mit Punkt oder Leerzeichen am Ende)
    if (teile.some((t) => t.startsWith('.') || t.includes(':') || /[. ]$/.test(t))) return null;
    const datei = path.join(this.#wurzel, ...teile);
    return datei.startsWith(this.#wurzel + path.sep) ? datei : null;
  }

  async #lies(datei) {
    let info;
    try { info = await fs.stat(datei); } catch { return null; }
    if (!info.isFile() || info.size > MAX_DATEI_BYTES) return null;
    // Symlinks dürfen nicht aus public/ hinausführen.
    try {
      this.#wurzelEcht ??= await fs.realpath(this.#wurzel);
      const echt = await fs.realpath(datei);
      if (echt !== datei && !echt.startsWith(this.#wurzelEcht + path.sep)) return null;
    } catch { return null; }

    const bekannt = this.#cache.get(datei);
    if (bekannt && bekannt.groesse === info.size && bekannt.mtimeMs === info.mtimeMs) return bekannt;
    let inhalt;
    try { inhalt = await fs.readFile(datei); } catch { return null; }
    const eintrag = { groesse: info.size, mtimeMs: info.mtimeMs, inhalt, gz: null };
    if (this.#cache.size >= MAX_CACHE_EINTRAEGE) this.#cache.clear();
    this.#cache.set(datei, eintrag);
    return eintrag;
  }

  /**
   * Beantwortet eine GET/HEAD-Anfrage für eine statische Datei.
   * @returns {Promise<boolean>} false, wenn es die Datei nicht gibt (Aufrufer antwortet mit 404)
   */
  async liefere(req, res, urlPfad) {
    const datei = this.#dateipfad(urlPfad);
    if (!datei) return false;
    const eintrag = await this.#lies(datei);
    if (!eintrag) return false;

    const endung = path.extname(datei).toLowerCase();
    const etag = `W/"${eintrag.groesse.toString(16)}-${Math.round(eintrag.mtimeMs).toString(16)}"`;
    const immerFrisch = !BILDER.has(endung) || path.basename(datei) === 'sw.js';
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', immerFrisch ? 'no-cache' : LANGE_CACHE_DAUER);
    res.setHeader('Last-Modified', new Date(eintrag.mtimeMs).toUTCString());
    const komprimierbar = KOMPRIMIERBAR.has(endung);
    if (komprimierbar) res.setHeader('Vary', 'Accept-Encoding');

    if (etagPasst(req, etag)) {
      res.writeHead(304);
      res.end();
      return true;
    }

    let koerper = eintrag.inhalt;
    if (komprimierbar && koerper.length > 512 && nimmtGzipAn(req)) {
      eintrag.gz ??= await gzip(koerper);
      koerper = eintrag.gz;
      res.setHeader('Content-Encoding', 'gzip');
    }
    res.writeHead(200, {
      'Content-Type': MIME[endung] ?? 'application/octet-stream',
      'Content-Length': koerper.length,
    });
    res.end(req.method === 'HEAD' ? undefined : koerper);
    return true;
  }
}
