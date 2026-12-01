// Diagnose-Protokoll der Bluetooth-Verbindung.
// Zeichnet alles auf, was gesendet und empfangen wird (als Hex und dekodiert). Mit diesem Protokoll
// lässt sich die Anbindung an ein echtes Gerät nachvollziehen und – falls der testo 270 BT vom
// erwarteten Format abweicht – der Dekoder gezielt anpassen.

const zwei = (n) => String(n).padStart(2, '0');

function zeitstempel(d) {
  return `${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

export class DiagnoseProtokoll extends EventTarget {
  constructor(max = 2000) {
    super();
    this.max = max;
    this.eintraege = [];
  }

  /** @param {'info'|'fehler'|'senden'|'empfang'|'wert'|'gatt'} art */
  schreibe(art, text) {
    const eintrag = { zeit: new Date(), art, text: String(text) };
    this.eintraege.push(eintrag);
    if (this.eintraege.length > this.max) this.eintraege.splice(0, this.eintraege.length - this.max);
    this.dispatchEvent(new CustomEvent('eintrag', { detail: eintrag }));
    return eintrag;
  }

  leeren() {
    this.eintraege = [];
    this.dispatchEvent(new CustomEvent('geleert'));
  }

  static zeile(eintrag) {
    return `${zeitstempel(eintrag.zeit)} [${eintrag.art}] ${eintrag.text}`;
  }

  alsText() {
    const kopf = [
      'Frittieröl-Kontrolle – Bluetooth-Diagnose',
      `Erstellt: ${new Date().toISOString()}`,
      `Browser: ${globalThis.navigator?.userAgent ?? 'unbekannt'}`,
      `Einträge: ${this.eintraege.length}`,
      '',
    ];
    return kopf.concat(this.eintraege.map(DiagnoseProtokoll.zeile)).join('\n');
  }
}
