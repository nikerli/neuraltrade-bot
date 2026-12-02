// Alle Dialoge der App. Jede Funktion öffnet einen Dialog und kümmert sich um seine Eingaben;
// gespeichert wird über die Funktionen des app-Objekts (app.js).

import { el, feld, knopf } from './dom.js';
import { icon } from './icons.js';
import { oeffneDialog, bestaetige, fehlerZeile } from './dialog.js';
import { aktiveFritteusen, formatWert, TPM_MIN, TPM_MAX, TEMP_MIN, TEMP_MAX } from '../shared/status.js';
import { formatDatum, formatUhrzeit, formatDatumZeit, fuerDatetimeLocal } from '../shared/zeit.js';
import { alarmText, werteText, zeitAusEingabe, pruefeHandwerte } from '../messablauf.js';
import { fritteusenName, quelleText } from './verlauf-logik.js';

const STATUS_KEIN_WERT = 0x0800; // wie in ble/testo-protokoll.js

/** Grosse Anzeige eines Messwerts; umbrochen wird nur zwischen TPM und Temperatur. */
function wertAnzeige(wert) {
  return el('p', { class: 'dialog-wert' },
    el('span', null, `${formatWert(wert.tpm)} % TPM`),
    wert.temp != null && el('span', null, ` · ${formatWert(wert.temp)} °C`));
}

function fritteusenAuswahl(app, vorwahl, attribute = {}) {
  const fritteusen = aktiveFritteusen(app.state);
  const gewaehlt = fritteusen.some((f) => f.id === vorwahl) ? vorwahl : fritteusen[0]?.id;
  return el('select', { ...attribute, value: gewaehlt }, fritteusen.map((f) => el('option', { value: f.id }, f.name)));
}

// ---------------------------------------------------------------- Ölwechsel erfassen

export function dialogOelwechsel(app, fritteuseId) {
  const jetztText = fuerDatetimeLocal(app.jetzt());
  const auswahl = fritteusenAuswahl(app, fritteuseId, { testid: 'ow-fritteuse', required: true });
  const zeit = el('input', { type: 'datetime-local', value: jetztText, max: jetztText, min: '2020-01-01T00:00', required: true, testid: 'ow-zeit' });
  const bemerkung = el('input', { type: 'text', maxlength: 200, testid: 'ow-bemerkung', placeholder: 'z.B. Öl komplett ersetzt' });
  const visum = el('input', { type: 'text', maxlength: 12, value: app.visum.lies(), class: 'eingabe-kurz', autocomplete: 'off', testid: 'ow-visum' });
  const fehler = fehlerZeile();
  const speichern = knopf('Speichern', { art: 'primaer', type: 'submit', testid: 'oelwechsel-speichern' });
  let d;
  const formular = el('form', {
    class: 'formular', novalidate: true, id: 'formular-oelwechsel',
    onsubmit: (e) => {
      e.preventDefault();
      fehler.leere();
      if (!auswahl.value) { fehler.zeige('Bitte eine Fritteuse wählen.'); return; }
      const z = zeitAusEingabe(zeit.value, app.jetzt(), { endeDerMinute: true });
      if (z.fehler) { fehler.zeige(z.fehler); zeit.focus(); return; }
      app.speichereOelwechsel({ fritteuseId: auswahl.value, zeit: z.zeit, bemerkung: bemerkung.value, visum: visum.value });
      d.schliessen('ok');
    },
  },
  feld('Fritteuse', auswahl),
  feld('Datum und Uhrzeit', zeit),
  feld('Bemerkung (freiwillig)', bemerkung),
  feld('Visum', visum),
  fehler.element);
  speichern.setAttribute('form', 'formular-oelwechsel');
  d = oeffneDialog({
    titel: 'Ölwechsel erfassen',
    testid: 'dialog-oelwechsel',
    symbol: icon('tropfen'),
    inhalt: formular,
    fuss: [knopf('Abbrechen', { onclick: () => d.schliessen('abbruch') }), speichern],
  });
  return d;
}

// ---------------------------------------------------------------- Grenzwert-Alarm

