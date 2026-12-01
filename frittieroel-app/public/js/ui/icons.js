// Kleine Linien-Symbole als Inline-SVG (24 × 24, Farbe über currentColor).

import { svg } from './dom.js';

// Jedes Symbol: Liste von Formen. Zeichenkette = Pfad, Objekt = { kreis: [cx, cy, r] } oder { rechteck: [x, y, b, h, rx] }.
const FORMEN = {
  bluetooth: ['M7 7l10 10-5 5V2l5 5L7 17'],
  haken: ['M20 6L9 17l-5-5'],
  uhr: [{ kreis: [12, 12, 9] }, 'M12 7v5l3 2'],
  warnung: ['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01'],
  tropfen: ['M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z'],
  verlauf: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  einstellungen: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
  heute: [
    'M9 4h6a1 1 0 0 1 1 1v2H8V5a1 1 0 0 1 1-1z',
    'M16 5.5h2a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.500a2 2 0 0 1 2-2h2',
    'M9 14l2 2 4-4',
  ],
  x: ['M18 6L6 18', 'M6 6l12 12'],
  hoch: ['M12 19V5', 'M5 12l7-7 7 7'],
  runter: ['M12 5v14', 'M19 12l-7 7-7-7'],
  papierkorb: ['M3 6h18', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6', 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2'],
  plus: ['M12 5v14', 'M5 12h14'],
  weiter: ['M9 18l6-6-6-6'],
  offline: [
    'M22.6 16.9A5 5 0 0 0 18 10h-1.26a8 8 0 0 0-7.05-6',
    'M5 5a8 8 0 0 0 4 15h9a5 5 0 0 0 1.7-.3',
    'M1 1l22 22',
  ],
  datei: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h8'],
  tabelle: [{ rechteck: [3, 3, 18, 18, 2] }, 'M3 9h18', 'M3 15h18', 'M9 3v18'],
  teilen: ['M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8', 'M16 6l-4-4-4 4', 'M12 2v13'],
  kopieren: [{ rechteck: [9, 9, 13, 13, 2] }, 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
  stift: ['M12 20h9', 'M16.5 3.500a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  info: [{ kreis: [12, 12, 9] }, 'M12 16v-4', 'M12 8h.01'],
  thermometer: ['M14 14.760V3.500a2.5 2.5 0 0 0-5 0v11.260a4.5 4.5 0 1 0 5 0z'],
  trennen: ['M18.360 6.640a9 9 0 1 1-12.730 0', 'M12 2v10'],
  abmelden: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  hochladen: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  wiederholen: ['M23 4v6h-6', 'M20.490 15a9 9 0 1 1-2.120-9.360L23 10'],
};

/**
 * @param {keyof typeof FORMEN} name
 * @param {{klasse?: string, titel?: string}} [opt]  titel: sichtbar für Screenreader; ohne Titel ist das Symbol Zierde
 */
export function icon(name, { klasse = '', titel = null } = {}) {
  const formen = FORMEN[name] || FORMEN.info;
  const wurzel = svg('svg', {
    viewBox: '0 0 24 24',
    width: 24,
    height: 24,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: `icon ${klasse}`.trim(),
    focusable: 'false',
  });
  if (titel) {
    wurzel.setAttribute('role', 'img');
    wurzel.setAttribute('aria-label', titel);
  } else {
    wurzel.setAttribute('aria-hidden', 'true');
  }
  for (const form of formen) {
    if (typeof form === 'string') wurzel.append(svg('path', { d: form }));
    else if (form.kreis) wurzel.append(svg('circle', { cx: form.kreis[0], cy: form.kreis[1], r: form.kreis[2] }));
    else if (form.rechteck) {
      const [x, y, width, height, rx] = form.rechteck;
      wurzel.append(svg('rect', { x, y, width, height, rx }));
    }
  }
  return wurzel;
}

/** Drehender Ring als Wartesymbol. */
export function spinner(titel = null) {
  const wurzel = svg('svg', {
    viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2.5, 'stroke-linecap': 'round', class: 'icon spinner', focusable: 'false',
  });
  if (titel) { wurzel.setAttribute('role', 'img'); wurzel.setAttribute('aria-label', titel); } else wurzel.setAttribute('aria-hidden', 'true');
  wurzel.append(svg('circle', { cx: 12, cy: 12, r: 9, opacity: 0.25 }), svg('path', { d: 'M21 12a9 9 0 0 0-9-9' }));
  return wurzel;
}
