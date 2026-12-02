// Bedienfeld des Demo-Modus: simuliert Messungen des testo 270 BT (nur sichtbar, wenn der
// Demo-Modus eingeschaltet und der Simulator verbunden ist).

import { el, feld, knopf } from './dom.js';
import { icon } from './icons.js';

export function erstelleSimulatorPanel(app) {
  const tpm = el('input', { type: 'number', inputmode: 'decimal', min: 0, max: 40, step: '0.1', value: '18.5', testid: 'sim-tpm' });
  const temp = el('input', { type: 'number', inputmode: 'decimal', min: 40, max: 200, step: '0.1', value: '172.0', testid: 'sim-temp' });
  // Das Bedienfeld startet eingeklappt (eine Zeile), damit es die Karten nicht verdeckt. Nur auf
  // breiten Bildschirmen hat es rechts neben dem Inhalt eine eigene Spalte und ist aufgeklappt.
  let offen = window.matchMedia('(min-width: 1180px)').matches;
  const koerper = el('div', { class: 'sim-koerper', hidden: !offen });
  const umschalter = el('button', {
    type: 'button', class: 'icon-knopf sim-umschalter', 'aria-expanded': String(offen), 'aria-label': 'Simulator: Werte und weitere Aktionen',
  }, icon('hoch', { klasse: 'sim-pfeil' }));
  const panel = el('aside', { class: `sim-panel${offen ? '' : ' sim-zu'}`, testid: 'sim-panel', 'aria-label': 'Simulator für den Demo-Modus', hidden: true });

  function werte() {
    const zahl = (eingabe, standard) => {
      const n = Number(String(eingabe.value).replace(',', '.'));
      return Number.isFinite(n) && eingabe.value !== '' ? n : standard;
    };
    return { tpm: zahl(tpm, 18.5), temp: zahl(temp, 172) };
  }

  // Jede simulierte Messung ist ein neuer Tauchgang: zuerst «Fühler herausziehen» wie beim echten
  // Gerät zwischen zwei Fritteusen, und kurz gegen Doppeltippen sperren.
  let gesperrtBis = 0;
  async function messe(modus) {
    if (Date.now() < gesperrtBis) return;
    gesperrtBis = Date.now() + 3000;
    await simuliere(async () => {
      await app.sim.simuliereHerausziehen();
      await app.sim.simuliereMessung({ ...werte(), modus });
    });
  }

  async function simuliere(aktion) {
    try {
      await aktion();
    } catch (e) {
      app.toast(e?.message || 'Der Simulator ist nicht verbunden.', 'fehler');
    }
  }

  panel.append(
    el('div', { class: 'sim-kopf' },
      el('span', { class: 'marke marke-test' }, 'Demo'),
      knopf('Messung simulieren', { art: 'primaer', klein: true, testid: 'sim-messung', onclick: () => messe('einzelwert') }),
      umschalter),
    koerper);

  koerper.append(
    el('div', { class: 'feld-reihe' }, feld('TPM in %', tpm), feld('Temperatur in °C', temp)),
    el('div', { class: 'knopf-zeile' },
      knopf('Messung mit Verlauf', { klein: true, testid: 'sim-strom', onclick: () => messe('strom') }),
      knopf('Fühler herausziehen', { klein: true, testid: 'sim-heraus', onclick: () => simuliere(() => app.sim.simuliereHerausziehen()) })));

  /** Höhe des Bedienfelds als CSS-Variable: Inhalt und Meldungen halten so Abstand zu ihm. */
  function merkeHoehe() {
    if (panel.hidden) document.body.style.removeProperty('--sim-hoehe');
    else document.body.style.setProperty('--sim-hoehe', `${panel.offsetHeight}px`);
  }

  umschalter.addEventListener('click', () => {
    offen = !offen;
    umschalter.setAttribute('aria-expanded', String(offen));
    koerper.hidden = !offen;
    panel.classList.toggle('sim-zu', !offen);
    merkeHoehe();
  });

  document.body.append(panel);
  window.addEventListener('resize', merkeHoehe);

  function zeichne() {
    const sichtbar = app.simulatorAktiv && !!app.sim && app.bt.status === 'verbunden';
    if (panel.hidden === !sichtbar) return;
    panel.hidden = !sichtbar;
    document.body.classList.toggle('mit-sim-panel', sichtbar);
    merkeHoehe();
  }

  return { zeichne };
}