export function dialogAlarm(app, fritteuse, messung) {
  let d;
  d = oeffneDialog({
    titel: 'Öl wechseln!',
    testid: 'dialog-alarm',
    klasse: 'dialog-alarm',
    symbol: icon('warnung'),
    inhalt: [
      el('p', { class: 'alarm-text', testid: 'alarm-text' }, alarmText(fritteuse.name, messung)),
      el('p', null, 'Die Warnung bleibt bei dieser Fritteuse sichtbar, bis ein Ölwechsel erfasst ist.'),
    ],
    fuss: [
      knopf('Später', { testid: 'alarm-spaeter', onclick: () => d.schliessen('spaeter') }),
      knopf('Ölwechsel jetzt erfassen', {
        art: 'gefahr', symbol: icon('tropfen'), testid: 'alarm-oelwechsel',
        onclick: () => { d.schliessen('oelwechsel'); app.oeffneOelwechsel(fritteuse.id); },
      }),
    ],
  });
  return d;
}

// ---------------------------------------------------------------- Messwert zuordnen

/**
 * Ein Messwert ist angekommen, aber keine Fritteuse ist offen oder gewählt.
 * @returns {Promise<string|null>} id der gewählten Fritteuse oder null (verwerfen)
 */
export async function dialogZuordnen(app, wert) {
  let d;
  const fritteusen = aktiveFritteusen(app.state);
  d = oeffneDialog({
    titel: 'Messwert zuordnen',
    testid: 'dialog-zuordnen',
    schliessbar: false,
    inhalt: [
      wertAnzeige(wert),
      el('p', null, `Gemessen um ${formatUhrzeit(wert.zeit, app.zeitzone())}. Alle Fritteusen sind heute bereits gemessen. Zu welcher Fritteuse gehört dieser Wert?`),
      el('div', { class: 'auswahl-liste' }, fritteusen.map((f) => el('button', {
        type: 'button', class: 'auswahl-knopf', testid: `zuordnen-${f.id}`, onclick: () => d.schliessen(`f:${f.id}`),
      }, el('strong', null, f.name), el('span', null, 'als weitere Messung speichern')))),
    ],
    fuss: [knopf('Verwerfen', { art: 'leise', testid: 'messwert-verwerfen', onclick: () => d.schliessen('verwerfen') })],
  });
  const ergebnis = await d.geschlossen;
  return ergebnis.startsWith('f:') ? ergebnis.slice(2) : null;
}

// ---------------------------------------------------------------- Unvollständige Messung

/**
 * Die Werte sind abgerissen, ohne dass ein Endwert erkennbar war.
 * @returns {{ergebnis: Promise<string>, schliessen: () => void}}
 *   ergebnis: 'f:<id>' (für diese Fritteuse speichern) | 'verwerfen' | 'ueberholt'
 *   schliessen(): Die Frage hat sich erledigt (die Messung läuft weiter) -> Ergebnis 'ueberholt'
 */
export function dialogAbbruch(app, wert) {
  let d;
  const auswahl = fritteusenAuswahl(app, app.aktuelleFritteuseId(), { testid: 'abbruch-fritteuse' });
  const speichern = knopf('', { art: 'primaer', testid: 'abbruch-speichern', onclick: () => d.schliessen(`f:${auswahl.value}`) });
  const beschrifte = () => {
    speichern.lastElementChild.textContent = `Speichern für ${fritteusenName(app.state, auswahl.value)}`;
    speichern.disabled = !auswahl.value;
  };
  auswahl.addEventListener('change', beschrifte);
  beschrifte();
  d = oeffneDialog({
    titel: 'Unvollständige Messung',
    testid: 'dialog-abbruch',
    schliessbar: false,
    symbol: icon('warnung'),
    inhalt: [
      el('p', null, 'Die Messung wurde nicht abgeschlossen. Letzter Wert:'),
      wertAnzeige(wert),
      el('p', null, 'Trotzdem speichern?'),
      feld('Fritteuse', auswahl),
    ],
    fuss: [knopf('Verwerfen', { testid: 'abbruch-verwerfen', onclick: () => d.schliessen('verwerfen') }), speichern],
  });
  return {
    ergebnis: d.geschlossen.then((e) => (e.startsWith('f:') || e === 'ueberholt' ? e : 'verwerfen')),
    schliessen: () => d.schliessen('ueberholt'),
  };
}

