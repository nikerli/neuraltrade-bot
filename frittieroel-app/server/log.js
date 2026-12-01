// Kleine Protokoll-Hilfe: einheitliches Präfix, abschaltbar für Tests (still: true).

const PRAEFIX = '[Frittieröl]';

function zeitstempel() {
  return new Date().toISOString();
}

export function erzeugeLog(still = false) {
  if (still) {
    return { info() {}, warn() {}, fehler() {}, laut() {} };
  }
  return {
    info: (...teile) => console.log(zeitstempel(), PRAEFIX, ...teile),
    warn: (...teile) => console.warn(zeitstempel(), PRAEFIX, 'WARNUNG:', ...teile),
    fehler: (...teile) => console.error(zeitstempel(), PRAEFIX, 'FEHLER:', ...teile),
    /** Unübersehbarer Block für Dinge, die der Betreiber wissen MUSS. */
    laut: (...zeilen) => {
      const balken = '!'.repeat(78);
      console.error(['', balken, ...zeilen.map((z) => `!! ${z}`), balken, ''].join('\n'));
    },
  };
}
