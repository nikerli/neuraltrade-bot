# Frittieröl-Kontrolle

Web-App für die tägliche Frittieröl-Kontrolle mit dem **testo 270 BT**: Messgerät ins Öl stecken, der
Messwert (TPM in %, Öltemperatur in °C, Datum, Uhrzeit) wird per Bluetooth übernommen, der richtigen
Fritteuse zugeordnet und auf allen Handys gleichzeitig angezeigt. Dazu Grenzwert-Warnung, Ölwechsel und
Export als Excel und PDF (Nachweis für die Lebensmittelkontrolle).

Die App läuft im Browser – auf **Android**, **iPhone** und am **PC** – und lässt sich wie eine App auf
den Startbildschirm legen.

---

## Bitte zuerst lesen: was geprüft ist und was nicht

| Bereich | Stand |
|---|---|
| Tagesübersicht, Zuordnung, automatisches Weiterspringen, Grenzwert-Warnung, Ölwechsel, Echtzeit-Abgleich zwischen Geräten, Offline-Puffer, Excel- und PDF-Export | Mit automatischen Tests geprüft (`npm test`, `npm run test:e2e`). |
| Bluetooth-Protokoll (Rahmen, Prüfsummen, Startbefehle) | Gegen echte, veröffentlichte Mitschnitte der testo-Geräte 549i, 405i und 558s geprüft – Byte für Byte. |
| **Verbindung mit einem echten testo 270 BT** | **Noch nicht geprüft.** Beim Bau stand kein Gerät zur Verfügung, und Testo veröffentlicht das Protokoll des 270 BT nicht. Die App nimmt an, dass der 270 BT dieselbe Schnittstelle nutzt wie die anderen Geräte der «testo Smart App». |

