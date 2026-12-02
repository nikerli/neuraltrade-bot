// Kurze Meldungen am unteren Bildschirmrand.
// Wo der Browser die Popover-Schnittstelle kennt, liegt der Behälter in der obersten Ebene –
// so bleibt eine Meldung («Fritteuse 2 gespeichert …») auch über einem offenen Dialog lesbar.

import { el } from './dom.js';
import { icon } from './icons.js';

const SYMBOLE = { ok: 'haken', fehler: 'warnung', warnung: 'warnung', info: 'info' };
const MAX_SICHTBAR = 2;

export function erstelleToast(behaelter) {
  const mitPopover = typeof behaelter.showPopover === 'function';
  if (mitPopover) behaelter.setAttribute('popover', 'manual');

  function nachOben() {
    if (!mitPopover) return;
    try {
      if (behaelter.matches(':popover-open')) behaelter.hidePopover();
      behaelter.showPopover();
    } catch { /* ohne oberste Ebene geht es auch */ }
  }

  function entferne(meldung) {
    if (!meldung.isConnected) return;
    meldung.remove();
    if (mitPopover && !behaelter.childElementCount) {
      try { behaelter.hidePopover(); } catch { /* egal */ }
    }
  }

  /**
   * @param {string} text
   * @param {'ok'|'fehler'|'warnung'|'info'} [art]
   * @param {number} [dauerMs] 0 = bleibt, bis sie angetippt wird
   */
  function zeige(text, art = 'ok', dauerMs = null) {
    const dauer = dauerMs ?? (art === 'fehler' ? 8000 : art === 'warnung' ? 6000 : 4000);
    const meldung = el('div', { class: `toast toast-${art}`, role: art === 'fehler' ? 'alert' : 'status' },
      icon(SYMBOLE[art] || 'info'), el('span', null, text));
    while (behaelter.childElementCount >= MAX_SICHTBAR) behaelter.firstElementChild.remove();
    behaelter.append(meldung);
    nachOben();
    // Antippen schliesst die Meldung; mit dauerMs = 0 bleibt sie bis dahin stehen.
    meldung.addEventListener('click', () => entferne(meldung));
    if (dauer > 0) setTimeout(() => entferne(meldung), dauer);
    return meldung;
  }

  return { zeige };
}
