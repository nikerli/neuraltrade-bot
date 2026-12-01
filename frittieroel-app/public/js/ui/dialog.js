// Grundgerüst für alle Dialoge (<dialog>-Element, modal).
// Der Browser hält den Fokus im Dialog und gibt ihn beim Schliessen an das vorherige Element zurück.

import { el, knopf, neueDomId, haengeAn } from './dom.js';
import { icon } from './icons.js';

/**
 * Öffnet einen modalen Dialog.
 * @param {object} opt
 * @param {string} opt.titel
 * @param {string} [opt.testid]
 * @param {string} [opt.klasse]        zusätzliche CSS-Klasse (z.B. 'dialog-alarm')
 * @param {boolean} [opt.schliessbar]  false: weder Schliessen-Knopf noch Esc
 * @param {Array|Node} [opt.inhalt]
 * @param {Array|Node} [opt.fuss]      Schaltflächen
 * @param {Node} [opt.symbol]          Symbol vor dem Titel
 * @returns {{dialog: HTMLDialogElement, inhalt: HTMLElement, fuss: HTMLElement,
 *            schliessen: (wert?: string) => void, geschlossen: Promise<string>}}
 */
export function oeffneDialog({ titel, testid = null, klasse = '', schliessbar = true, inhalt = [], fuss = [], symbol = null }) {
  const titelId = neueDomId('dialog-titel');
  const dialog = el('dialog', { class: `dialog ${klasse}`.trim(), testid, 'aria-labelledby': titelId });

  let fertig;
  let beendet = false;
  const geschlossen = new Promise((r) => { fertig = r; });
  /** Schliesst den Dialog sofort und meldet das Ergebnis (mehrfache Aufrufe sind harmlos). */
  function beende(wert) {
    if (beendet) return;
    beendet = true;
    try { if (dialog.open) dialog.close(wert); } catch { /* schon geschlossen */ }
    dialog.remove();
    fertig(wert || 'abbruch');
  }

  const kopf = el('header', { class: 'dialog-kopf' },
    symbol,
    el('h2', { id: titelId }, titel),
    schliessbar && el('button', {
      type: 'button', class: 'icon-knopf', 'aria-label': 'Schliessen', onclick: () => beende('abbruch'),
    }, icon('x')));
  const inhaltEl = el('div', { class: 'dialog-inhalt' });
  haengeAn(inhaltEl, [inhalt]);
  const fussEl = el('footer', { class: 'dialog-fuss' });
  haengeAn(fussEl, [fuss]);
  dialog.append(kopf, inhaltEl, fussEl);
  document.body.append(dialog);

  dialog.addEventListener('cancel', (e) => { if (!schliessbar) e.preventDefault(); }); // Esc-Taste
  dialog.addEventListener('close', () => beende(dialog.returnValue || 'abbruch'));
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', ''); // sehr alte Browser: nicht modal, aber bedienbar

  return {
    dialog,
    inhalt: inhaltEl,
    fuss: fussEl,
    schliessen: (wert = 'ok') => beende(wert),
    geschlossen,
  };
}

/**
 * Rückfrage mit zwei Schaltflächen.
 * @returns {Promise<boolean>} true, wenn bestätigt
 */
export async function bestaetige({ titel, text, okText = 'OK', abbrechenText = 'Abbrechen', gefaehrlich = false, testid = 'dialog-bestaetigen' }) {
  let d;
  const ok = knopf(okText, { art: gefaehrlich ? 'gefahr' : 'primaer', testid: 'bestaetigen-ok', onclick: () => d.schliessen('ok') });
  const abbrechen = knopf(abbrechenText, { testid: 'bestaetigen-abbrechen', onclick: () => d.schliessen('abbruch') });
  d = oeffneDialog({
    titel,
    testid,
    inhalt: (Array.isArray(text) ? text : [text]).map((t) => el('p', null, t)),
    fuss: [abbrechen, ok],
  });
  return (await d.geschlossen) === 'ok';
}

/** Fehlerzeile für Formulare in Dialogen (leer = unsichtbar). */
export function fehlerZeile() {
  const zeile = el('p', { class: 'formular-fehler', role: 'alert', hidden: true });
  return {
    element: zeile,
    zeige(text) { zeile.textContent = text; zeile.hidden = !text; },
    leere() { zeile.textContent = ''; zeile.hidden = true; },
  };
}
