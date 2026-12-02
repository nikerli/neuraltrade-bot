// Zugriff auf den Server (HTTP-API und Server-Sent Events).
// fetch und EventSource werden übergeben, damit sich das Modul ohne Browser testen lässt.

export class ApiFehler extends Error {
  /**
   * @param {string} text   deutscher Text für die Anzeige
   * @param {object} [opt]
   * @param {number} [opt.status]    HTTP-Status (0 = keine Antwort)
   * @param {boolean} [opt.netzwerk] true = keine Verbindung zum Server
   */
  constructor(text, { status = 0, netzwerk = false, vomServer = false } = {}) {
    super(text);
    this.name = 'ApiFehler';
    this.status = status;
    this.netzwerk = netzwerk;
    /** true = die Antwort stammt von der App selbst (JSON mit «fehler»), nicht von einem Proxy davor */
    this.vomServer = vomServer;
  }
}

const STATUS_TEXTE = {
  400: 'Die Eingabe ist ungültig.',
  401: 'Nicht angemeldet.',
  403: 'Der Zugriff wurde vom Server abgelehnt.',
  404: 'Der Eintrag wurde nicht gefunden.',
  413: 'Die Datei ist zu gross.',
  429: 'Zu viele Versuche. Bitte später erneut versuchen.',
};

/**
 * @param {object} [opt]
 * @param {typeof fetch} [opt.fetch]
 * @param {string} [opt.basis]              Präfix für alle Adressen (Tests)
 * @param {number} [opt.zeitlimitMs]        Abbruch einer Anfrage ohne Antwort
 * @param {Function} [opt.EreignisQuelle]   EventSource-Klasse
 */
export function erstelleApi({
  fetch: holen = globalThis.fetch?.bind(globalThis),
  basis = '',
  zeitlimitMs = 20000,
  EreignisQuelle = globalThis.EventSource,
} = {}) {
  const api = {
    /** Wird bei jeder Antwort 401 aufgerufen (ausser beim Anmelden selbst). */
    aufNichtAngemeldet: null,
    /** Server-Uhr minus Geräte-Uhr in ms (null = noch unbekannt). */
    uhrVersatzMs: null,
  };

  async function anfrage(methode, pfad, { body, rohBody, zeitlimit = zeitlimitMs } = {}) {
    const optionen = {
      method: methode,
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    };
    if (methode !== 'GET') {
      // Der Server verlangt bei allen Änderungen JSON als Inhaltstyp.
      optionen.headers['Content-Type'] = 'application/json';
      optionen.body = rohBody != null ? rohBody : JSON.stringify(body ?? {});
    }
    let abbruch = null;
    let timer = null;
    if (typeof AbortController === 'function' && zeitlimit > 0) {
      abbruch = new AbortController();
      optionen.signal = abbruch.signal;
      timer = setTimeout(() => abbruch.abort(), zeitlimit);
    }
    let antwort;
    try {
      antwort = await holen(basis + pfad, optionen);
    } catch {
      throw new ApiFehler('Keine Verbindung zum Server.', { netzwerk: true });
    } finally {
      if (timer) clearTimeout(timer);
    }
    try {
      const serverZeit = Date.parse(antwort.headers?.get?.('Date') ?? '');
      if (Number.isFinite(serverZeit)) api.uhrVersatzMs = serverZeit - Date.now();
    } catch { /* ohne Zeitangabe geht es auch */ }
    let daten = null;
    try {
      daten = await antwort.json();
    } catch { /* keine oder ungültige JSON-Antwort */ }
    if (!antwort.ok) {
      const text = (daten && typeof daten.fehler === 'string' && daten.fehler) ||
        STATUS_TEXTE[antwort.status] || `Der Server meldet einen Fehler (${antwort.status}).`;
      if (antwort.status === 401 && pfad !== '/api/login' && typeof api.aufNichtAngemeldet === 'function') {
        try { api.aufNichtAngemeldet(); } catch { /* Anzeige-Fehler dürfen die Anfrage nicht stören */ }
      }
      throw new ApiFehler(text, { status: antwort.status, vomServer: !!(daten && typeof daten.fehler === 'string') });
    }
    if (daten == null) throw new ApiFehler('Der Server hat unerwartete Daten geliefert.', { status: antwort.status });
    return daten;
  }

  const id = (wert) => encodeURIComponent(String(wert));

  Object.assign(api, {
    gesund: () => anfrage('GET', '/api/health', { zeitlimit: 8000 }),
    session: () => anfrage('GET', '/api/session'),
    anmelden: (code) => anfrage('POST', '/api/login', { body: { code } }),
    abmelden: () => anfrage('POST', '/api/logout'),
    state: () => anfrage('GET', '/api/state'),
    messungAnlegen: (messung) => anfrage('POST', '/api/messungen', { body: messung }),
    messungAendern: (messungId, aenderung) => anfrage('PATCH', `/api/messungen/${id(messungId)}`, { body: aenderung }),
    messungLoeschen: (messungId) => anfrage('DELETE', `/api/messungen/${id(messungId)}`),
    oelwechselAnlegen: (oelwechsel) => anfrage('POST', '/api/oelwechsel', { body: oelwechsel }),
    oelwechselLoeschen: (oelwechselId) => anfrage('DELETE', `/api/oelwechsel/${id(oelwechselId)}`),
    einstellungenSpeichern: (teil) => anfrage('PUT', '/api/einstellungen', { body: teil }),
    fritteusenSpeichern: (fritteusen) => anfrage('PUT', '/api/fritteusen', { body: { fritteusen } }),
    wiederherstellen: (backupText) => anfrage('POST', '/api/restore', { rohBody: backupText, zeitlimit: 120000 }),

    /**
     * Öffnet den Ereignis-Kanal. Gibt null zurück, wenn der Browser keine Server-Sent Events kennt.
     * @returns {{schliessen: () => void, geschlossen: () => boolean}|null}
     */
    oeffneEreignisse({ aufBereit, aufAenderung, aufFehler } = {}) {
      if (typeof EreignisQuelle !== 'function') return null;
      let quelle;
      try {
        quelle = new EreignisQuelle(basis + '/api/events');
      } catch {
        return null;
      }
      const lies = (ereignis) => {
        try { return JSON.parse(ereignis.data); } catch { return null; }
      };
      quelle.addEventListener('bereit', (e) => aufBereit?.(lies(e) ?? {}));
      quelle.addEventListener('aenderung', (e) => aufAenderung?.(lies(e)));
      quelle.addEventListener('error', () => aufFehler?.({ geschlossen: quelle.readyState === 2 }));
      return {
        schliessen: () => quelle.close(),
        geschlossen: () => quelle.readyState === 2,
      };
    },
  });

  return api;
}

/** Adresse für den Export als Datei. */
export function exportAdresse(format, von, bis) {
  return `/api/export.${format}?von=${encodeURIComponent(von)}&bis=${encodeURIComponent(bis)}`;
}
