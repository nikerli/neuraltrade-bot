// Tab «Export»: Zeitraum wählen, Excel- oder PDF-Datei herunterladen.

import { el, feld, knopf, setzeInhalt } from './dom.js';
import { icon } from './icons.js';
import { tagKey, tagKeyAnzeige } from '../shared/zeit.js';
import { exportAdresse } from '../api.js';
import { SCHNELLWAHLEN, zeitraumFuer, standardZeitraum, pruefeZeitraum, zaehleEintraege, zaehlText } from './export-logik.js';

export function erstelleExport(app, wurzel) {
  let gesetzt = false; // Standard-Zeitraum erst setzen, wenn die Zeitzone des Betriebs bekannt ist

  const von = el('input', { type: 'date', testid: 'export-von', required: true, min: '2020-01-01' });
  const bis = el('input', { type: 'date', testid: 'export-bis', required: true, min: '2020-01-01' });
  const schnell = el('div', { class: 'chips', role: 'group', 'aria-label': 'Zeitraum-Schnellwahl' },
    SCHNELLWAHLEN.map((w) => el('button', {
      type: 'button', class: 'chip-knopf', testid: `export-schnell-${w.id}`,
      onclick: () => {
        const z = zeitraumFuer(w.id, tagKey(app.jetzt(), app.zeitzone()));
        von.value = z.von;
        bis.value = z.bis;
        vonHand = true;
        zeichne();
      },
    }, w.text)));
  const fehler = el('p', { class: 'formular-fehler', role: 'alert', hidden: true });
  const anzahl = el('p', { class: 'export-anzahl', testid: 'export-anzahl', 'aria-live': 'polite' });
  const hinweise = el('div', { class: 'export-hinweise' });

  const link = (format, testid, symbol, titel, unter) => el('a', {
    class: 'knopf knopf-primaer knopf-gross export-link', testid, download: true,
  }, icon(symbol), el('span', { class: 'export-link-text' }, el('strong', null, titel), el('small', null, unter)));
  const xlsx = link('xlsx', 'export-xlsx', 'tabelle', 'Excel herunterladen (.xlsx)', 'Tabelle mit Zusammenfassung');
  const pdf = link('pdf', 'export-pdf', 'datei', 'PDF herunterladen', 'Nachweis für die Lebensmittelkontrolle');

  let vonHand = false;   // Zeitraum wurde vom Benutzer gewählt (Feld oder Schnellwahl)
  let vorgabeTag = null; // Tag, an dem die Vorgabe gesetzt wurde
  const gewaehlt = () => { vonHand = true; zeichne(); };
  von.addEventListener('change', gewaehlt);
  bis.addEventListener('change', gewaehlt);
  von.addEventListener('input', gewaehlt);
  bis.addEventListener('input', gewaehlt);

  setzeInhalt(wurzel,
    el('h2', { class: 'ansicht-titel' }, 'Export'),
    el('section', { class: 'karte' },
      el('h3', { class: 'abschnitt-titel' }, 'Zeitraum'),
      el('div', { class: 'feld-reihe' }, feld('Von', von), feld('Bis', bis)),
      schnell,
      fehler,
      anzahl),
    el('section', { class: 'karte' },
      el('h3', { class: 'abschnitt-titel' }, 'Herunterladen'),
      el('p', { class: 'abschnitt-text' },
        'Der Export enthält pro Eintrag Datum, Uhrzeit, Fritteuse, TPM-Wert, Temperatur und ob der Grenzwert überschritten war – dazu alle Ölwechsel.'),
      el('div', { class: 'export-knoepfe' }, xlsx, pdf),
      hinweise));

  function setzeLink(a, format, ok) {
    if (ok) {
      a.setAttribute('href', exportAdresse(format, von.value, bis.value));
      a.removeAttribute('aria-disabled');
      a.removeAttribute('tabindex');
    } else {
      a.removeAttribute('href');
      a.setAttribute('aria-disabled', 'true');
      a.setAttribute('tabindex', '-1');
    }
  }

  let gezeichnet = null; // Signatur des letzten Zeichnens

  function zeichne() {
    const zone = app.zeitzone();
    const heute = tagKey(app.jetzt(), zone);
    // Vorgabe (laufender Monat bis heute). Bleibt die App über Mitternacht offen und wurde der
    // Zeitraum nicht von Hand gewählt, wandert die Vorgabe mit dem Tag mit.
    if (app.zustand.geladen && (!gesetzt || (!vonHand && vorgabeTag !== heute))) {
      const z = standardZeitraum(app.jetzt(), zone);
      von.value = z.von;
      bis.value = z.bis;
      gesetzt = true;
      vorgabeTag = heute;
    }
    von.max = heute;
    bis.max = heute;

    const pruefung = pruefeZeitraum(von.value, bis.value);
    const z = pruefung.ok ? zaehleEintraege(app.state, von.value, bis.value) : null;
    const betriebFehlt = app.zustand.geladen && !String(app.state.einstellungen.betriebName ?? '').trim();
    // Unverändertes nicht neu aufbauen (sonst ginge ein gerade begonnenes Antippen verloren).
    const signatur = JSON.stringify([von.value, bis.value, gesetzt, pruefung, z, betriebFehlt, app.zustand.online]);
    if (signatur === gezeichnet) return;
    gezeichnet = signatur;

    fehler.hidden = pruefung.ok || !gesetzt;
    fehler.textContent = pruefung.ok ? '' : pruefung.fehler;
    setzeLink(xlsx, 'xlsx', pruefung.ok);
    setzeLink(pdf, 'pdf', pruefung.ok);

    const teile = [];
    if (z) {
      anzahl.textContent = `${tagKeyAnzeige(von.value)} bis ${tagKeyAnzeige(bis.value)}: ${zaehlText(z)}` +
        (z.ueberschritten ? `, davon ${z.ueberschritten} über dem Grenzwert` : '');
      if (z.ausstehend) {
        teile.push(el('div', { class: 'hinweis hinweis-warnung' }, icon('uhr'),
          el('p', null, z.ausstehend === 1
            ? '1 Eintrag ist noch nicht an den Server übertragen und fehlt im Export, bis die Verbindung wieder steht.'
            : `${z.ausstehend} Einträge sind noch nicht an den Server übertragen und fehlen im Export, bis die Verbindung wieder steht.`)));
      }
      if (z.test) {
        teile.push(el('div', { class: 'hinweis hinweis-info' }, icon('info'),
          el('p', null, `${z.test === 1 ? '1 Test-Eintrag' : `${z.test} Test-Einträge`} aus dem Demo-Modus ${z.test === 1 ? 'wird' : 'werden'} nicht exportiert.`)));
      }
    } else {
      anzahl.textContent = '';
    }
    if (betriebFehlt) {
      teile.push(el('div', { class: 'hinweis hinweis-info', testid: 'export-hinweis-betrieb' }, icon('info'),
        el('div', null,
          el('p', null, 'Der Name des Betriebs fehlt noch. Er steht zusammen mit der Adresse auf dem PDF-Nachweis.'),
          el('div', { class: 'knopf-zeile' },
            knopf('In den Einstellungen eintragen', { klein: true, onclick: () => app.zeigeTab('einstellungen') })))));
    }
    if (!app.zustand.online) {
      teile.push(el('div', { class: 'hinweis hinweis-warnung' }, icon('offline'),
        el('p', null, 'Keine Verbindung zum Server. Der Export kann erst heruntergeladen werden, wenn die Verbindung wieder steht.')));
    }
    setzeInhalt(hinweise, teile);
  }

  return { zeichne };
}