// ---------------------------------------------------------------- Messwert von Hand erfassen

export function dialogHanderfassung(app) {
  const jetztText = fuerDatetimeLocal(app.jetzt());
  const auswahl = fritteusenAuswahl(app, app.aktuelleFritteuseId(), { testid: 'hand-fritteuse', required: true });
  const tpm = el('input', { type: 'number', inputmode: 'decimal', min: TPM_MIN, max: TPM_MAX, step: '0.1', required: true, class: 'eingabe-zahl', testid: 'hand-tpm' });
  const temp = el('input', { type: 'number', inputmode: 'decimal', min: TEMP_MIN, max: TEMP_MAX, step: '0.1', class: 'eingabe-zahl', testid: 'hand-temp' });
  const zeit = el('input', { type: 'datetime-local', value: jetztText, max: jetztText, min: '2020-01-01T00:00', required: true, testid: 'hand-zeit' });
  const fehler = fehlerZeile();
  const speichern = knopf('Speichern', { art: 'primaer', type: 'submit', testid: 'hand-speichern' });
  let d;
  const formular = el('form', {
    class: 'formular', novalidate: true, id: 'formular-hand',
    onsubmit: (e) => {
      e.preventDefault();
      fehler.leere();
      if (!auswahl.value) { fehler.zeige('Bitte eine Fritteuse wählen.'); return; }
      const werte = pruefeHandwerte(tpm.value, temp.value);
      if (werte.fehler) { fehler.zeige(werte.fehler); (tpm.value === '' || !tpm.checkValidity() ? tpm : temp).focus(); return; }
      const z = zeitAusEingabe(zeit.value, app.jetzt());
      if (z.fehler) { fehler.zeige(z.fehler); zeit.focus(); return; }
      d.schliessen('ok');
      app.speichereMessung(auswahl.value, { tpm: werte.tpm, temp: werte.temp, zeit: z.zeit }, 'manuell');
    },
  },
  el('p', { class: 'abschnitt-text' }, 'Für den Fall, dass die Bluetooth-Verbindung nicht klappt: Werte vom Display des Messgeräts ablesen.'),
  feld('Fritteuse', auswahl),
  el('div', { class: 'feld-reihe' },
    feld('TPM-Wert in %', tpm),
    feld('Temperatur in °C (freiwillig)', temp)),
  feld('Datum und Uhrzeit', zeit),
  fehler.element);
  speichern.setAttribute('form', 'formular-hand');
  d = oeffneDialog({
    titel: 'Messwert von Hand erfassen',
    testid: 'dialog-hand',
    symbol: icon('stift'),
    inhalt: formular,
    fuss: [knopf('Abbrechen', { onclick: () => d.schliessen('abbruch') }), speichern],
  });
  tpm.focus();
  return d;
}

// ---------------------------------------------------------------- Kanäle zuordnen

function kanalName(w) {
  return w.id != null ? `${w.name} · Kanal ${w.id}` : w.name;
}

function kanalWert(w) {
  if (w.status === STATUS_KEIN_WERT) return 'kein Wert';
  return Number.isFinite(w.wert) ? String(+Number(w.wert).toFixed(2)) : '–';
}

