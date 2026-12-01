// Aufbereitung der Daten für den Verlauf (ohne DOM, unter node:test geprüft).

import { tagKey } from '../shared/zeit.js';

export const SEITENGROESSE = 150;

/** Name einer Fritteuse – auch für inaktive; unbekannte ids bekommen einen Platzhalter. */
export function fritteusenName(state, id) {
  const f = (state.fritteusen || []).find((x) => x.id === id);
  return f ? f.name : 'Unbekannte Fritteuse';
}

/**
 * Fritteusen für die Filter-Chips: alle aktiven und dazu inaktive, die noch Einträge haben.
 */
export function filterFritteusen(state) {
  const mitEintraegen = new Set();
  for (const m of state.messungen || []) mitEintraegen.add(m.fritteuseId);
  for (const o of state.oelwechsel || []) mitEintraegen.add(o.fritteuseId);
  return (state.fritteusen || [])
    .filter((f) => f.aktiv !== false || mitEintraegen.has(f.id))
    .slice()
    .sort((a, b) => (a.aktiv === false) - (b.aktiv === false) || (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0));
}

/**
 * Alle Messungen und Ölwechsel als eine Liste, neueste zuerst.
 * @returns {Array<{art: 'messung'|'oelwechsel', id: string, zeit: string, fritteuseId: string,
 *   fritteuseName: string, satz: object, ausstehend: boolean}>}
 */
export function baueVerlauf(state, { fritteuseId = null } = {}) {
  const namen = new Map((state.fritteusen || []).map((f) => [f.id, f.name]));
  const zeile = (art) => (satz) => ({
    art,
    id: satz.id,
    zeit: satz.zeit,
    fritteuseId: satz.fritteuseId,
    fritteuseName: namen.get(satz.fritteuseId) ?? 'Unbekannte Fritteuse',
    satz,
    ausstehend: satz._ausstehend === true,
  });
  const liste = [
    ...(state.messungen || []).map(zeile('messung')),
    ...(state.oelwechsel || []).map(zeile('oelwechsel')),
  ].filter((e) => fritteuseId == null || e.fritteuseId === fritteuseId);
  // Neueste zuerst; bei gleicher Zeit steht der Ölwechsel über der Messung.
  liste.sort((a, b) => {
    if (a.zeit !== b.zeit) return a.zeit < b.zeit ? 1 : -1;
    if (a.art === b.art) return 0;
    return a.art === 'oelwechsel' ? -1 : 1;
  });
  return liste;
}

/** Gruppiert eine (bereits sortierte) Liste nach Kalendertag der Betriebs-Zeitzone. */
export function gruppiereNachTag(eintraege, zeitzone) {
  const gruppen = [];
  let aktuelle = null;
  for (const e of eintraege) {
    const tag = tagKey(e.zeit, zeitzone);
    if (!aktuelle || aktuelle.tag !== tag) {
      aktuelle = { tag, eintraege: [] };
      gruppen.push(aktuelle);
    }
    aktuelle.eintraege.push(e);
  }
  return gruppen;
}

/** Text der Erfassungsart für die Detailansicht. */
export function quelleText(quelle) {
  if (quelle === 'bluetooth') return 'Bluetooth';
  if (quelle === 'manuell') return 'Von Hand';
  if (quelle === 'simulator') return 'Simulator (Testdaten)';
  return '–';
}
