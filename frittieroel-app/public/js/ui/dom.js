// Kleine DOM-Helfer. Inhalte werden immer als Text gesetzt (nie als HTML), damit Daten aus der
// Datenbank oder vom Messgerät nichts in die Seite einschleusen können.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Erzeugt ein Element.
 *   el('button', { class: 'knopf', testid: 'verbinden', onclick: fn }, 'Verbinden')
 * Besondere Attribute: class, testid (-> data-testid), data: {…}, on<ereignis>: Funktion.
 * Kinder: Knoten, Texte, Arrays davon; null/false werden übersprungen.
 */
export function el(tag, attribute = null, ...kinder) {
  const e = document.createElement(tag);
  let wert;
  if (attribute) {
    for (const [name, v] of Object.entries(attribute)) {
      if (v == null || v === false) continue;
      if (name === 'class') e.className = v;
      else if (name === 'testid') e.dataset.testid = v;
      else if (name === 'data') { for (const [k, d] of Object.entries(v)) if (d != null) e.dataset[k] = String(d); }
      else if (name === 'value') wert = v;
      else if (name.startsWith('on') && typeof v === 'function') e.addEventListener(name.slice(2), v);
      else if (v === true) e.setAttribute(name, '');
      else e.setAttribute(name, String(v));
    }
  }
  haengeAn(e, kinder);
  // value erst nach den Kindern setzen (bei <select> müssen die Optionen schon da sein)
  if (wert !== undefined) e.value = String(wert);
  return e;
}

export function haengeAn(eltern, kinder) {
  for (const kind of kinder) {
    if (kind == null || kind === false) continue;
    if (Array.isArray(kind)) haengeAn(eltern, kind);
    else eltern.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
  }
  return eltern;
}

/** Ersetzt den Inhalt eines Elements. */
export function setzeInhalt(element, ...kinder) {
  element.replaceChildren();
  haengeAn(element, kinder);
  return element;
}

/** SVG-Element mit Attributen. */
export function svg(tag, attribute = {}, ...kinder) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [name, v] of Object.entries(attribute)) {
    if (v != null && v !== false) e.setAttribute(name, String(v));
  }
  for (const kind of kinder) if (kind) e.append(kind);
  return e;
}

let zaehler = 0;
/** Eindeutige id für die Verknüpfung von Beschriftung und Feld. */
export function neueDomId(praefix = 'fk') {
  zaehler += 1;
  return `${praefix}-${zaehler}`;
}

/**
 * Beschriftetes Formularfeld.
 * @returns {HTMLElement} <div class="feld"> mit <label>, dem Feld und optionalem Hilfetext
 */
export function feld(beschriftung, eingabe, { hilfe = null, klasse = '', daneben = null } = {}) {
  const id = eingabe.id || neueDomId('feld');
  eingabe.id = id;
  // daneben: Schaltfläche rechts neben dem Feld (z.B. «Speichern»)
  const teile = [el('label', { for: id }, beschriftung), daneben ? el('div', { class: 'eingabe-mit-knopf' }, eingabe, daneben) : eingabe];
  if (hilfe) {
    const hilfeId = `${id}-hilfe`;
    eingabe.setAttribute('aria-describedby', hilfeId);
    teile.push(el('p', { class: 'feld-hilfe', id: hilfeId }, hilfe));
  }
  return el('div', { class: `feld ${klasse}`.trim() }, teile);
}

/** Schaltfläche mit einheitlichen Klassen. art: 'primaer' | 'sekundaer' | 'gefahr' | 'text' | 'leise' */
export function knopf(text, { art = 'sekundaer', symbol = null, klein = false, breit = false, ...attribute } = {}) {
  const klassen = ['knopf', `knopf-${art}`];
  if (klein) klassen.push('knopf-klein');
  if (breit) klassen.push('knopf-breit');
  if (attribute.class) klassen.push(attribute.class);
  return el('button', { type: 'button', ...attribute, class: klassen.join(' ') }, symbol, el('span', null, text));
}
