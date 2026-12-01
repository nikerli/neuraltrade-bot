// Zeit-Hilfsfunktionen, die im Browser UND auf dem Server laufen (keine DOM-Abhängigkeit).
// Alle Zeitpunkte werden als ISO-8601 in UTC gespeichert; "Tag" und Anzeige beziehen sich
// immer auf die Zeitzone des Betriebs (Standard: Europe/Zurich).

export const STANDARD_ZEITZONE = 'Europe/Zurich';

const formatterCache = new Map();
const langCache = new Map();

function teileFormatter(zeitzone) {
  let f = formatterCache.get(zeitzone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zeitzone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(zeitzone, f);
  }
  return f;
}

const zonenCache = new Map(); // Zeitzone -> gültig? (die Prüfung ist teuer und wird sehr oft gebraucht)

/** Prüft, ob die Laufzeitumgebung die Zeitzone kennt. */
export function istGueltigeZeitzone(zeitzone) {
  if (typeof zeitzone !== 'string' || !zeitzone) return false;
  let gueltig = zonenCache.get(zeitzone);
  if (gueltig === undefined) {
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: zeitzone });
      gueltig = true;
    } catch {
      gueltig = false;
    }
    if (zonenCache.size < 200) zonenCache.set(zeitzone, gueltig);
  }
  return gueltig;
}

function zone(zeitzone) {
  return istGueltigeZeitzone(zeitzone) ? zeitzone : STANDARD_ZEITZONE;
}

function alsDate(wert) {
  const d = wert instanceof Date ? wert : new Date(wert);
  if (Number.isNaN(d.getTime())) throw new RangeError('Ungültiger Zeitpunkt: ' + wert);
  return d;
}

/** Zerlegt einen Zeitpunkt in die Wanduhr-Teile der angegebenen Zeitzone. */
export function zeitTeile(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  const teile = {};
  for (const t of teileFormatter(zone(zeitzone)).formatToParts(alsDate(zeitpunkt))) {
    if (t.type !== 'literal') teile[t.type] = Number(t.value);
  }
  return {
    jahr: teile.year, monat: teile.month, tag: teile.day,
    stunde: teile.hour, minute: teile.minute, sekunde: teile.second,
  };
}

const zwei = (n) => String(n).padStart(2, '0');

/** Kalendertag in der Betriebs-Zeitzone als 'JJJJ-MM-TT'. */
export function tagKey(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  const t = zeitTeile(zeitpunkt, zeitzone);
  return `${t.jahr}-${zwei(t.monat)}-${zwei(t.tag)}`;
}

/** '01.12.2026' */
export function formatDatum(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  const t = zeitTeile(zeitpunkt, zeitzone);
  return `${zwei(t.tag)}.${zwei(t.monat)}.${t.jahr}`;
}

/** '08:14' */
export function formatUhrzeit(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  const t = zeitTeile(zeitpunkt, zeitzone);
  return `${zwei(t.stunde)}:${zwei(t.minute)}`;
}

/** '01.12.2026 08:14' */
export function formatDatumZeit(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  return `${formatDatum(zeitpunkt, zeitzone)} ${formatUhrzeit(zeitpunkt, zeitzone)}`;
}

/** 'Dienstag, 1. Dezember 2026' */
export function formatDatumLang(zeitpunkt, zeitzone = STANDARD_ZEITZONE) {
  const z = zone(zeitzone);
  let f = langCache.get(z);
  if (!f) {
    f = new Intl.DateTimeFormat('de-CH', { timeZone: z, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    langCache.set(z, f);
  }
  return f.format(alsDate(zeitpunkt));
}

/** Prüft 'JJJJ-MM-TT' auf Form und Existenz des Datums. */
export function istTagKey(text) {
  if (typeof text !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** '2026-12-01' -> '01.12.2026' */
export function tagKeyAnzeige(key) {
  const [j, m, t] = key.split('-');
  return `${t}.${m}.${j}`;
}

/** Verschiebt einen Tag-Key um n Kalendertage. */
export function tagKeyPlus(key, tage) {
  const [j, m, t] = key.split('-').map(Number);
  const d = new Date(Date.UTC(j, m - 1, t + tage));
  return `${d.getUTCFullYear()}-${zwei(d.getUTCMonth() + 1)}-${zwei(d.getUTCDate())}`;
}

/** Anzahl Kalendertage von..bis (beide inklusive); 0, wenn bis vor von liegt. */
export function anzahlTage(vonKey, bisKey) {
  const zuUtc = (k) => { const [j, m, t] = k.split('-').map(Number); return Date.UTC(j, m - 1, t); };
  const diff = Math.round((zuUtc(bisKey) - zuUtc(vonKey)) / 86400000);
  return diff < 0 ? 0 : diff + 1;
}

/** Wert für <input type="datetime-local"> in der lokalen Zeit des Geräts. */
export function fuerDatetimeLocal(zeitpunkt = new Date()) {
  const d = alsDate(zeitpunkt);
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}T${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}
