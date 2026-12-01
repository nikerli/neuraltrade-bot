// Bluetooth-LE-Protokoll der testo-Messgeräte ("serielles Profil", Dienst FFF0).
// Reine Funktionen ohne Browser-Abhängigkeit – im Browser und in Node-Tests verwendbar.
//
// HERKUNFT / VERLÄSSLICHKEIT
// Das Protokoll ist von Testo nicht veröffentlicht. Die folgenden Angaben stammen aus drei
// voneinander unabhängigen, öffentlich dokumentierten Beobachtungen an ANDEREN testo-Geräten,
// die alle mit der «testo Smart App» arbeiten:
//   - testo 549i (github.com/AndyZap/AcaiaLoggerWin10, Testo549iProtocol.cs)
//   - testo 405i (github.com/jaxer/ha-testo-405i, docs/protocol.md + tests/frames.py)
//   - testo 558s (github.com/damtro/manifold-558s-ble, README.md)
// Für den testo 270 BT selbst gibt es keine öffentliche Beschreibung. Die App nimmt an, dass er
// dasselbe Rahmenformat nutzt, und dekodiert deshalb bewusst generisch (siehe dekodiere()).
//
// GATT
//   Dienst 0xFFF0 · Schreiben: 0xFFF1 · Benachrichtigungen: 0xFFF2
//
// RAHMEN (Frame)
//   cmd (1) | seq (1) | länge (u32 LE) | CRC16 (2) | nutzdaten (länge - 2) | CRC16 (2)
//   - Kopf-CRC über die 6 Bytes davor; länge zählt Nutzdaten + deren CRC, 0 = keine Nutzdaten.
//   - CRC = CRC-16/MODBUS (Polynom 0xA001 gespiegelt, Startwert 0xFFFF), Little Endian.
//   - Zeichenketten: länge (u32 LE) + ASCII.
//   - Ein Rahmen kann über mehrere Benachrichtigungen verteilt ankommen.
//
// START (von der Hersteller-App gesendet, bei allen drei Geräten identisch)
//   56 <seq> + Nutzdaten 02   Sitzung beginnen
//   20 <seq>                  Sitzung beginnen
//   11 <seq>                  abonnieren -> Gerät sendet Rahmen mit cmd 10, seq 80
//
// MESSWERT-MELDUNGEN (cmd 0x10)
//   name | float32 LE [| status u16]                                  (Smart Probes, z.B. "Temperature")
//   "Measurement.Values" | anzahl u32 | anzahl × [id u32 | float32 | status u16]   (testo 558s)
//   Status 0x0800 = kein Messwert auf diesem Kanal.

export const SERVICE_UUID = 0xfff0;
export const SCHREIB_UUID = 0xfff1;
export const MELDE_UUID = 0xfff2;
export const HERSTELLER_ID_TESTO = 766; // Bluetooth-Firmenkennung in den Werbepaketen (beim 405i beobachtet)

export const CMD = Object.freeze({
  LESEN: 0x04,
  SCHREIBEN: 0x05,
  ANTWORT: 0x07,
  PUSH: 0x10,
  ABONNIEREN: 0x11,
  START: 0x20,
  SITZUNG: 0x56,
});

export const STATUS_KEIN_WERT = 0x0800;
const KOPF_LAENGE = 8;

