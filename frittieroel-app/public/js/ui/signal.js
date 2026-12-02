// Rückmeldung nach einer Messung: Ton (WebAudio) und Vibration.
// In der Küche schaut man nicht ständig aufs Handy – ein kurzer Ton bestätigt «gespeichert»,
// ein langer, tiefer Dreiklang heisst «Öl wechseln».

let kontext = null;

/** Aus einem Klick heraus aufrufen: Browser erlauben Töne erst nach einer Benutzeraktion. */
export function tonVorbereiten() {
  try {
    const Klasse = window.AudioContext || window.webkitAudioContext;
    if (!Klasse) return;
    if (!kontext) kontext = new Klasse();
    if (kontext.state === 'suspended') kontext.resume().catch(() => {});
  } catch { /* ohne Ton geht es auch */ }
}

function ton(frequenz, startS, dauerS, lautstaerke = 0.2, form = 'sine') {
  const o = kontext.createOscillator();
  const g = kontext.createGain();
  o.type = form;
  o.frequency.value = frequenz;
  const t0 = kontext.currentTime + startS;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(lautstaerke, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dauerS);
  o.connect(g).connect(kontext.destination);
  o.start(t0);
  o.stop(t0 + dauerS + 0.02);
}

function vibriere(muster) {
  try { navigator.vibrate?.(muster); } catch { /* nicht jedes Gerät vibriert */ }
}

/** Kurzer, heller Doppelton: Messung gespeichert. */
export function signalGespeichert() {
  vibriere(80);
  try {
    tonVorbereiten();
    if (!kontext) return;
    ton(880, 0, 0.12);
    ton(1320, 0.1, 0.16);
  } catch { /* egal */ }
}

/** Langer, tiefer Dreifachton: Grenzwert überschritten. */
export function signalAlarm() {
  vibriere([300, 120, 300, 120, 500]);
  try {
    tonVorbereiten();
    if (!kontext) return;
    ton(440, 0, 0.32, 0.25, 'square');
    ton(330, 0.4, 0.32, 0.25, 'square');
    ton(440, 0.8, 0.32, 0.25, 'square');
    ton(330, 1.2, 0.55, 0.25, 'square');
  } catch { /* egal */ }
}
