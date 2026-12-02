// Startbildschirm «Heute»: Bluetooth-Leiste, Fortschritt und eine Karte pro Fritteuse.

import { el, knopf, setzeInhalt } from './dom.js';
import { icon, spinner } from './icons.js';
import { formatWert } from '../shared/status.js';
import { formatDatum, formatUhrzeit, formatDatumZeit, tagKeyAnzeige } from '../shared/zeit.js';
import { fortschritt, warnungText, werteText } from '../messablauf.js';

const TEXT_KEIN_BLUETOOTH = 'Dieser Browser unterstützt kein Bluetooth. Android/PC: Chrome oder Edge verwenden. ' +
  'iPhone/iPad: die kostenlose App «Bluefy – Web BLE Browser» installieren und diese Adresse dort öffnen. ' +
  'Alles andere (Verlauf, Ölwechsel, Export) funktioniert auch hier.';

export function erstelleHeute(app, wurzel) {
  const btLeiste = el('section', { class: 'bt-leiste', 'aria-label': 'Messgerät' });
  const pruefBanner = el('div', { class: 'banner-halter' });
  const fortschrittEl = el('div', { class: 'fortschritt-halter' });
  const karten = el('div', { class: 'karten' });
  setzeInhalt(wurzel, btLeiste, pruefBanner, fortschrittEl, karten);

  let liveZahlen = null; // Elemente der Live-Anzeige in der aktiven Karte bzw. der Bluetooth-Leiste

  // ------------------------------------------------------------ Bluetooth-Leiste

  function zeichneBt(aktivId) {
    const bt = app.bt;
    const teile = [];
    const demo = app.simulatorAktiv ? el('span', { class: 'marke marke-test' }, 'Demo-Modus') : null;

    let trennen = null; // «Trennen» bzw. «Abbrechen» steht unten rechts neben der Handerfassung
    if (!bt.unterstuetzt) {
      teile.push(
        el('div', { class: 'bt-zeile' },
          el('span', { class: 'bt-symbol bt-aus' }, icon('bluetooth')),
          el('p', { class: 'bt-status', testid: 'bt-status' }, 'Bluetooth nicht verfügbar')),
        el('div', { class: 'hinweis hinweis-info' }, icon('info'), el('p', null, TEXT_KEIN_BLUETOOTH)));
    } else if (bt.status === 'verbunden') {
      teile.push(
        el('div', { class: 'bt-zeile' },
          el('span', { class: 'bt-symbol bt-an' }, icon('bluetooth')),
          el('div', { class: 'bt-text' },
            el('p', { class: 'bt-status', testid: 'bt-status' }, `Verbunden: ${bt.geraeteName ?? 'Messgerät'}`),
            demo,
            !bt.antwortFehlt && !bt.kanaeleUnklar &&
              el('p', { class: 'bt-neben' }, 'Fühler ins heisse Öl tauchen – der Wert wird automatisch gespeichert.'))));
      trennen = 'Trennen';
    } else if (bt.status === 'verbinde' || bt.status === 'neuverbinden') {
      const text = bt.status === 'verbinde' ? 'Verbinde …' : 'Verbindung verloren – verbinde neu …';
      teile.push(
        el('div', { class: 'bt-zeile' },
          el('span', { class: 'bt-symbol bt-wartet' }, spinner()),
          el('div', { class: 'bt-text' },
            el('p', { class: 'bt-status', testid: 'bt-status' }, text),
            demo,
            bt.status === 'neuverbinden' && el('p', { class: 'bt-neben' }, 'Messgerät eingeschaltet und in der Nähe lassen.'))));
      trennen = bt.status === 'verbinde' ? 'Abbrechen' : 'Trennen';
    } else {
      teile.push(
        el('div', { class: 'bt-zeile' },
          el('span', { class: 'bt-symbol bt-aus' }, icon('bluetooth')),
          el('div', { class: 'bt-text' },
            el('p', { class: 'bt-status', testid: 'bt-status' }, 'Messgerät nicht verbunden'),
            demo)),
        knopf('Messgerät verbinden', {
          art: 'primaer', breit: true, class: 'knopf-gross', symbol: icon('bluetooth'), testid: 'verbinden',
          onclick: () => app.verbinden(),
        }));
    }

    if (bt.fehler && bt.status === 'getrennt') {
      teile.push(el('div', { class: 'hinweis hinweis-fehler', role: 'alert' }, icon('warnung'), el('p', null, bt.fehler)));
    }
    if (bt.antwortFehlt && bt.status === 'verbunden') {
      teile.push(el('div', { class: 'hinweis hinweis-warnung' }, icon('warnung'),
        el('div', null,
          el('p', null, el('strong', null, 'Das Messgerät antwortet nicht. '),
            'Bitte prüfen: Ist die testo Smart App auf allen Handys geschlossen? Gerät aus- und wieder einschalten, dann erneut verbinden.'),
          el('div', { class: 'knopf-zeile' },
            knopf('Erneut verbinden', { klein: true, onclick: () => app.verbinden() }),
            knopf('Diagnose', { klein: true, art: 'leise', onclick: () => app.oeffneDiagnose() })))));
    }
    if (bt.kanaeleUnklar && bt.status === 'verbunden') {
      teile.push(el('div', { class: 'hinweis hinweis-warnung' }, icon('warnung'),
        el('div', null,
          el('p', null, 'Die Werte des Messgeräts konnten nicht eindeutig zugeordnet werden.'),
          el('div', { class: 'knopf-zeile' },
            knopf('Kanäle zuordnen', { klein: true, onclick: () => app.oeffneKanaele() })))));
    }

    // Live-Werte hier nur, wenn keine Fritteuse an der Reihe ist (sonst stehen sie in der Karte).
    if (bt.live && aktivId == null) {
      const zahlen = el('span', { class: 'live-zahlen' });
      liveZahlen = zahlen;
      teile.push(el('div', { class: 'live live-leiste' }, el('span', { class: 'live-titel' }, 'Messung läuft …'), zahlen));
    }

    teile.push(el('div', { class: 'bt-fuss' },
      el('button', { type: 'button', class: 'text-link', testid: 'handerfassung', onclick: () => app.oeffneHanderfassung() },
        'Messwert von Hand erfassen'),
      trennen && el('button', { type: 'button', class: 'text-link text-link-leise', testid: 'trennen', onclick: () => app.trennen() },
        trennen)));
    setzeInhalt(btLeiste, teile);
  }

  // ------------------------------------------------------------ Banner «Erste Messung prüfen»

  function zeichnePruefung() {
    const p = app.pruefung;
    if (!p) { setzeInhalt(pruefBanner); return; }
    setzeInhalt(pruefBanner,
      el('div', { class: 'hinweis hinweis-frage', testid: 'banner-pruefen', role: 'group', 'aria-label': 'Erste Messung prüfen' },
        icon('info'),
        el('div', null,
          el('p', null, el('strong', null, 'Bitte einmal prüfen: '),
            `Zeigt das Messgerät dieselben Werte (${formatWert(p.tpm)} % / ${formatWert(p.temp)} °C)?`),
          el('div', { class: 'knopf-zeile' },
            knopf('Ja, stimmt', { art: 'primaer', klein: true, testid: 'pruefen-ja', onclick: () => app.pruefungAntwort(true) }),
            knopf('Nein', { klein: true, testid: 'pruefen-nein', onclick: () => app.pruefungAntwort(false) })))));
  }

  // ------------------------------------------------------------ Fortschritt

  function zeichneFortschritt(statusListe) {
    if (!app.zustand.geladen) {
      setzeInhalt(fortschrittEl, el('p', { class: 'fortschritt', testid: 'fortschritt' }, 'Daten werden geladen …'));
      return;
    }
    const f = fortschritt(statusListe);
    const balken = el('div', { class: 'fortschritt-balken', 'aria-hidden': 'true' },
      statusListe.map((s) => el('span', { class: s.erledigt ? 'voll' : '' })));
    // Auf dem Handy liegen offene Fritteusen oft unterhalb des sichtbaren Bereichs: beim Namen nennen.
    const offene = statusListe.filter((s) => !s.erledigt).map((s) => s.fritteuse.name);
    const uhrFalsch = Math.abs(app.api.uhrVersatzMs ?? 0) > 120000;
    const start = app.state.server?.startHinweis;
    setzeInhalt(fortschrittEl,
      start && el('div', { class: 'hinweis hinweis-warnung', testid: 'hinweis-start' }, icon('warnung'),
        el('p', null, start.art === 'aus-backup'
          ? `Die Datendatei auf dem Server war beschädigt. Geladen wurde die Sicherung vom ${tagKeyAnzeige(start.backupTag)} – spätere Einträge fehlen. Bitte die letzten Messungen prüfen.`
          : 'Die Datendatei auf dem Server war beschädigt und es gab keine Sicherung: Die App ist leer gestartet. Unter Einstellungen → Daten lässt sich ein Backup wiederherstellen.')),
      uhrFalsch && el('div', { class: 'hinweis hinweis-warnung', testid: 'hinweis-uhr' }, icon('uhr'),
        el('p', null, 'Die Uhr dieses Geräts geht falsch. Bitte «Datum und Uhrzeit automatisch» einschalten – sonst stimmen die Zeiten der Einträge nicht.')),
      el('p', { class: `fortschritt${f.alle ? ' fortschritt-fertig' : ''}`, testid: 'fortschritt', data: { erledigt: f.erledigt, gesamt: f.gesamt } },
        f.alle && icon('haken'), el('span', null, f.text)),
      balken,
      !f.alle && offene.length > 0 && el('p', { class: 'fortschritt-offen', testid: 'fortschritt-offen' }, `Offen: ${offene.join(', ')}`));
  }

  // ------------------------------------------------------------ Karten

  function marken(messung) {
    return [
      messung.quelle === 'simulator' && el('span', { class: 'marke marke-test' }, 'TEST'),
      messung._ausstehend && el('span', { class: 'marke marke-wartet' }, icon('uhr'), 'wird gesendet'),
    ];
  }

  function baueKarte(s, istAktiv) {
    const f = s.fritteuse;
    const zone = app.zeitzone();
    const bt = app.bt;
    const karte = el('article', {
      class: 'karte fritteuse',
      testid: `fritteuse-${f.id}`,
      data: { status: s.erledigt ? 'erledigt' : 'offen', aktiv: String(istAktiv), warnung: String(!!s.warnung) },
    });

    if (istAktiv) {
      const zusatz = !bt.unterstuetzt ? '' : bt.status === 'verbunden' ? ' – Messgerät eintauchen' : ' – Messgerät verbinden';
      karte.append(el('p', { class: 'karte-reihe' }, icon('weiter'), `An der Reihe${zusatz}`));
    }

    const chip = s.erledigt
      ? el('span', { class: 'chip chip-erledigt' }, icon('haken'), `Erledigt ${formatUhrzeit(s.heute.zeit, zone)}`)
      : el('span', { class: 'chip chip-offen' }, 'Offen');
    karte.append(el('h3', { class: 'karte-titel' }, el('button', {
      type: 'button', class: 'karte-kopf', 'aria-pressed': String(istAktiv),
      title: istAktiv ? null : 'Diese Fritteuse als nächste messen',
      onclick: () => app.waehleFritteuse(f.id),
    }, el('span', { class: 'karte-name' }, f.name), chip)));

    if (istAktiv && bt.live) {
      const zahlen = el('span', { class: 'live-zahlen' });
      liveZahlen = zahlen;
      karte.append(el('div', { class: 'live' }, el('span', { class: 'live-titel' }, 'Messung läuft …'), zahlen));
    }

    if (s.heute) {
      const m = s.heute;
      karte.append(
        el('div', { class: 'werte' },
          el('p', { class: `wert${m.ueberschritten ? ' wert-rot' : ''}`, testid: 'wert-tpm' },
            el('span', { class: 'wert-zahl' }, formatWert(m.tpm)), ' ', el('span', { class: 'wert-einheit' }, '% TPM')),
          el('p', { class: 'wert', testid: 'wert-temp' },
            m.temp == null
              ? el('span', { class: 'wert-einheit' }, 'Temperatur nicht erfasst')
              : [el('span', { class: 'wert-zahl' }, formatWert(m.temp)), ' ', el('span', { class: 'wert-einheit' }, '°C')])),
        el('p', { class: 'karte-meta' },
          `Gemessen um ${formatUhrzeit(m.zeit, zone)}`,
          s.heuteAlle.length > 1 && ` · ${s.heuteAlle.length} Messungen heute`,
          marken(m)));
    } else if (s.letzteMessung) {
      const m = s.letzteMessung;
      karte.append(el('p', { class: 'karte-meta' },
        `Letzte Messung: ${formatDatumZeit(m.zeit, zone)} · ${werteText(m.tpm, m.temp)}`, marken(m)));
    } else {
      karte.append(el('p', { class: 'karte-meta' }, 'Noch keine Messung erfasst'));
    }

    const oelKnopf = (art) => knopf('Ölwechsel erfassen', {
      art, klein: art !== 'gefahr', symbol: icon('tropfen'), testid: `oelwechsel-${f.id}`,
      onclick: () => app.oeffneOelwechsel(f.id),
    });

    if (s.warnung) {
      karte.append(el('div', { class: 'warnbanner' },
        icon('warnung'),
        el('div', { class: 'warnbanner-text' },
          el('strong', null, 'Öl wechseln!'),
          el('span', null, warnungText(s.warnung, zone))),
        oelKnopf('gefahr')));
    }

    karte.append(el('div', { class: 'karte-fuss' },
      el('p', { class: 'karte-oel' },
        s.letzterOelwechsel
          ? ['Letzter Ölwechsel: ', formatDatum(s.letzterOelwechsel.zeit, zone),
            s.letzterOelwechsel._ausstehend && el('span', { class: 'marke marke-wartet' }, icon('uhr'), 'wird gesendet')]
          : 'Noch kein Ölwechsel erfasst'),
      el('div', { class: 'knopf-zeile' },
        !s.warnung && oelKnopf('sekundaer'),
        knopf('Verlauf', { klein: true, symbol: icon('verlauf'), testid: `verlauf-${f.id}`, onclick: () => app.zeigeTab('verlauf', { fritteuseId: f.id }) }))));

    // Antippen der Karte (nicht einer Schaltfläche) wählt die Fritteuse von Hand.
    karte.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select, textarea')) return;
      app.waehleFritteuse(f.id);
    });
    return karte;
  }

  function zeichneKarten(statusListe, aktivId) {
    if (!app.zustand.geladen) {
      setzeInhalt(karten, el('div', { class: 'karte leer' },
        el('p', null, app.anmeldungOffen ? 'Bitte anmelden.' : app.zustand.online ? 'Daten werden geladen …' : 'Keine Verbindung zum Server und noch keine gespeicherten Daten auf diesem Gerät.'),
        !app.zustand.online && !app.anmeldungOffen && knopf('Erneut versuchen', { symbol: icon('wiederholen'), onclick: () => app.zustand.pruefeVerbindung() })));
      return;
    }
    if (!statusListe.length) {
      setzeInhalt(karten, el('div', { class: 'karte leer' },
        el('p', null, 'Es ist keine aktive Fritteuse eingerichtet.'),
        knopf('Zu den Einstellungen', { onclick: () => app.zeigeTab('einstellungen') })));
      return;
    }
    setzeInhalt(karten, statusListe.map((s) => baueKarte(s, s.fritteuse.id === aktivId)));
  }

  // ------------------------------------------------------------ öffentlich

  function aktualisiereLive() {
    const live = app.bt.live;
    if (!liveZahlen || !liveZahlen.isConnected || !live) return false;
    liveZahlen.textContent = `${formatWert(live.tpm)} % · ${formatWert(live.temp)} °C`;
    return true;
  }

  /**
   * Alles, was die Anzeige bestimmt, als Zeichenkette. Hat sich nichts geändert, wird nicht neu
   * gezeichnet – so geht kein Antippen verloren, nur weil im Hintergrund Daten abgeglichen wurden.
   */
  function signatur(state, statusListe, aktivId) {
    const kurz = (m) => (m ? [m.id, m.zeit, m.tpm, m.temp, m.grenzwert, m.ueberschritten, m.quelle, !!m._ausstehend] : null);
    const bt = app.bt;
    return JSON.stringify([
      app.zustand.geladen, app.zustand.online, state.einstellungen.zeitzone, aktivId,
      bt.unterstuetzt, bt.status, bt.geraeteName, bt.fehler, bt.antwortFehlt, bt.kanaeleUnklar, !!bt.live,
      app.pruefung, state.server?.startHinweis ?? null, Math.abs(app.api.uhrVersatzMs ?? 0) > 120000, !!app.anmeldungOffen,
      statusListe.map((s) => [
        s.fritteuse.id, s.fritteuse.name, s.heuteAlle.length, kurz(s.heute), kurz(s.letzteMessung), kurz(s.warnung),
        s.letzterOelwechsel && [s.letzterOelwechsel.id, s.letzterOelwechsel.zeit, !!s.letzterOelwechsel._ausstehend],
      ]),
    ]);
  }

  let letzteSignatur = null;

  function zeichne() {
    const state = app.state;
    const statusListe = app.ablauf.statusListe(state);
    const aktivId = app.zustand.geladen ? app.ablauf.aktuelle(state) : null;
    const sig = signatur(state, statusListe, aktivId);
    if (sig === letzteSignatur) {
      aktualisiereLive();
      return;
    }
    letzteSignatur = sig;
    liveZahlen = null;
    zeichneBt(aktivId);
    zeichnePruefung();
    zeichneFortschritt(statusListe);
    zeichneKarten(statusListe, aktivId);
    aktualisiereLive();
  }

  /**
   * Holt die Karte, die an der Reihe ist, ins Bild (nach einer Messung springt die App zur nächsten
   * offenen Fritteuse – auf dem Handy liegt deren Karte oft unterhalb des sichtbaren Bereichs).
   * Sind alle gemessen, wird stattdessen die Fortschrittszeile gezeigt. Karten, die schon ganz
   * sichtbar sind, bewegen sich nicht.
   */
  function zeigeAnDerReihe() {
    if (wurzel.hidden) return;
    const ziel = karten.querySelector('.fritteuse[data-aktiv="true"]') ?? (fortschrittEl.firstElementChild ? fortschrittEl : null);
    if (!ziel || typeof ziel.scrollIntoView !== 'function') return;
    const ruhig = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
      ziel.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: ruhig ? 'auto' : 'smooth' });
    } catch {
      ziel.scrollIntoView(); // sehr alte Browser kennen die Optionen nicht
    }
  }

  return { zeichne, aktualisiereLive, zeigeAnDerReihe };
}