export function dialogKanaele(app) {
  const aktuell = app.zuordnung.aktuelle();
  let tpm = aktuell?.tpm ?? null;
  let temp = aktuell?.temp ?? null;
  const zeilen = new Map(); // schluessel -> { wert, alter, radioTpm, radioTemp }
  const liste = el('div', { class: 'kanal-liste' });
  const leer = el('p', { class: 'leer-text' }, 'Noch keine Werte empfangen. Messgerät verbinden und den Fühler ins heisse Öl halten.');
  const fehler = fehlerZeile();
  let d;
  const speichern = knopf('Zuordnung speichern', {
    art: 'primaer', testid: 'kanaele-speichern',
    onclick: async () => {
      fehler.leere();
      speichern.disabled = true;
      try {
        const gespeichert = await app.zuordnung.setze({ tpm, temp, bestaetigt: true });
        d.schliessen('ok');
        if (gespeichert) app.toast('Kanalzuordnung gespeichert', 'ok');
      } catch (e) {
        fehler.zeige(e?.message || 'Die Zuordnung konnte nicht gespeichert werden.');
      } finally {
        pruefe();
      }
    },
  });

  function pruefe() {
    speichern.disabled = !(tpm && temp && tpm !== temp);
    for (const [schluessel, z] of zeilen) {
      z.radioTpm.checked = tpm === schluessel;
      z.radioTemp.checked = temp === schluessel;
    }
  }

  function aktualisiere() {
    const werte = app.geraet.letzteWerte();
    leer.hidden = werte.length > 0;
    const jetzt = Date.now();
    for (const w of werte) {
      let z = zeilen.get(w.schluessel);
      if (!z) {
        const wert = el('span', { class: 'kanal-wert' });
        const alter = el('span', { class: 'kanal-alter' });
        const radioTpm = el('input', { type: 'radio', name: 'kanal-tpm', value: w.schluessel, onchange: () => { tpm = w.schluessel; if (temp === tpm) temp = null; pruefe(); } });
        const radioTemp = el('input', { type: 'radio', name: 'kanal-temp', value: w.schluessel, onchange: () => { temp = w.schluessel; if (tpm === temp) tpm = null; pruefe(); } });
        z = { wert, alter, radioTpm, radioTemp };
        zeilen.set(w.schluessel, z);
        liste.append(el('div', { class: 'kanal-zeile', data: { schluessel: w.schluessel } },
          el('div', { class: 'kanal-kopf' }, el('span', { class: 'kanal-name' }, kanalName(w)), wert, alter),
          el('div', { class: 'kanal-wahl' },
            el('label', { class: 'wahl' }, radioTpm, el('span', null, 'TPM')),
            el('label', { class: 'wahl' }, radioTemp, el('span', null, 'Temperatur')))));
        pruefe();
      }
      z.wert.textContent = kanalWert(w);
      const sek = Math.round((jetzt - w.t) / 1000);
      z.alter.textContent = sek >= 5 ? `vor ${sek} s` : '';
    }
  }

  d = oeffneDialog({
    titel: 'Kanäle zuordnen',
    testid: 'dialog-kanaele',
    inhalt: [
      el('p', null, 'Das Messgerät sendet mehrere Werte. Vergleichen Sie mit der Anzeige am Gerät: Welche Zeile zeigt den TPM-Wert (%), welche die Temperatur (°C)?'),
      app.simulatorAktiv && el('p', { class: 'feld-hilfe' }, 'Demo-Modus: Die Zuordnung gilt nur für den Simulator auf diesem Gerät.'),
      leer,
      liste,
      fehler.element,
    ],
    fuss: [knopf('Abbrechen', { onclick: () => d.schliessen('abbruch') }), speichern],
  });
  aktualisiere();
  pruefe();
  const takt = setInterval(aktualisiere, 1000);
  d.geschlossen.then(() => clearInterval(takt));
  return d;
}

// ---------------------------------------------------------------- Diagnose

function protokollZeile(eintrag) {
  const z = eintrag.zeit instanceof Date ? eintrag.zeit : new Date(eintrag.zeit);
  const zwei = (n) => String(n).padStart(2, '0');
  const uhr = `${zwei(z.getHours())}:${zwei(z.getMinutes())}:${zwei(z.getSeconds())}.${String(z.getMilliseconds()).padStart(3, '0')}`;
  return `${uhr} [${eintrag.art}] ${eintrag.text}`;
}

async function kopiereText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* unten weiter */ }
  try {
    const feldEl = el('textarea', { class: 'unsichtbar', readonly: true });
    feldEl.value = text;
    (document.querySelector('dialog[open]') || document.body).append(feldEl);
    feldEl.select();
    const ok = document.execCommand('copy');
    feldEl.remove();
    return ok;
  } catch {
    return false;
  }
}

