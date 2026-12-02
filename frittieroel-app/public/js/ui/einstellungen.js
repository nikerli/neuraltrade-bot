// Tab «Einstellungen».
// Jeder Abschnitt hat seine eigene Speichern-Schaltfläche. Solange ein Abschnitt ungespeicherte
// Eingaben enthält, überschreiben eintreffende Änderungen anderer Handys diese Eingaben nicht.

import { el, feld, knopf, setzeInhalt } from './dom.js';
import { icon } from './icons.js';
import { bestaetige } from './dialog.js';
import { GRENZWERT_MIN, GRENZWERT_MAX, formatWert, aktiveFritteusen } from '../shared/status.js';
import { zuordnungText } from '../messablauf.js';

const MAX_FRITTEUSEN = 20;

const BT_STATUS_TEXT = {
  getrennt: 'Nicht verbunden',
  verbinde: 'Verbinde …',
  verbunden: 'Verbunden',
  neuverbinden: 'Verbindung verloren – verbinde neu …',
};

function abschnitt(titel, ...inhalt) {
  return el('section', { class: 'karte abschnitt' }, el('h3', { class: 'abschnitt-titel' }, titel), inhalt);
}

export function erstelleEinstellungen(app, wurzel) {
  const fehlerText = (e) => e?.message || 'Das hat nicht geklappt.';

  /**
   * Führt eine Speicher-Aktion aus, sperrt die Schaltfläche solange und meldet das Ergebnis.
   * Liefert die Aktion false, hat sie selbst schon gemeldet, was geschehen ist (keine Erfolgsmeldung).
   */
  async function speichere(schalter, aktion, erfolg) {
    schalter.disabled = true;
    try {
      const ergebnis = await aktion();
      if (erfolg && ergebnis !== false) app.toast(erfolg, 'ok');
      return true;
    } catch (e) {
      app.toast(fehlerText(e), 'fehler');
      return false;
    } finally {
      schalter.disabled = false;
    }
  }

  // ------------------------------------------------------------ Grenzwert

  let grenzwertSchmutzig = false;
  const grenzwertEingabe = el('input', {
    type: 'number', inputmode: 'decimal', min: GRENZWERT_MIN, max: GRENZWERT_MAX, step: '0.5', required: true,
    testid: 'grenzwert-input', class: 'eingabe-zahl',
    oninput: () => { grenzwertSchmutzig = true; },
  });
  const grenzwertSpeichern = knopf('Speichern', { art: 'primaer', testid: 'grenzwert-speichern', type: 'submit' });
  const grenzwertForm = el('form', {
    class: 'formular', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const wert = Number(String(grenzwertEingabe.value).replace(',', '.'));
      if (!grenzwertEingabe.value || !Number.isFinite(wert) || wert < GRENZWERT_MIN || wert > GRENZWERT_MAX) {
        app.toast(`Bitte einen Grenzwert zwischen ${GRENZWERT_MIN} und ${GRENZWERT_MAX} % eingeben.`, 'fehler');
        grenzwertEingabe.focus();
        return;
      }
      const ok = await speichere(grenzwertSpeichern,
        () => app.zustand.speichereEinstellungen({ grenzwert: wert }),
        `Grenzwert gespeichert: ${formatWert(wert)} % TPM`);
      if (ok) { grenzwertSchmutzig = false; zeichne(); }
    },
  },
  feld('Grenzwert in % TPM', grenzwertEingabe, {
    daneben: grenzwertSpeichern,
    hilfe: 'Warnung, sobald der TPM-Wert über dem Grenzwert liegt. Standard 24 % (wie die rote Anzeige am testo 270 BT). ' +
      'Gesetzlicher Höchstwert in der Schweiz: 27 % polare Anteile.',
  }));

  // ------------------------------------------------------------ Betrieb

  let betriebSchmutzig = false;
  const betriebName = el('input', { type: 'text', maxlength: 80, autocomplete: 'organization', testid: 'betrieb-name', oninput: () => { betriebSchmutzig = true; } });
  const betriebAdresse = el('textarea', { rows: 2, maxlength: 200, autocomplete: 'street-address', testid: 'betrieb-adresse', oninput: () => { betriebSchmutzig = true; } });
  const betriebSpeichern = knopf('Speichern', { art: 'primaer', type: 'submit', testid: 'betrieb-speichern' });
  const betriebForm = el('form', {
    class: 'formular', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const ok = await speichere(betriebSpeichern,
        () => app.zustand.speichereEinstellungen({ betriebName: betriebName.value.trim(), betriebAdresse: betriebAdresse.value.trim() }),
        'Betrieb gespeichert');
      if (ok) { betriebSchmutzig = false; zeichne(); }
    },
  },
  feld('Name des Betriebs', betriebName),
  feld('Adresse', betriebAdresse, { hilfe: 'Name und Adresse stehen auf dem PDF-Nachweis.' }),
  el('div', { class: 'knopf-zeile knopf-zeile-rechts' }, betriebSpeichern));

  // ------------------------------------------------------------ Fritteusen

  let entwurf = null;            // [{ id?, name }] – aktive Fritteusen in Anzeige-Reihenfolge
  let fritteusenSchmutzig = false;
  let fritteusenGezeichnet = null; // Signatur des zuletzt aus dem Server-Stand gezeichneten Entwurfs
  const fritteusenListe = el('div', { class: 'fritteusen-liste' });
  const inaktivListe = el('div', { class: 'inaktiv-liste' });
  const fritteusenSpeichern = knopf('Speichern', { art: 'primaer', testid: 'fritteusen-speichern', onclick: speichereFritteusen });
  const fritteusenVerwerfen = knopf('Verwerfen', { onclick: () => { fritteusenSchmutzig = false; entwurf = null; zeichne(); } });
  const fritteuseNeu = knopf('Fritteuse hinzufügen', {
    symbol: icon('plus'), testid: 'neue-fritteuse',
    onclick: () => {
      // Erster freier Name «Fritteuse n» (auch inaktive Fritteusen zählen, sie stehen im Export).
      const belegt = new Set([...(app.state.fritteusen || []), ...entwurf].map((f) => String(f.name).trim().toLowerCase()));
      let n = 1;
      while (belegt.has(`fritteuse ${n}`)) n++;
      entwurf.push({ name: `Fritteuse ${n}` });
      fritteusenSchmutzig = true;
      zeichneFritteusen();
      const felder = fritteusenListe.querySelectorAll('input');
      const letztes = felder[felder.length - 1];
      letztes?.focus();
      letztes?.select();
    },
  });

  function verschiebe(index, um) {
    const ziel = index + um;
    if (ziel < 0 || ziel >= entwurf.length) return;
    [entwurf[index], entwurf[ziel]] = [entwurf[ziel], entwurf[index]];
    fritteusenSchmutzig = true;
    zeichneFritteusen();
    fritteusenListe.querySelectorAll('.fritteuse-zeile')[ziel]?.querySelector(um < 0 ? '[data-rolle="hoch"]' : '[data-rolle="runter"]')?.focus();
  }

  function zeichneFritteusen() {
    setzeInhalt(fritteusenListe, entwurf.map((f, i) => {
      const eingabe = el('input', {
        type: 'text', maxlength: 40, required: true, value: f.name, 'aria-label': `Name der Fritteuse ${i + 1}`,
        oninput: (e) => { f.name = e.target.value; fritteusenSchmutzig = true; aktualisiereFritteusenKnoepfe(); },
      });
      return el('div', { class: 'fritteuse-zeile' },
        el('span', { class: 'fritteuse-nr', 'aria-hidden': 'true' }, String(i + 1)),
        eingabe,
        el('div', { class: 'fritteuse-knoepfe' },
          el('button', { type: 'button', class: 'icon-knopf', 'aria-label': `${f.name || 'Fritteuse'} nach oben`, disabled: i === 0, data: { rolle: 'hoch' }, onclick: () => verschiebe(i, -1) }, icon('hoch')),
          el('button', { type: 'button', class: 'icon-knopf', 'aria-label': `${f.name || 'Fritteuse'} nach unten`, disabled: i === entwurf.length - 1, data: { rolle: 'runter' }, onclick: () => verschiebe(i, 1) }, icon('runter')),
          el('button', {
            type: 'button', class: 'icon-knopf icon-knopf-gefahr', 'aria-label': `${f.name || 'Fritteuse'} entfernen`, disabled: entwurf.length <= 1,
            onclick: () => { entwurf.splice(i, 1); fritteusenSchmutzig = true; zeichneFritteusen(); },
          }, icon('papierkorb'))));
    }));

    const imEntwurf = new Set(entwurf.map((f) => f.id).filter(Boolean));
    const inaktive = (app.state.fritteusen || []).filter((f) => f.aktiv === false && !imEntwurf.has(f.id));
    setzeInhalt(inaktivListe, inaktive.length ? [
      el('p', { class: 'feld-hilfe' }, 'Inaktive Fritteusen (ihre Einträge bleiben im Verlauf und im Export):'),
      inaktive.map((f) => el('div', { class: 'inaktiv-zeile' },
        el('span', null, f.name),
        knopf('Wieder aktivieren', {
          klein: true,
          disabled: entwurf.length >= MAX_FRITTEUSEN,
          onclick: () => { entwurf.push({ id: f.id, name: f.name }); fritteusenSchmutzig = true; zeichneFritteusen(); },
        }))),
    ] : []);
    aktualisiereFritteusenKnoepfe();
  }

  function aktualisiereFritteusenKnoepfe() {
    fritteuseNeu.disabled = entwurf.length >= MAX_FRITTEUSEN;
    fritteusenSpeichern.disabled = !fritteusenSchmutzig;
    fritteusenVerwerfen.hidden = !fritteusenSchmutzig;
  }

  async function speichereFritteusen() {
    const namen = entwurf.map((f) => f.name.trim());
    if (namen.some((n) => n.length < 1 || n.length > 40)) {
      app.toast('Jede Fritteuse braucht einen Namen (höchstens 40 Zeichen).', 'fehler');
      return;
    }
    if (new Set(namen.map((n) => n.toLowerCase())).size !== namen.length) {
      app.toast('Zwei Fritteusen haben denselben Namen. Bitte unterschiedlich benennen.', 'fehler');
      return;
    }
    const bleibt = new Set(entwurf.map((f) => f.id).filter(Boolean));
    const entfernt = aktiveFritteusen(app.state).filter((f) => !bleibt.has(f.id));
    if (entfernt.length) {
      const ok = await bestaetige({
        titel: entfernt.length === 1 ? 'Fritteuse entfernen?' : 'Fritteusen entfernen?',
        text: [
          `${entfernt.map((f) => `«${f.name}»`).join(', ')} ${entfernt.length === 1 ? 'wird' : 'werden'} aus der täglichen Kontrolle entfernt.`,
          'Bereits erfasste Messungen und Ölwechsel bleiben im Verlauf und im Export erhalten.',
        ],
        okText: 'Entfernen',
        gefaehrlich: true,
      });
      if (!ok) return;
    }
    const liste = entwurf.map((f, i) => (f.id ? { id: f.id, name: namen[i], aktiv: true } : { name: namen[i], aktiv: true }));
    const ok = await speichere(fritteusenSpeichern, () => app.zustand.speichereFritteusen(liste), 'Fritteusen gespeichert');
    if (ok) { fritteusenSchmutzig = false; entwurf = null; zeichne(); } else aktualisiereFritteusenKnoepfe();
  }

  // ------------------------------------------------------------ Visum

  const visumStatus = el('p', { class: 'feld-hilfe', 'aria-live': 'polite' });
  const visumEingabe = el('input', {
    type: 'text', maxlength: 12, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    class: 'eingabe-kurz', testid: 'visum-input',
    onchange: () => {
      app.visum.schreibe(visumEingabe.value);
      visumEingabe.value = app.visum.lies();
      visumStatus.textContent = visumEingabe.value ? `Gespeichert: «${visumEingabe.value}»` : 'Kein Visum gesetzt.';
    },
  });

  // ------------------------------------------------------------ Bluetooth

  const btStatus = el('p', { class: 'wert-zeile' });
  const btZuordnung = el('p', { class: 'wert-zeile', testid: 'zuordnung-text' });
  const btZuordnungHinweis = el('p', { class: 'feld-hilfe' });
  const btZuruecksetzen = knopf('Zuordnung zurücksetzen', {
    testid: 'zuordnung-zuruecksetzen',
    onclick: async () => {
      const ok = await bestaetige({
        titel: 'Zuordnung zurücksetzen?',
        text: 'Die App erkennt bei der nächsten Messung neu, welcher Wert der TPM-Wert und welcher die Temperatur ist.',
        okText: 'Zurücksetzen',
      });
      if (ok) await speichere(btZuruecksetzen, () => app.zuordnung.setze(null), 'Zuordnung zurückgesetzt');
      zeichne();
    },
  });
  const demoSchalter = el('input', {
    type: 'checkbox', class: 'schalter', testid: 'demo-schalter', role: 'switch',
    onchange: () => app.setzeSimulator(demoSchalter.checked),
  });

  // ------------------------------------------------------------ Daten

  const dateiEingabe = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, testid: 'restore-datei' });
  const wiederherstellen = knopf('Backup wiederherstellen', { symbol: icon('hochladen'), testid: 'restore-knopf', onclick: () => dateiEingabe.click() });
  dateiEingabe.addEventListener('change', async () => {
    const datei = dateiEingabe.files?.[0];
    dateiEingabe.value = '';
    if (!datei) return;
    let text;
    try {
      text = await datei.text();
      const inhalt = JSON.parse(text);
      if (!inhalt || typeof inhalt !== 'object' || Array.isArray(inhalt)) throw new Error('kein Objekt');
    } catch {
      app.toast('Die gewählte Datei ist kein gültiges Backup (JSON).', 'fehler');
      return;
    }
    const ok = await bestaetige({
      titel: 'Backup wiederherstellen?',
      text: [
        `Alle aktuellen Daten werden durch den Inhalt von «${datei.name}» ersetzt – auf allen Handys.`,
        'Der Server legt vorher automatisch eine Sicherungskopie der aktuellen Daten an.',
      ],
      okText: 'Wiederherstellen',
      gefaehrlich: true,
    });
    if (!ok) return;
    await speichere(wiederherstellen, () => app.zustand.stelleWiederHer(text), 'Backup wiederhergestellt');
    grenzwertSchmutzig = false; betriebSchmutzig = false; fritteusenSchmutzig = false; entwurf = null;
    zeichne();
  });

  // ------------------------------------------------------------ Zugang / Hilfe

  const zugang = el('div');
  let zugangGezeichnet = null; // zuletzt gezeichneter Zustand (mit/ohne Zugangscode)
  const version = el('p', { class: 'feld-hilfe', testid: 'app-version' });

  const HILFE_SCHRITTE = [
    'Messgerät einschalten.',
    'Im Tab «Heute» auf «Messgerät verbinden» tippen und den testo 270 BT auswählen.',
    'Fühler ins heisse Öl tauchen (40–200 °C).',
    'Warten, bis am Gerät «Auto-Hold» erscheint.',
    'Der Wert wird automatisch gespeichert und der Fritteuse zugeordnet, die an der Reihe ist.',
    'Vor der nächsten Fritteuse am Gerät kurz [Hold] drücken, falls «Auto-Hold» noch angezeigt wird.',
    'Fühler in die nächste Fritteuse tauchen.',
  ];

  setzeInhalt(wurzel,
    el('h2', { class: 'ansicht-titel' }, 'Einstellungen'),
    abschnitt('Grenzwert', grenzwertForm),
    abschnitt('Betrieb', betriebForm),
    abschnitt('Fritteusen',
      el('p', { class: 'abschnitt-text' }, 'Reihenfolge = Reihenfolge beim Messen. Jede aktive Fritteuse muss einmal pro Tag gemessen werden.'),
      fritteusenListe,
      el('div', { class: 'knopf-zeile' }, fritteuseNeu),
      inaktivListe,
      el('div', { class: 'knopf-zeile knopf-zeile-rechts' }, fritteusenVerwerfen, fritteusenSpeichern)),
    abschnitt('Visum',
      feld('Ihr Kürzel', visumEingabe, {
        hilfe: 'Wird nur auf diesem Gerät gespeichert und bei jeder Messung und jedem Ölwechsel vermerkt, die hier erfasst werden.',
      }),
      visumStatus),
    abschnitt('Bluetooth',
      el('dl', { class: 'paare paare-gestapelt' },
        el('dt', null, 'Verbindung'), el('dd', null, btStatus),
        el('dt', null, 'Kanalzuordnung'), el('dd', null, btZuordnung, btZuordnungHinweis)),
      el('div', { class: 'knopf-zeile' },
        knopf('Kanäle neu zuordnen', { testid: 'kanaele-oeffnen', onclick: () => app.oeffneKanaele() }),
        btZuruecksetzen),
      el('label', { class: 'schalter-zeile' },
        demoSchalter,
        el('span', { class: 'schalter-text' },
          el('strong', null, 'Demo-Modus (Simulator)'),
          el('span', null, 'Zum Ausprobieren und Schulen ohne Messgerät: Die App verbindet sich mit einem simulierten testo 270 BT. ' +
            'Zum Ausprobieren ohne Messgerät. Test-Einträge sind als TEST markiert, zählen nur auf Geräten im Demo-Modus und erscheinen nicht im Export. Sie lassen sich im Verlauf löschen.'))),
      el('div', { class: 'knopf-zeile' },
        knopf('Diagnose', { symbol: icon('info'), testid: 'diagnose-oeffnen', onclick: () => app.oeffneDiagnose() }))),
    abschnitt('Daten',
      el('p', { class: 'abschnitt-text' }, 'Das Backup enthält alle Messungen, Ölwechsel, Fritteusen und Einstellungen als eine Datei.'),
      el('div', { class: 'knopf-zeile' },
        el('a', { class: 'knopf knopf-sekundaer', href: '/api/backup', download: true, testid: 'backup-link' }, icon('download'), el('span', null, 'Backup herunterladen')),
        wiederherstellen,
        dateiEingabe)),
    abschnitt('Zugang', zugang),
    abschnitt('Hilfe',
      el('ol', { class: 'schritte' }, HILFE_SCHRITTE.map((s) => el('li', null, s))),
      el('div', { class: 'hinweis hinweis-info' }, icon('info'),
        el('p', null, 'Die testo Smart App muss auf allen Handys geschlossen sein: Das Messgerät kann immer nur mit einer App gleichzeitig verbunden sein.')),
      version));

  // ------------------------------------------------------------ zeichnen

  function zeichne() {
    const state = app.state;
    const e = state.einstellungen;

    if (!grenzwertSchmutzig && document.activeElement !== grenzwertEingabe) grenzwertEingabe.value = String(e.grenzwert);
    if (!betriebSchmutzig) {
      if (document.activeElement !== betriebName) betriebName.value = e.betriebName ?? '';
      if (document.activeElement !== betriebAdresse) betriebAdresse.value = e.betriebAdresse ?? '';
    }
    if (!fritteusenSchmutzig || !entwurf) {
      const hatFokus = fritteusenListe.contains(document.activeElement);
      if (!hatFokus || !entwurf) {
        const neu = aktiveFritteusen(state).map((f) => ({ id: f.id, name: f.name }));
        // Nur bei einer Änderung neu aufbauen (sonst ginge ein gerade begonnenes Antippen verloren).
        const signatur = JSON.stringify([neu, (state.fritteusen || []).filter((f) => f.aktiv === false).map((f) => [f.id, f.name])]);
        if (!entwurf || signatur !== fritteusenGezeichnet) {
          fritteusenGezeichnet = signatur;
          entwurf = neu;
          zeichneFritteusen();
        }
      }
    }
    if (document.activeElement !== visumEingabe) {
      visumEingabe.value = app.visum.lies();
      visumStatus.textContent = visumEingabe.value ? `Gespeichert: «${visumEingabe.value}»` : 'Kein Visum gesetzt.';
    }

    const bt = app.bt;
    btStatus.textContent = !bt.unterstuetzt
      ? 'Dieser Browser unterstützt kein Bluetooth.'
      : bt.status === 'verbunden' ? `Verbunden: ${bt.geraeteName ?? 'Messgerät'}` : (BT_STATUS_TEXT[bt.status] ?? bt.status);
    const zuordnung = app.zuordnung.aktuelle();
    btZuordnung.textContent = zuordnungText(zuordnung);
    btZuordnungHinweis.textContent = app.simulatorAktiv
      ? 'Demo-Modus: Die Zuordnung des Simulators gilt nur auf diesem Gerät und wird nicht gespeichert.'
      : 'Die Zuordnung gilt für alle Handys.';
    btZuruecksetzen.disabled = !zuordnung;
    demoSchalter.checked = app.simulatorAktiv;

    const mitCode = !!state.server?.zugangscodeAktiv;
    const schwach = !!state.server?.zugangscodeSchwach;
    if (`${mitCode}${schwach}` !== zugangGezeichnet) {
      zugangGezeichnet = `${mitCode}${schwach}`;
      setzeInhalt(zugang, mitCode
      ? [
        schwach && el('div', { class: 'hinweis hinweis-warnung', testid: 'hinweis-code-schwach' }, icon('warnung'),
          el('p', null, 'Der Zugangscode ist leicht zu erraten (kurz oder nur Ziffern). Bitte auf dem Server einen längeren Code setzen: mindestens 10 Zeichen mit Buchstaben und Ziffern.')),
        el('p', { class: 'abschnitt-text' }, 'Die App ist mit einem Zugangscode geschützt. Dieses Gerät bleibt angemeldet, bis Sie sich abmelden.'),
        el('div', { class: 'knopf-zeile' }, knopf('Abmelden', { symbol: icon('abmelden'), testid: 'abmelden', onclick: () => app.abmelden() })),
      ]
      : el('div', { class: 'hinweis hinweis-warnung', testid: 'hinweis-zugangscode' }, icon('warnung'),
        el('p', null, 'Kein Zugangscode gesetzt – jede Person mit dem Link kann Daten sehen und ändern. Auf dem Server die Variable ZUGANGSCODE setzen.')));
    }

    version.textContent = `Frittieröl-Kontrolle${state.server?.version ? ` · Version ${state.server.version}` : ''}`;
  }

  return { zeichne };
}