/** CRC-16/MODBUS über ein Byte-Array; Ergebnis als Zahl 0..65535. */
export function crc16Modbus(bytes) {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

/** Baut einen vollständigen Rahmen. nutzdaten ist optional (Uint8Array oder Array). */
export function baueFrame(cmd, seq, nutzdaten = null) {
  const daten = nutzdaten && nutzdaten.length ? Uint8Array.from(nutzdaten) : null;
  const laenge = daten ? daten.length + 2 : 0;
  const frame = new Uint8Array(KOPF_LAENGE + laenge);
  const sicht = new DataView(frame.buffer);
  frame[0] = cmd & 0xff;
  frame[1] = seq & 0xff;
  sicht.setUint32(2, laenge, true);
  sicht.setUint16(6, crc16Modbus(frame.subarray(0, 6)), true);
  if (daten) {
    frame.set(daten, KOPF_LAENGE);
    sicht.setUint16(KOPF_LAENGE + daten.length, crc16Modbus(daten), true);
  }
  return frame;
}

/** Kodiert eine Zeichenkette als länge (u32 LE) + ASCII. */
export function kodiereText(text) {
  const out = new Uint8Array(4 + text.length);
  new DataView(out.buffer).setUint32(0, text.length, true);
  for (let i = 0; i < text.length; i++) out[4 + i] = text.charCodeAt(i) & 0x7f;
  return out;
}

/**
 * Startbefehle der Hersteller-App.
 * 'fortlaufend': Sequenznummern 0,1,2 (so beim testo 558s beobachtet, neuere App-Version)
 * 'null':        alle Sequenznummern 0 (so bei 549i und 405i beobachtet)
 */
export function startBefehle(variante = 'fortlaufend') {
  const seq = variante === 'null' ? [0, 0, 0] : [0, 1, 2];
  return [
    baueFrame(CMD.SITZUNG, seq[0], [0x02]),
    baueFrame(CMD.START, seq[1]),
    baueFrame(CMD.ABONNIEREN, seq[2]),
  ];
}

export function hex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

export function vonHex(text) {
  const sauber = String(text).replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(sauber.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(sauber.substr(i * 2, 2), 16);
  return out;
}

/**
 * Setzt Benachrichtigungs-Stücke zu vollständigen Rahmen zusammen.
 * Synchronisiert über die Kopf-CRC: Bytes, die keinen gültigen Kopf bilden, werden übersprungen
 * (beim 405i kommen z.B. zwei lose Bytes vor der ersten Antwort).
 */
export class FrameSammler {
  constructor({ maxLaenge = 4096, verfallMs = 3000 } = {}) {
    this.maxLaenge = maxLaenge;
    this.verfallMs = verfallMs;
    this.puffer = new Uint8Array(0);
    this.letzterEingang = 0;
    this.verworfen = 0; // Anzahl übersprungener Bytes (für die Diagnose)
  }

  zuruecksetzen() {
    this.puffer = new Uint8Array(0);
  }

  /** @returns {Array<{cmd, seq, laenge, nutzdaten: Uint8Array, crcOk: boolean, roh: Uint8Array}>} */
  fuettere(stueck, t = Date.now()) {
    const neu = stueck instanceof Uint8Array ? stueck : new Uint8Array(stueck);
    // Ein angefangener Rahmen, der lange nicht fortgesetzt wurde, ist verloren.
    if (this.puffer.length && t - this.letzterEingang > this.verfallMs) {
      this.verworfen += this.puffer.length;
      this.puffer = new Uint8Array(0);
    }
    this.letzterEingang = t;
    const zusammen = new Uint8Array(this.puffer.length + neu.length);
    zusammen.set(this.puffer, 0);
    zusammen.set(neu, this.puffer.length);
    this.puffer = zusammen;

    const frames = [];
    let pos = 0;
    while (this.puffer.length - pos >= KOPF_LAENGE) {
      const sicht = new DataView(this.puffer.buffer, this.puffer.byteOffset + pos);
      const laenge = sicht.getUint32(2, true);
      const kopfCrc = sicht.getUint16(6, true);
      const kopfOk = kopfCrc === crc16Modbus(this.puffer.subarray(pos, pos + 6));
      if (!kopfOk || laenge > this.maxLaenge || laenge === 1) {
        pos += 1; // kein gültiger Kopf an dieser Stelle -> ein Byte weiter suchen
        this.verworfen += 1;
        continue;
      }
      if (this.puffer.length - pos < KOPF_LAENGE + laenge) break; // Rest kommt noch
      const roh = this.puffer.slice(pos, pos + KOPF_LAENGE + laenge);
      let nutzdaten = new Uint8Array(0);
      let crcOk = true;
      if (laenge >= 2) {
        nutzdaten = roh.slice(KOPF_LAENGE, KOPF_LAENGE + laenge - 2);
        const crc = new DataView(roh.buffer).getUint16(KOPF_LAENGE + laenge - 2, true);
        crcOk = crc === crc16Modbus(nutzdaten);
      }
      frames.push({ cmd: roh[0], seq: roh[1], laenge, nutzdaten, crcOk, roh });
      pos += KOPF_LAENGE + laenge;
    }
    this.puffer = this.puffer.slice(pos);
    return frames;
  }
}

function istDruckbaresAscii(bytes) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 0x20 || bytes[i] > 0x7e) return false;
  }
  return bytes.length > 0;
}