function ladeTextHerunter(text, dateiname) {
  const adresse = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = el('a', { href: adresse, download: dateiname, hidden: true });
  (document.querySelector('dialog[open]') || document.body).append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 10000);
}

export function dialogDiagnose(app) {
  const MAX_ZEILEN = 600;
  const protokoll = app.geraet.protokoll;
  const log = el('div', { class: 'diagnose-log', testid: 'diagnose-log', tabindex: 0, role: 'log', 'aria-label': 'Bluetooth-Protokoll' });
  const meldung = el('p', { class: 'feld-hilfe', 'aria-live': 'polite' });
  const leerText = 'Noch keine Einträge. Das Protokoll füllt sich, sobald das Messgerät verbunden wird.';

  function fuegeAn(eintrag) {
    if (log.dataset.leer) { log.textContent = ''; delete log.dataset.leer; }
    const untenAngeheftet = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(el('div', { class: `log-zeile log-${eintrag.art}` }, protokollZeile(eintrag)));
    while (log.childElementCount > MAX_ZEILEN) log.firstElementChild.remove();
    if (untenAngeheftet) log.scrollTop = log.scrollHeight;
  }

  function zeichneAlles() {
    log.textContent = '';
    const eintraege = protokoll.eintraege.slice(-MAX_ZEILEN);
    if (!eintraege.length) {
      log.dataset.leer = '1';
      log.textContent = leerText;
      return;
    }
    for (const e of eintraege) log.append(el('div', { class: `log-zeile log-${e.art}` }, protokollZeile(e)));
    log.scrollTop = log.scrollHeight;
  }

  const beiEintrag = (e) => fuegeAn(e.detail);
  const beiGeleert = () => zeichneAlles();
  protokoll.addEventListener('eintrag', beiEintrag);
  protokoll.addEventListener('geleert', beiGeleert);

  const alle = el('input', {
    type: 'checkbox', testid: 'diagnose-alle-geraete',
    onchange: () => app.alleGeraete.schreibe(alle.checked),
  });
  alle.checked = app.alleGeraete.lies();

  const gatt = knopf('GATT-Übersicht erstellen', {
    testid: 'diagnose-gatt',
    onclick: async () => {
      gatt.disabled = true;
      meldung.textContent = 'GATT-Übersicht wird erstellt …';
      try {
        await app.geraet.gattUebersicht();
        meldung.textContent = 'GATT-Übersicht wurde ins Protokoll geschrieben.';
      } catch (e) {
        meldung.textContent = e?.message || 'Die GATT-Übersicht konnte nicht erstellt werden.';
      } finally {
        gatt.disabled = false;
      }
    },
  });
  const teilen = knopf('Protokoll teilen', {
    symbol: icon('teilen'), testid: 'diagnose-teilen',
    onclick: async () => {
      const text = protokoll.alsText();
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: 'Frittieröl-Kontrolle – Bluetooth-Diagnose', text });
          return;
        } catch (e) {
          if (e?.name === 'AbortError') return; // Benutzer hat das Teilen abgebrochen
        }
      }
      ladeTextHerunter(text, `frittieroel-diagnose-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`);
      meldung.textContent = 'Protokoll als Textdatei heruntergeladen.';
    },
  });
  const kopieren = knopf('Kopieren', {
    symbol: icon('kopieren'), testid: 'diagnose-kopieren',
    onclick: async () => {
      meldung.textContent = (await kopiereText(protokoll.alsText()))
        ? 'Protokoll in die Zwischenablage kopiert.'
        : 'Kopieren ist in diesem Browser nicht möglich – bitte «Protokoll teilen» verwenden.';
    },
  });
  const leeren = knopf('Leeren', {
    art: 'leise', symbol: icon('papierkorb'), testid: 'diagnose-leeren',
    onclick: () => {
      protokoll.leeren();
      zeichneAlles();
      meldung.textContent = 'Protokoll geleert.';
    },
  });

  const d = oeffneDialog({
    titel: 'Diagnose',
    testid: 'dialog-diagnose',
    klasse: 'dialog-breit',
    inhalt: [
      el('p', { class: 'abschnitt-text' },
        'Das Protokoll zeigt alles, was zwischen App und Messgerät gesendet wird. Wenn die Messwerte nicht ankommen: Messgerät verbinden, eine Messung machen, dann «Protokoll teilen».'),
      log,
      meldung,
      el('div', { class: 'knopf-zeile' }, gatt, teilen, kopieren, leeren),
      el('label', { class: 'wahl wahl-zeile' }, alle,
        el('span', null, 'Alle Bluetooth-Geräte anzeigen (falls der testo 270 BT in der Geräteauswahl fehlt; gilt für das nächste Verbinden)')),
    ],
    fuss: [knopf('Schliessen', { art: 'primaer', onclick: () => d.schliessen('ok') })],
  });
  zeichneAlles();
  d.geschlossen.then(() => {
    protokoll.removeEventListener('eintrag', beiEintrag);
    protokoll.removeEventListener('geleert', beiGeleert);
  });
  return d;
}

