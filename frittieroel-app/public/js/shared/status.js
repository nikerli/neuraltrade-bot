// Fachlogik, die im Browser UND auf dem Server gilt:
// - Wann gilt ein Grenzwert als überschritten?
// - Welche Fritteuse ist heute gemessen, welche offen?
// - Bei welcher Fritteuse steht eine Ölwechsel-Warnung an?
// - Welche Fritteuse ist als nächste an der Reihe?

import { tagKey } from './zeit.js';

export const STANDARD_GRENZWERT = 24; // % TPM (Geräte-Standard testo 270 BT; gesetzl. Höchstwert CH: 27 %)
export const GRENZWERT_MIN = 1;
export const GRENZWERT_MAX = 40;
export const TPM_MIN = 0;
export const TPM_MAX = 40;   // Messbereich testo 270 BT
export const TEMP_MIN = 40;  // °C, Messbereich testo 270 BT
export const TEMP_MAX = 200;

/** Überschritten heisst: TPM-Wert liegt ÜBER dem Grenzwert (wie die rote Anzeige am testo 270 BT). */
export function istUeberschritten(tpm, grenzwert) {
  return Number(tpm) > Number(grenzwert);
}

export function aktiveFritteusen(state) {
  return (state.fritteusen || [])
    .filter((f) => f.aktiv !== false)
    .slice()
    .sort((a, b) => (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0));
}

const nachZeit = (a, b) => (a.zeit < b.zeit ? -1 : a.zeit > b.zeit ? 1 : 0);

/**
 * Status jeder aktiven Fritteuse.
 * @returns {Array<{fritteuse, heuteAlle, heute, letzteMessung, letzterOelwechsel, warnung, erledigt}>}
 *   Ohne mitTest werden Test-Messungen (quelle 'simulator') und Test-Ölwechsel (test: true) übergangen.
 *   heute             – jüngste Messung des heutigen Tages (oder null)
 *   warnung           – jüngste Messung mit überschrittenem Grenzwert, die NACH dem letzten
 *                       Ölwechsel liegt (oder null). Bleibt bestehen, bis ein Ölwechsel erfasst ist.
 */
export function fritteusenStatus(state, jetzt = new Date(), { mitTest = false } = {}) {
  const zeitzone = state.einstellungen?.zeitzone;
  const heuteKey = tagKey(jetzt, zeitzone);
  // Test-Einträge aus dem Demo-Modus zählen im echten Betrieb nicht (mitTest: nur das Demo-Gerät).
  const echt = (liste) => (mitTest ? liste : liste.filter((e) => e.quelle !== 'simulator' && e.test !== true));
  const messungen = echt(state.messungen || []).slice().sort(nachZeit);
  const oelwechsel = echt(state.oelwechsel || []).slice().sort(nachZeit);

  return aktiveFritteusen(state).map((fritteuse) => {
    const eigene = messungen.filter((m) => m.fritteuseId === fritteuse.id);
    const wechsel = oelwechsel.filter((o) => o.fritteuseId === fritteuse.id);
    const letzterOelwechsel = wechsel.length ? wechsel[wechsel.length - 1] : null;
    const heuteAlle = eigene.filter((m) => tagKey(m.zeit, zeitzone) === heuteKey);
    const seitWechsel = letzterOelwechsel ? eigene.filter((m) => m.zeit > letzterOelwechsel.zeit) : eigene;
    const ueberschritten = seitWechsel.filter((m) => m.ueberschritten);
    return {
      fritteuse,
      heuteAlle,
      heute: heuteAlle.length ? heuteAlle[heuteAlle.length - 1] : null,
      letzteMessung: eigene.length ? eigene[eigene.length - 1] : null,
      letzterOelwechsel,
      warnung: ueberschritten.length ? ueberschritten[ueberschritten.length - 1] : null,
      erledigt: heuteAlle.length > 0,
    };
  });
}

/**
 * Nächste offene (heute noch nicht gemessene) Fritteuse.
 * Mit nachId wird ab der Fritteuse NACH dieser gesucht (umlaufend) – so springt die App
 * nach einer Messung zur nächsten offenen weiter, auch wenn von Hand eine andere
 * Reihenfolge gewählt wurde.
 */
export function naechsteOffene(statusListe, nachId = null) {
  if (!statusListe.length) return null;
  let start = 0;
  if (nachId != null) {
    const i = statusListe.findIndex((s) => s.fritteuse.id === nachId);
    if (i >= 0) start = i + 1;
  }
  for (let k = 0; k < statusListe.length; k++) {
    const s = statusListe[(start + k) % statusListe.length];
    if (!s.erledigt) return s.fritteuse.id;
  }
  return null;
}

/** Auf eine Nachkommastelle runden (Auflösung des testo 270 BT: 0,1). */
export function runde1(wert) {
  return Math.round(Number(wert) * 10) / 10;
}

/** '18.5' – Schweizer Schreibweise mit Punkt und immer einer Nachkommastelle. */
export function formatWert(wert) {
  if (wert == null || !Number.isFinite(Number(wert))) return '–';
  return runde1(wert).toFixed(1);
}
