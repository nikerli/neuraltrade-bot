// Service Worker der Frittieröl-Kontrolle.
// - App-Hülle (HTML, CSS, Module, Symbole) wird beim Installieren zwischengespeichert, damit die
//   App auch ohne Netz startet.
// - Gleiche Herkunft, GET, nicht /api/*: sofort aus dem Zwischenspeicher antworten und im
//   Hintergrund auffrischen («stale-while-revalidate»).
// - /api/* wird NIE zwischengespeichert (Messdaten, Ereignis-Kanal, Exporte).
// Bei jeder Änderung an der Dateiliste oder am Verhalten die Version erhöhen.

const VERSION = 'v1';
const PRAEFIX = 'frittieroel-';
const CACHE = `${PRAEFIX}${VERSION}`;

const SCHALE = [
  '/',
  '/css/app.css',
  '/manifest.webmanifest',
  '/js/app.js',
  '/js/api.js',
  '/js/zustand.js',
  '/js/messablauf.js',
  '/js/shared/zeit.js',
  '/js/shared/status.js',
  '/js/ble/messgeraet.js',
  '/js/ble/simulator.js',
  '/js/ble/testo-protokoll.js',
  '/js/ble/kanal-zuordnung.js',
  '/js/ble/mess-erkennung.js',
  '/js/ble/diagnose.js',
  '/js/ui/dom.js',
  '/js/ui/icons.js',
  '/js/ui/toast.js',
  '/js/ui/signal.js',
  '/js/ui/dialog.js',
  '/js/ui/dialoge.js',
  '/js/ui/heute.js',
  '/js/ui/verlauf.js',
  '/js/ui/verlauf-logik.js',
  '/js/ui/export.js',
  '/js/ui/export-logik.js',
  '/js/ui/einstellungen.js',
  '/js/ui/simulator-panel.js',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

const speicherbar = (antwort) => !!antwort && antwort.status === 200 && antwort.type === 'basic';

self.addEventListener('install', (ereignis) => {
  ereignis.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Einzeln laden: eine fehlende Datei darf die Installation nicht verhindern.
    await Promise.allSettled(SCHALE.map(async (pfad) => {
      const antwort = await fetch(pfad, { cache: 'no-cache' });
      if (speicherbar(antwort)) await cache.put(pfad, antwort);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (ereignis) => {
  ereignis.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PRAEFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (ereignis) => {
  const anfrage = ereignis.request;
  if (anfrage.method !== 'GET') return;
  const url = new URL(anfrage.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // immer direkt zum Server
  ereignis.respondWith(antworte(ereignis, anfrage, url));
});

async function antworte(ereignis, anfrage, url) {
  const cache = await caches.open(CACHE);
  // Die Startseite hat immer denselben Inhalt, egal mit welchen Parametern sie aufgerufen wird.
  const istStartseite = anfrage.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html');
  const schluessel = istStartseite ? '/' : anfrage;
  const ausCache = await cache.match(schluessel);

  const vomNetz = fetch(anfrage).then(async (antwort) => {
    if (speicherbar(antwort)) await cache.put(schluessel, antwort.clone());
    return antwort;
  });

  if (ausCache) {
    ereignis.waitUntil(vomNetz.catch(() => { /* offline: beim nächsten Mal */ }));
    return ausCache;
  }
  try {
    return await vomNetz;
  } catch {
    return new Response('Keine Verbindung zum Server.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