// ---------------------------------------------------------------- Anmelden

/** @returns {Promise<void>} erfüllt, sobald die Anmeldung geklappt hat */
export async function dialogAnmelden(app) {
  const code = el('input', { type: 'password', autocomplete: 'current-password', required: true, testid: 'login-code', enterkeyhint: 'go' });
  const fehler = fehlerZeile();
  const anmelden = knopf('Anmelden', { art: 'primaer', type: 'submit', testid: 'login-senden', form: 'formular-login' });
  let d;
  const formular = el('form', {
    class: 'formular', novalidate: true, id: 'formular-login',
    onsubmit: async (e) => {
      e.preventDefault();
      fehler.leere();
      if (!code.value) { fehler.zeige('Bitte den Zugangscode eingeben.'); code.focus(); return; }
      anmelden.disabled = true;
      try {
        await app.api.anmelden(code.value);
        d.schliessen('ok');
      } catch (err) {
        fehler.zeige(err?.status === 401 ? 'Der Zugangscode ist falsch.' : (err?.message || 'Die Anmeldung hat nicht geklappt.'));
        code.select();
      } finally {
        anmelden.disabled = false;
      }
    },
  },
  el('p', null, 'Diese App ist geschützt. Bitte den Zugangscode des Betriebs eingeben.'),
  feld('Zugangscode', code),
  fehler.element);
  d = oeffneDialog({
    titel: 'Anmelden',
    testid: 'dialog-anmelden',
    schliessbar: false,
    inhalt: formular,
    fuss: [anmelden],
  });
  code.focus();
  await d.geschlossen;
}

// ---------------------------------------------------------------- Eintrag im Verlauf

