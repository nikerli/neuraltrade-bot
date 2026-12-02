// Zeitraum-Berechnung und Zählung für den Export (ohne DOM, unter node:test geprüft).

import { tagKey, tagKeyPlus, istTagKey, anzahlTage } from '../shared/zeit.js';

export const MAX_TAGE = 3700; // grösste Spanne, die der Server exportiert

export const SCHNELLWAHLEN = [
  { id: 'heute', text: 'Heute' },
  { id: 'woche', text: 'Diese Woche' },
  { id: 'monat', text: 'Dieser Monat' },
  { id: 'letzter-monat', text: 'Letzter Monat' },
  { id: 'jahr', text: 'Dieses Jahr' },
];

const zwei = (n) => String(n).padStart(2, '0');

/** Wochentag eines Tag-Keys: 0 = Montag … 6 = Sonntag. */
export function wochentag(key) {
  const [j, m, t] = key.split('-').map(Number);
  return (new Date(Date.UTC(j, m - 1, t)).getUTCDay() + 6) % 7;
}

/** Letzter Tag des Monats als Tag-Key. */
function monatsEnde(jahr, monat) {
  const d = new Date(Date.UTC(jahr, monat, 0)); // Tag 0 des Folgemonats
  return `${d.getUTCFullYear()}-${zwei(d.getUTCMonth() + 1)}-${zwei(d.getUTCDate())}`;
}

/**
 * Zeitraum zu einer Schnellwahl.
 * @param {'heute'|'woche'|'monat'|'letzter-monat'|'jahr'} wahl
 * @param {string} heuteKey heutiger Tag in der Betriebs-Zeitzone ('JJJJ-MM-TT')
 * @returns {{von: string, bis: string}}
 */
export function zeitraumFuer(wahl, heuteKey) {
  const [jahr, monat] = heuteKey.split('-').map(Number);
  switch (wahl) {
    case 'heute':
      return { von: heuteKey, bis: heuteKey };
    case 'woche':
      return { von: tagKeyPlus(heuteKey, -wochentag(heuteKey)), bis: heuteKey };
    case 'letzter-monat': {
      const j = monat === 1 ? jahr - 1 : jahr;
      const m = monat === 1 ? 12 : monat - 1;
      return { von: `${j}-${zwei(m)}-01`, bis: monatsEnde(j, m) };
    }
    case 'jahr':
      return { von: `${jahr}-01-01`, bis: heuteKey };
    case 'monat':
    default:
      return { von: `${jahr}-${zwei(monat)}-01`, bis: heuteKey };
  }
}

/** Standard-Zeitraum: erster Tag des laufenden Monats bis heute. */
export function standardZeitraum(jetzt, zeitzone) {
  return zeitraumFuer('monat', tagKey(jetzt, zeitzone));
}

/**
 * Prüft den gewählten Zeitraum.
 * @returns {{ok: true} | {ok: false, fehler: string}}
 */
export function pruefeZeitraum(von, bis) {
  if (!istTagKey(von) || !istTagKey(bis)) return { ok: false, fehler: 'Bitte ein gültiges Datum für «Von» und «Bis» wählen.' };
  if (von > bis) return { ok: false, fehler: '«Von» darf nicht nach «Bis» liegen.' };
  if (anzahlTage(von, bis) > MAX_TAGE) return { ok: false, fehler: 'Der Zeitraum ist zu lang (höchstens rund 10 Jahre).' };
  return { ok: true };
}

/**
 * Zählt die Einträge, die der Export enthalten wird: Tag in der Betriebs-Zeitzone innerhalb von..bis,
 * ohne Testdaten des Simulators. Noch nicht übertragene Einträge werden getrennt gezählt – sie
 * fehlen im Export, bis sie beim Server angekommen sind.
 */
export function zaehleEintraege(state, von, bis) {
  const zeitzone = state.einstellungen?.zeitzone;
  const imZeitraum = (satz) => {
    const tag = tagKey(satz.zeit, zeitzone);
    return tag >= von && tag <= bis;
  };
  const ergebnis = { messungen: 0, oelwechsel: 0, ueberschritten: 0, ausstehend: 0, test: 0 };
  for (const m of state.messungen || []) {
    if (!imZeitraum(m)) continue;
    if (m.quelle === 'simulator') { ergebnis.test++; continue; }
    if (m._ausstehend) { ergebnis.ausstehend++; continue; }
    ergebnis.messungen++;
    if (m.ueberschritten) ergebnis.ueberschritten++;
  }
  for (const o of state.oelwechsel || []) {
    if (!imZeitraum(o)) continue;
    if (o.test === true) { ergebnis.test++; continue; }
    if (o._ausstehend) { ergebnis.ausstehend++; continue; }
    ergebnis.oelwechsel++;
  }
  return ergebnis;
}

/** '12 Messungen und 1 Ölwechsel' */
export function zaehlText({ messungen, oelwechsel }) {
  const m = messungen === 1 ? '1 Messung' : `${messungen} Messungen`;
  const o = oelwechsel === 1 ? '1 Ölwechsel' : `${oelwechsel} Ölwechsel`;
  return `${m} und ${o}`;
}