function asciiText(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/**
 * Dekodiert einen Rahmen in eine Nachricht.
 * @returns {{
 *   art: 'werte'|'text'|'antwort'|'unbekannt', cmd: number, seq: number, crcOk: boolean,
 *   name: string|null,
 *   werte: Array<{schluessel: string, name: string, id: number|null, wert: number, status: number|null}>,
 *   text: string|null, rohHex: string
 * }}
 *   schluessel – eindeutige Bezeichnung einer Messgrösse:
 *                "Temperature" (benannter Einzelwert) oder "Measurement.Values#3" (Kanal 3 einer Liste)
 */
export function dekodiere(frame) {
  const n = frame.nutzdaten;
  const nachricht = {
    art: 'unbekannt', cmd: frame.cmd, seq: frame.seq, crcOk: frame.crcOk,
    name: null, werte: [], text: null, rohHex: hex(frame.roh),
  };
  if (frame.cmd === CMD.ANTWORT && n.length === 0) {
    nachricht.art = 'antwort';
    return nachricht;
  }
  if (n.length < 5) {
    if (frame.cmd === CMD.ANTWORT) nachricht.art = 'antwort';
    return nachricht;
  }
  const sicht = new DataView(n.buffer, n.byteOffset, n.byteLength);
  const nameLaenge = sicht.getUint32(0, true);
  if (nameLaenge < 1 || nameLaenge > 64 || 4 + nameLaenge > n.length) return nachricht;
  const nameBytes = n.subarray(4, 4 + nameLaenge);
  if (!istDruckbaresAscii(nameBytes)) return nachricht;
  const name = asciiText(nameBytes);
  nachricht.name = name;
  const rest = n.subarray(4 + nameLaenge);
  const r = new DataView(rest.buffer, rest.byteOffset, rest.byteLength);

  if (frame.cmd === CMD.ANTWORT) {
    // Antwort auf "Eigenschaft lesen": meist nur der Name bzw. ein Text.
    nachricht.art = 'antwort';
    if (rest.length >= 4) {
      const l = r.getUint32(0, true);
      if (l >= 1 && 4 + l === rest.length && istDruckbaresAscii(rest.subarray(4))) {
        nachricht.text = asciiText(rest.subarray(4));
      }
    }
    return nachricht;
  }

  // Kanal-Liste: anzahl × [id u32 | float32 | status u16]
  if (rest.length >= 14) {
    const anzahl = r.getUint32(0, true);
    if (anzahl >= 1 && anzahl <= 64 && rest.length === 4 + anzahl * 10) {
      for (let i = 0; i < anzahl; i++) {
        const o = 4 + i * 10;
        const id = r.getUint32(o, true);
        nachricht.werte.push({
          schluessel: `${name}#${id}`, name, id,
          wert: r.getFloat32(o + 4, true),
          status: r.getUint16(o + 8, true),
        });
      }
      nachricht.art = 'werte';
      return nachricht;
    }
  }
  // Benannter Einzelwert: float32 [+ status u16]
  if (rest.length === 4 || rest.length === 6) {
    nachricht.werte.push({
      schluessel: name, name, id: null,
      wert: r.getFloat32(0, true),
      status: rest.length === 6 ? r.getUint16(4, true) : null,
    });
    nachricht.art = 'werte';
    return nachricht;
  }
  // Einzelnes Byte (z.B. ein Schalter/Zustand)
  if (rest.length === 1) {
    nachricht.werte.push({ schluessel: name, name, id: null, wert: rest[0], status: null });
    nachricht.art = 'werte';
    return nachricht;
  }
  // Text: länge + ASCII
  if (rest.length >= 5) {
    const l = r.getUint32(0, true);
    if (l >= 1 && 4 + l === rest.length && istDruckbaresAscii(rest.subarray(4))) {
      nachricht.text = asciiText(rest.subarray(4));
      nachricht.art = 'text';
      return nachricht;
    }
  }
  return nachricht; // Name bekannt, Aufbau unbekannt -> steht mit rohHex in der Diagnose
}

// ---- Kodieren von Meldungen (für den eingebauten Simulator und die Tests) ----

function float32Bytes(wert) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setFloat32(0, wert, true);
  return b;
}

function verkette(...teile) {
  const laenge = teile.reduce((s, t) => s + t.length, 0);
  const out = new Uint8Array(laenge);
  let pos = 0;
  for (const t of teile) { out.set(t, pos); pos += t.length; }
  return out;
}

/** Meldung "name | float32 [| status]" als Rahmen (cmd 10, seq 80). */
export function baueEinzelwertPush(name, wert, status = null) {
  const teile = [kodiereText(name), float32Bytes(wert)];
  if (status != null) teile.push(Uint8Array.from([status & 0xff, (status >> 8) & 0xff]));
  return baueFrame(CMD.PUSH, 0x80, verkette(...teile));
}

/** Meldung "name | anzahl | anzahl × [id | float32 | status]" als Rahmen (cmd 10, seq 80). */
export function baueKanallistePush(name, kanaele) {
  const kopf = new Uint8Array(4);
  new DataView(kopf.buffer).setUint32(0, kanaele.length, true);
  const teile = [kodiereText(name), kopf];
  for (const k of kanaele) {
    const e = new Uint8Array(10);
    const s = new DataView(e.buffer);
    s.setUint32(0, k.id, true);
    s.setFloat32(4, k.wert, true);
    s.setUint16(8, k.status ?? 0, true);
    teile.push(e);
  }
  return baueFrame(CMD.PUSH, 0x80, verkette(...teile));
}