Was das für die erste Inbetriebnahme heisst, steht im Abschnitt
[Erste Inbetriebnahme mit dem Messgerät](#erste-inbetriebnahme-mit-dem-messgerät). Falls das Gerät anders
sendet als erwartet, zeichnet die eingebaute **Diagnose** genau die Daten auf, mit denen sich die
Anbindung fertigstellen lässt. Bis dahin kann jeder Messwert auch von Hand erfasst werden, damit keine
Lücke im Nachweis entsteht.

### Android, iPhone, PC

| Gerät | Browser | Bluetooth-Messung | Rest der App |
|---|---|---|---|
| Android | Chrome | ja | ja |
| PC (Windows, Mac) | Chrome oder Edge | ja | ja |
| iPhone / iPad | **Bluefy – Web BLE Browser** (kostenlos im App Store) | ja | ja |
| iPhone / iPad | Safari | nein (Apple unterstützt Web-Bluetooth in Safari nicht) | ja |

Auf dem iPhone muss die App also für die Messung in «Bluefy» geöffnet werden. Verlauf, Ölwechsel und
Export funktionieren auch in Safari. Bluetooth im Browser funktioniert nur über **https** (oder
`localhost` am PC).

---

## Schnellstart am PC

Voraussetzung: [Node.js](https://nodejs.org) Version 22 oder neuer.

```bash
cd frittieroel-app
npm install
npm start
```

Dann im Chrome oder Edge `http://localhost:3000` öffnen. Der PC braucht Bluetooth, wenn er selbst messen
soll. Die Daten liegen im Ordner `frittieroel-app/data/`.

**Wichtig:** Der PC bedient jedes Gerät im selben Netz (auch im Gäste-WLAN, falls der PC dort hängt).
Deshalb einen Zugangscode setzen: im Ordner `frittieroel-app` eine Textdatei mit dem Namen `.env`
anlegen, Inhalt eine Zeile, dann den Server neu starten:

```
ZUGANGSCODE=Hier-einen-langen-Code-waehlen-2026
```

Zum Ausprobieren ohne Messgerät: **Einstellungen → Bluetooth → Demo-Modus (Simulator)** einschalten.
Test-Einträge sind als «TEST» markiert, zählen nur auf Geräten im Demo-Modus, erscheinen nie im Export
und lassen sich im Verlauf löschen.

## Bereitstellen im Internet (damit alle Handys dieselben Daten sehen)

Die App braucht einen kleinen Server mit https. Beispiel **Railway** (dort läuft bereits der Bot dieses
Repositories – die App wird als eigener, zweiter Dienst angelegt). Diese Schritte konnten beim Bau nicht
auf einem echten Railway-Konto durchgespielt werden; die Bezeichnungen in Railway können leicht abweichen.

1. Die App liegt im Branch `claude/frittierol-kontroll-app-3zku7l`. Entweder diesen Branch zuerst in
   den Hauptbranch übernehmen oder in Schritt 3 unter **Settings → Source** diesen Branch wählen.
2. In Railway im Projekt einen **leeren Dienst** anlegen (**New → Empty Service**). So startet nichts,
   bevor alles eingestellt ist.
3. Im neuen Dienst unter **Settings**:
   - **Source**: dieses GitHub-Repository (und den Branch aus Schritt 1)
   - **Root Directory**: `/frittieroel-app`
   - **Custom Start Command**: `node server/server.js`
   - **Healthcheck Path**: `/api/health`
   - **Watch Paths**: `/frittieroel-app/**` (damit Änderungen am Bot die App nicht neu starten)
   - Falls Railway «Config as Code → Config File Path» anbietet: `/frittieroel-app/railway.toml`.
     Nötig ist das nicht – die Angaben oben genügen.
4. **Volume hinzufügen** (*Attach Volume*), Mount Path z.B. `/data`. Ohne Volume gehen bei jedem
   Neustart **alle Messungen verloren**. Die App erkennt das Volume automatisch.
5. Unter **Variables** setzen:
   - `ZUGANGSCODE` – der einzige Schutz der Daten im Internet. **Mindestens 10 Zeichen, Buchstaben und
     Ziffern gemischt**, nicht der Name des Restaurants, keine reine Zahl (ein vierstelliger Code liesse
     sich in etwa einem Tag durchprobieren). Die App warnt in den Einstellungen, wenn der Code zu
     schwach ist.
6. Unter **Settings → Networking → Generate Domain** eine Adresse erzeugen. Diese `https://…`-Adresse
   auf allen Handys öffnen.

Jeder andere Anbieter, der Node.js mit https und einem dauerhaften Datenordner bietet, funktioniert
ebenso (hinter einem eigenen Reverse-Proxy zusätzlich `TRUST_PROXY=1` setzen).

### Aktualisieren

Nach einer neuen Version auf dem Server genügt es, die App auf dem Handy **einmal zu schliessen und
neu zu öffnen** (oder die Seite neu zu laden). Eine noch offene App läuft bis dahin mit der alten
Version weiter.

### Einstellungen des Servers (Umgebungsvariablen)

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Port des Servers | `3000` |
| `DATA_DIR` | Ordner für die Daten | Railway-Volume, sonst `./data` |
| `ZUGANGSCODE` | Zugangscode für die App (mind. 10 Zeichen, Buchstaben und Ziffern) | leer = kein Schutz |
| `ZEITZONE` | Zeitzone des Betriebs (bestimmt, was «heute» ist) | `Europe/Zurich` |
| `HOST` | Adresse, an der der Server lauscht | `0.0.0.0` (alle) |
| `TRUST_PROXY` | `1`, wenn ein eigener Reverse-Proxy davor steht (auf Railway automatisch) | aus |

Am PC können diese Werte in der Datei `.env` im Ordner `frittieroel-app` stehen.

### App auf den Startbildschirm legen

- **Android (Chrome)**: Adresse öffnen → Menü ⋮ → *Zum Startbildschirm hinzufügen* / *App installieren*.
- **iPhone**: In Safari öffnen → Teilen → *Zum Home-Bildschirm* (für Verlauf, Ölwechsel, Export).
  Für die Messung dieselbe Adresse in **Bluefy** öffnen und dort als Lesezeichen speichern.

---

## Erste Inbetriebnahme mit dem Messgerät

1. **testo Smart App schliessen** (auch im Hintergrund). Das Messgerät kann nur mit einer App
   gleichzeitig verbunden sein.
2. Messgerät einschalten. Bluetooth muss am Gerät eingeschaltet sein (Bluetooth-Symbol blinkt).
3. In der App auf **Messgerät verbinden** tippen und in der Liste das Gerät wählen (Name beginnt
   voraussichtlich mit `T270` oder `testo`). Erscheint eine **Kopplungsanfrage** des Handys: bestätigen.
4. Fühler in das heisse Öl tauchen (40–200 °C, Markierungen Min/Max beachten) und warten, bis am Gerät
   **Auto-Hold** erscheint. Der Wert sollte jetzt in der App bei der Fritteuse erscheinen, die «an der
   Reihe» ist.
5. Bei der allerersten Messung fragt die App einmal: *Zeigt das Messgerät dieselben Werte?* – mit der
   Anzeige am Gerät vergleichen und bestätigen. Danach wird nicht mehr gefragt.
6. Vor der nächsten Fritteuse am Gerät kurz **[Hold]** drücken, falls noch «Auto-Hold» angezeigt wird,
   dann den Fühler in die nächste Fritteuse tauchen.

### Wenn es nicht auf Anhieb klappt

| Was passiert | Was tun |
|---|---|
| Gerät erscheint nicht in der Liste | testo Smart App wirklich beendet? Gerät aus- und einschalten. Sonst: **Einstellungen → Bluetooth → Diagnose → «Alle Bluetooth-Geräte anzeigen»** ankreuzen und erneut verbinden. |
| «Das Messgerät antwortet nicht.» | Gerät in den Bluetooth-Einstellungen des Handys/PCs koppeln (am PC unter Windows nötig), dann erneut verbinden. |
| Verbunden, aber nach Auto-Hold kommt kein Wert | **Diagnose** öffnen, eine Messung durchführen, dann **GATT-Übersicht erstellen** und **Protokoll teilen**. Mit diesem Protokoll lässt sich die Anbindung anpassen. |
| App fragt «Kanäle zuordnen» | Das Gerät meldet mehrere Werte. In der Liste den Wert antippen, der der TPM-Anzeige am Gerät entspricht, und den für die Temperatur. Gilt danach für alle Handys. |
| Werte stimmen nicht mit dem Gerät überein | **Einstellungen → Bluetooth → Kanäle neu zuordnen**. Falsche Messungen im Verlauf löschen. |
| App fragt «Messwert zuordnen», obwohl eine Fritteuse offen ist | Das Gerät hat denselben Wert wie bei der letzten Messung gemeldet. Wenn es eine neue Messung war: Fritteuse antippen. Sonst «Verwerfen». |
| Hinweis «Die Uhr dieses Geräts geht falsch» | Am Handy «Datum und Uhrzeit automatisch» einschalten. Sonst stimmen die Zeiten im Nachweis nicht. |

In der Zwischenzeit: **Messwert von Hand erfassen** (Link auf der Startseite). Solche Einträge sind im
Export als «Manuell» gekennzeichnet.

Hinweis: Oberhalb von 190 °C hält der testo 270 BT keinen Wert und überträgt nichts (so steht es im
Handbuch).

---

## Tägliche Benutzung

- **Heute**: zeigt sofort, welche Fritteusen noch offen sind. Die Fritteuse «an der Reihe» ist
  hervorgehoben. Nach jeder Messung springt die App zur nächsten offenen Fritteuse. Für eine andere
  Reihenfolge einfach die gewünschte Fritteuse antippen.
- **Grenzwert**: Liegt der TPM-Wert über dem Grenzwert, erscheint ein roter Alarm «Öl wechseln!». Die
  Warnung bleibt bei der Fritteuse stehen, bis ein **Ölwechsel erfasst** ist. Der Grenzwert wird unter
  *Einstellungen* festgelegt (Standard 24 %, wie die rote Anzeige am Gerät; gesetzlicher Höchstwert in
  der Schweiz: 27 % polare Anteile).
- **Ölwechsel erfassen**: Knopf bei jeder Fritteuse, mit Datum und Uhrzeit.
- **Verlauf**: alle Messungen und Ölwechsel; falsch zugeordnete Messungen lassen sich einer anderen
  Fritteuse zuweisen oder löschen.
- **Export**: Zeitraum wählen → Excel oder PDF herunterladen. Jeder Eintrag enthält Datum, Uhrzeit,
  Fritteuse, TPM-Wert, Temperatur und ob der Grenzwert überschritten war.
- **Ohne Netz**: Messungen werden auf dem Handy zwischengespeichert und automatisch nachgereicht,
  sobald die Verbindung zurück ist.

## Datensicherung

- Der Server legt täglich eine Sicherung im Datenordner unter `backups/` ab (die letzten 60 Tage).
- Unter **Einstellungen → Daten** lässt sich jederzeit ein Backup herunterladen und wieder einspielen.
- Ist die Datendatei einmal beschädigt, lädt der Server selbst die jüngste Tages-Sicherung und zeigt
  das auf der Startseite an.
- Empfehlung: einmal im Monat ein Backup herunterladen und das PDF des Monats ablegen.

---

## Für Entwickler

```
frittieroel-app/
  server/            Node-Server (ohne Framework): API, Speicherung, Echtzeit (SSE), Excel/PDF
  public/            die App (reines HTML/CSS/JavaScript, kein Build-Schritt)
    js/ble/          Bluetooth: Protokoll, Kanalzuordnung, Messerkennung, Verbindung, Simulator
    js/shared/       Logik, die Server und Browser gemeinsam nutzen (Zeit, Status)
    js/ui/           Bildschirme und Dialoge
  test/              Unit- und Integrationstests (node:test)
  e2e/               Tests im echten Browser (Playwright)
  tools/             Hilfsskripte
```

```bash
npm test            # Protokoll, Messerkennung, Server, Export
npm run test:e2e    # kompletter Ablauf im Browser (benötigt Playwright: npm install --no-save playwright;
                    # ohne Playwright werden diese Tests übersprungen, nicht bestanden)
```

### Bluetooth-Protokoll: Quellen

Testo veröffentlicht das Protokoll nicht. Die Umsetzung in `public/js/ble/testo-protokoll.js` beruht
ausschliesslich auf öffentlich dokumentierten Beobachtungen an anderen testo-Geräten:

- testo 549i: <https://github.com/AndyZap/AcaiaLoggerWin10>
- testo 405i: <https://github.com/jaxer/ha-testo-405i> (`docs/protocol.md`)
- testo 558s: <https://github.com/damtro/manifold-558s-ble>

Alle drei zeigen dasselbe Schema: Dienst `FFF0`, Schreiben auf `FFF1`, Benachrichtigungen auf `FFF2`,
Rahmen mit CRC-16/MODBUS, drei Startbefehle, danach Meldungen mit Name und Wert. Es wurde keine
Hersteller-Software dekompiliert.

Testo bietet für einige Geräte (testo 104-IR BT, Saveris-Multifunktionsgriff) eine **offizielle
Schnittstelle für autorisierte Integratoren** an, die mit einem Schlüssel freigeschaltet wird:
<https://developers.testo.dev/gatt-integration/introduction/>. Ob es sie für den 270 BT gibt, ist
dort nicht dokumentiert – eine Anfrage bei Testo lohnt sich, falls ein offiziell unterstützter Weg
gewünscht ist. Die Diagnose der App zeigt an, ob das Gerät diese Schnittstelle anbietet.

Weitere Grundlagen: Bedienungsanleitung testo 270 BT (Auto-Hold, Messbereich 40–200 °C, 0–40 % TPM,
Kopplung) und die Angaben von Testo zum EU Data Act («Single measurement»).
