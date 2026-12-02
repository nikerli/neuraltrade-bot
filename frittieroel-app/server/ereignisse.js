// Server-Sent Events: verteilt jede gespeicherte Änderung an alle verbundenen Handys.
//
//   beim Verbinden:  event: bereit     data: {"rev": N}
//   pro Änderung:    event: aenderung  data: {"rev": N, "typ": T, "aktion": A, "daten": D}
//   alle 25 s:       : ping            (hält die Verbindung durch Proxys offen)

export const PING_MS = 25000;
const MAX_VERBINDUNGEN = 300;
// Liest ein Client nicht mehr mit, wird seine Verbindung getrennt (er lädt nach dem Neuverbinden alles neu).
const MAX_STAU_BYTES = 1024 * 1024;

export class EreignisVerteiler {
  #verbindungen = new Map(); // res → { sitzung }
  #timer = null;
  #log;
  #pingMs;

  constructor({ log = null, pingMs = PING_MS } = {}) {
    this.#log = log ?? { info() {}, warn() {}, fehler() {} };
    this.#pingMs = pingMs;
  }

  get anzahl() { return this.#verbindungen.size; }

  /**
   * Übernimmt eine Anfrage als Ereignis-Strom.
   * @param {string|null} sitzung  Hash der Sitzung (zum Trennen beim Abmelden)
   * @returns {boolean} false, wenn zu viele Verbindungen offen sind (Antwort ist dann noch unberührt)
   */
  verbinde(req, res, rev, sitzung = null, instanz = null) {
    if (this.#verbindungen.size >= MAX_VERBINDUNGEN) return false;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    req.socket.setKeepAlive(true, 30000);
    res.write(`retry: 3000\nevent: bereit\ndata: ${JSON.stringify(instanz ? { rev, instanz } : { rev })}\n\n`);

    this.#verbindungen.set(res, { sitzung });
    const trennen = () => this.#entferne(res);
    res.on('close', trennen);
    res.on('error', trennen);
    this.#starteTimer();
    return true;
  }

  /** Sendet eine Änderung an alle: { rev, typ, aktion, daten }. */
  sende(ereignis) {
    this.#schreibeAllen(`event: aenderung\ndata: ${JSON.stringify(ereignis)}\n\n`);
  }

  /** Trennt alle Verbindungen einer Sitzung (nach dem Abmelden). */
  trenneSitzung(sitzung) {
    if (sitzung === null) return;
    for (const [res, info] of this.#verbindungen) {
      if (info.sitzung === sitzung) this.#beende(res);
    }
  }

  /** Beendet alle Verbindungen (beim Herunterfahren). */
  schliessen() {
    for (const res of [...this.#verbindungen.keys()]) this.#beende(res);
    this.#stoppeTimer();
  }

  #schreibeAllen(text) {
    for (const res of [...this.#verbindungen.keys()]) {
      try {
        if (res.destroyed || res.writableEnded) { this.#entferne(res); continue; }
        if (res.writableLength > MAX_STAU_BYTES) { this.#beende(res); continue; }
        res.write(text);
      } catch (e) {
        this.#log.warn(`Ereignis-Verbindung fehlerhaft: ${e.message}`);
        this.#beende(res);
      }
    }
  }

  #beende(res) {
    this.#entferne(res);
    const socket = res.socket;
    try { res.end(); } catch { /* schon zu */ }
    // Die Verbindung nicht für weitere Anfragen offen halten: schliessen, sobald alles gesendet ist.
    try { socket?.destroySoon(); } catch { /* schon zu */ }
  }

  #entferne(res) {
    this.#verbindungen.delete(res);
    if (this.#verbindungen.size === 0) this.#stoppeTimer();
  }

  #starteTimer() {
    if (this.#timer) return;
    this.#timer = setInterval(() => this.#schreibeAllen(': ping\n\n'), this.#pingMs);
    this.#timer.unref();
  }

  #stoppeTimer() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
