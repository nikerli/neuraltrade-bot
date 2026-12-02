// Tab «Verlauf»: alle Messungen und Ölwechsel, neueste zuerst, nach Tagen gruppiert.

import { el, knopf, setzeInhalt } from './dom.js';
import { icon } from './icons.js';
import { formatUhrzeit, formatDatumLang, tagKey } from '../shared/zeit.js';
import { werteText } from '../messablauf.js';
import { baueVerlauf, gruppiereNachTag, filterFritteusen, SEITENGROESSE } from './verlauf-logik.js';

export function erstelleVerlauf(app, wurzel) {
  let filter = null;            // fritteuseId oder null = alle
  let sichtbar = SEITENGROESSE; // Anzahl gezeichneter Zeilen

  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Nach Fritteuse filtern' });
  const liste = el('div', { class: 'verlauf-liste' });
  setzeInhalt(wurzel, el('h2', { class: 'ansicht-titel' }, 'Verlauf'), chips, liste);

  function setzeFilter(fritteuseId) {
    filter = fritteuseId;
    sichtbar = SEITENGROESSE;
    zeichne();
  }

  function zeichneChips(state) {
    const fritteusen = filterFritteusen(state);
    if (filter != null && !fritteusen.some((f) => f.id === filter)) filter = null;
    const chip = (text, id, inaktiv = false) => el('button', {
      type: 'button', class: 'chip-knopf', 'aria-pressed': String(filter === id),
      testid: id == null ? 'filter-alle' : `filter-${id}`,
      onclick: () => setzeFilter(id),
    }, text, inaktiv && el('span', { class: 'chip-zusatz' }, ' (inaktiv)'));
    setzeInhalt(chips, chip('Alle', null), fritteusen.map((f) => chip(f.name, f.id, f.aktiv === false)));
  }

  function baueZeile(e, zone) {
    const satz = e.satz;
    const istMessung = e.art === 'messung';
    const ueberschritten = istMessung && satz.ueberschritten;
    return el('button', {
      type: 'button',
      class: `zeile${ueberschritten ? ' zeile-rot' : ''}${istMessung ? '' : ' zeile-oel'}`,
      testid: `eintrag-${e.id}`,
      data: { art: e.art },
      onclick: () => app.oeffneEintrag(e.art, e.id),
    },
    el('span', { class: 'zeile-zeit' }, formatUhrzeit(e.zeit, zone)),
    el('span', { class: 'zeile-haupt' },
      el('span', { class: 'zeile-name' }, e.fritteuseName),
      istMessung
        ? el('span', { class: 'zeile-werte' }, werteText(satz.tpm, satz.temp))
        : el('span', { class: 'zeile-werte zeile-werte-oel' }, icon('tropfen'), 'Ölwechsel'),
      !istMessung && satz.bemerkung && el('span', { class: 'zeile-bemerkung' }, satz.bemerkung),
      ueberschritten && el('span', { class: 'zeile-warnung' }, icon('warnung'), 'Grenzwert überschritten'),
      (satz.quelle === 'simulator' || satz.quelle === 'manuell' || e.ausstehend) && el('span', { class: 'zeile-marken' },
        (satz.quelle === 'simulator' || satz.test === true) && el('span', { class: 'marke marke-test' }, 'TEST'),
        satz.quelle === 'manuell' && el('span', { class: 'marke marke-hand' }, 'Manuell'),
        e.ausstehend && el('span', { class: 'marke marke-wartet' }, icon('uhr'), 'wird gesendet'))),
    icon('weiter', { klasse: 'zeile-pfeil' }));
  }

  let gezeichnet = null; // [state, filter, sichtbar, tag] des letzten Zeichnens

  function zeichne() {
    const state = app.state;
    const zone = app.zeitzone();
    // Unveränderte Daten nicht neu zeichnen (sonst ginge ein gerade begonnenes Antippen verloren).
    const jetzt = [state, filter, sichtbar, tagKey(app.jetzt(), zone), app.zustand.geladen];
    if (gezeichnet && jetzt.every((wert, i) => wert === gezeichnet[i])) return;
    gezeichnet = jetzt;
    zeichneChips(state);
    if (!app.zustand.geladen) {
      setzeInhalt(liste, el('p', { class: 'leer-text' }, 'Daten werden geladen …'));
      return;
    }
    const alle = baueVerlauf(state, { fritteuseId: filter });
    if (!alle.length) {
      setzeInhalt(liste, el('p', { class: 'leer-text' },
        filter == null ? 'Noch keine Messungen oder Ölwechsel erfasst.' : 'Für diese Fritteuse gibt es noch keine Einträge.'));
      return;
    }
    const heute = tagKey(app.jetzt(), zone);
    const gruppen = gruppiereNachTag(alle.slice(0, sichtbar), zone);
    const teile = gruppen.map((g) => el('section', { class: 'tag-gruppe' },
      el('h3', { class: 'tag-titel' },
        g.tag === heute ? 'Heute · ' : '', formatDatumLang(g.eintraege[0].zeit, zone)),
      el('div', { class: 'zeilen' }, g.eintraege.map((e) => baueZeile(e, zone)))));
    if (alle.length > sichtbar) {
      teile.push(el('div', { class: 'mehr' },
        el('p', { class: 'leer-text' }, `${sichtbar} von ${alle.length} Einträgen angezeigt`),
        knopf('Weitere anzeigen', { testid: 'verlauf-mehr', onclick: () => { sichtbar += SEITENGROESSE; zeichne(); } })));
    }
    setzeInhalt(liste, teile);
  }

  return { zeichne, setzeFilter };
}
