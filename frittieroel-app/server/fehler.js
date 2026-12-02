// Fehler, der als HTTP-Antwort { "fehler": "<Text>" } an den Client geht.
// Alles andere (unerwartete Ausnahmen) wird als 500 ohne Details beantwortet.

export class ApiFehler extends Error {
  /**
   * @param {number} status       HTTP-Status (4xx/5xx)
   * @param {string} text         deutscher Text für die Anzeige
   * @param {object|null} kopfzeilen  zusätzliche Antwort-Kopfzeilen (z.B. Retry-After)
   */
  constructor(status, text, kopfzeilen = null) {
    super(text);
    this.name = 'ApiFehler';
    this.status = status;
    this.kopfzeilen = kopfzeilen;
  }
}

export const istObjekt = (wert) => typeof wert === 'object' && wert !== null && !Array.isArray(wert);