export function dialogEintrag(app, art, id) {
  const state = app.state;
  const zone = app.zeitzone();
  const istMessung = art === 'messung';
  const satz = (istMessung ? state.messungen : state.oelwechsel).find((x) => x.id === id);
  if (!satz) { app.toast('Dieser Eintrag ist nicht mehr vorhanden.', 'warnung'); return null; }
  const ausstehend = satz._ausstehend === true;
  const paar = (name, wert) => (wert == null || wert === '' ? [] : [el('dt', null, name), el('dd', null, wert)]);
  const fehler = fehlerZeile();
  let d;

  const paare = el('dl', { class: 'paare' },
    paar('Datum', formatDatum(satz.zeit, zone)),
    paar('Uhrzeit', formatUhrzeit(satz.zeit, zone)),
    paar('Fritteuse', fritteusenName(state, satz.fritteuseId)),
    istMessung ? [
      paar('TPM-Wert', `${formatWert(satz.tpm)} %`),
      paar('Temperatur', satz.temp == null ? 'nicht erfasst' : `${formatWert(satz.temp)} °C`),
      paar('Grenzwert', `${formatWert(satz.grenzwert)} %`),
      paar('Grenzwert überschritten', satz.ueberschritten
        ? el('span', { class: 'text-rot' }, icon('warnung'), 'Ja')
        : 'Nein'),
      paar('Erfassung', quelleText(satz.quelle)),
      paar('Messgerät', satz.geraet),
    ] : [
      paar('Eintrag', 'Ölwechsel'),
      paar('Bemerkung', satz.bemerkung),
    ],
    paar('Visum', satz.visum),
    paar('Erfasst am', satz.erstelltAm ? formatDatumZeit(satz.erstelltAm, zone) : null),
    paar('Geändert am', satz.geaendertAm ? formatDatumZeit(satz.geaendertAm, zone) : null));

  const inhalt = [paare];
  if (ausstehend) {
    inhalt.push(el('div', { class: 'hinweis hinweis-warnung' }, icon('uhr'),
      el('p', null, 'Dieser Eintrag ist noch nicht an den Server übertragen. Ändern und Löschen sind möglich, sobald die Verbindung wieder steht.')));
  }

  if (istMessung && !ausstehend) {
    const auswahl = fritteusenAuswahl(app, satz.fritteuseId, { testid: 'detail-fritteuse' });
    // Gehört die Messung zu einer inzwischen inaktiven Fritteuse, steht diese zusätzlich zur Wahl.
    if (!aktiveFritteusen(state).some((f) => f.id === satz.fritteuseId)) {
      auswahl.prepend(el('option', { value: satz.fritteuseId }, fritteusenName(state, satz.fritteuseId)));
      auswahl.value = satz.fritteuseId;
    }
    const aendern = knopf('Ändern', {
      testid: 'detail-aendern', disabled: true,
      onclick: async () => {
        fehler.leere();
        aendern.disabled = true;
        try {
          await app.zustand.aendereMessung(satz.id, auswahl.value);
          d.schliessen('ok');
          app.toast(`Messung verschoben zu ${fritteusenName(app.state, auswahl.value)}`, 'ok');
        } catch (e) {
          fehler.zeige(e?.message || 'Die Änderung hat nicht geklappt.');
          aendern.disabled = auswahl.value === satz.fritteuseId;
        }
      },
    });
    auswahl.addEventListener('change', () => { aendern.disabled = auswahl.value === satz.fritteuseId; });
    inhalt.push(feld('Fritteuse ändern', auswahl, { daneben: aendern, hilfe: 'Falls der Wert der falschen Fritteuse zugeordnet wurde.' }));
  }
  inhalt.push(fehler.element);

  const loeschen = knopf('Löschen', {
    art: 'gefahr-leise', symbol: icon('papierkorb'), testid: 'detail-loeschen', disabled: ausstehend,
    onclick: async () => {
      const ok = await bestaetige({
        titel: istMessung ? 'Messung löschen?' : 'Ölwechsel löschen?',
        text: istMessung
          ? `${fritteusenName(state, satz.fritteuseId)}, ${formatDatumZeit(satz.zeit, zone)}: ${werteText(satz.tpm, satz.temp)}. Die Messung erscheint danach weder im Verlauf noch im Export.`
          : `${fritteusenName(state, satz.fritteuseId)}, ${formatDatumZeit(satz.zeit, zone)}. Der Ölwechsel erscheint danach weder im Verlauf noch im Export.`,
        okText: 'Löschen',
        gefaehrlich: true,
      });
      if (!ok) return;
      fehler.leere();
      loeschen.disabled = true;
      try {
        if (istMessung) await app.zustand.loescheMessung(satz.id);
        else await app.zustand.loescheOelwechsel(satz.id);
        d.schliessen('ok');
        app.toast(istMessung ? 'Messung gelöscht' : 'Ölwechsel gelöscht', 'ok');
      } catch (e) {
        fehler.zeige(e?.message || 'Das Löschen hat nicht geklappt.');
        loeschen.disabled = false;
      }
    },
  });

  d = oeffneDialog({
    titel: istMessung ? 'Messung' : 'Ölwechsel',
    testid: 'dialog-eintrag',
    symbol: istMessung ? null : icon('tropfen'),
    inhalt,
    fuss: [loeschen, knopf('Schliessen', { art: 'primaer', testid: 'detail-schliessen', onclick: () => d.schliessen('ok') })],
  });
  return d;
}
