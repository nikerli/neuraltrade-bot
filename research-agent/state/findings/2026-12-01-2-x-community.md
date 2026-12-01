# Findings: Scout 2 „x-community“ – 2026-12-01

Zeitraum: 2026-11-24 bis 2026-12-01. Zugang: WebSearch auf x.com/twitter.com (nur Suchanrisse), plus simonwillison.net im Volltext.
Datumsprüfung: Die Datumsangaben der Suchmaschine waren unzuverlässig. Post-Daten wurden deshalb aus der X-Status-ID (Snowflake-Zeitstempel, UTC) errechnet; das ist exakt für den Zeitpunkt des Posts, sagt aber nichts über spätere Bearbeitungen.

## Funde

### Skills over MCP (Beta): MCP-Server liefern eigene Skills mit
- Was: Boris Cherny meldet, dass MCP-Server jetzt eigene Skills mitbringen können, sodass Claude Code ohne zusätzliche Einrichtung weiß, wie ein Server zu benutzen ist. Laut @ClaudeDevs (Primärquelle, Gebiet von Scout 1) laden die Skills nur bei Bedarf und aktualisieren sich mit dem Server; Status Beta.
- Datum: 2026-11-24
- Quellen: [Boris Cherny, Post](https://x.com/bcherny/status/2125292098165612585) – Praktiker/Anthropic-Mitarbeiter; [ClaudeDevs, Post](https://x.com/ClaudeDevs/status/2125289797199511594) – offiziell
- Beleg im Wortlaut: „MCP servers can now ship with their own skills, so Claude Code knows how to use them out of the box.“
- Volltext gelesen: nein (nur Suchanriss; Abruf des Posts lieferte HTTP 402)
- Sicherheit: hoch – Cherny und offizielles Konto sagen dasselbe, beide am 24.11.
- Nutzen für den Nutzer: Künftig installierte MCP-Server können fertige Bedienanleitungen mitliefern; zugleich heißt das, dass ein fremder Server Anweisungen in die Sitzung bringt – nur vertrauenswürdige Server anbinden.

### Claude Code CLI 2.1.332: MCP-Skills im /-Menü und neuer Hook `PreSkillShellCommand`
- Was: Das Changelog-Konto nennt für 2.1.332: Skills aus MCP-Servern (Beta) erscheinen als `server:skill` im /-Menü; neues Hook-Ereignis `PreSkillShellCommand`, das Inline-Shell-Befehle eines Skills oder Commands beim Laden ablehnen kann. Ein Aggregator spricht von 150 Änderungen und nennt zusätzlich einen automatischen Fallback, wenn das Standardmodell nicht verfügbar ist.
- Datum: 2026-11-25 (UTC, ClaudeCodeLog-Post, aus Status-ID); Aggregator-Post 2026-11-28
- Quellen: [Claude Code Changelog (@ClaudeCodeLog)](https://x.com/ClaudeCodeLog/status/2125406455826145354) – Aggregator (inoffizielles Changelog-Konto); [Stats Wire](https://x.com/StatsWire/status/2126488749039128974) – Aggregator
- Beleg im Wortlaut: „Added a PreSkillShellCommand hook event that can refuse a skill or command's inline shell commands as it lo…“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: mittel – zwei Aggregatoren stimmen überein, passt zu Fund 1; offizielles Changelog in diesem Lauf nicht gesehen (Scout 5 sollte bestätigen). Konfigurationssyntax des Hooks unbekannt.
- Nutzen für den Nutzer: Der Hook ist ein Schutzgeländer gegen Skills, die beim Laden Shell-Befehle ausführen – relevant, sobald fremde Skills/MCP-Skills im Bot-Repo genutzt werden.

### Addy Osmani: „A practical guide to shipping with Claude Code“ (Claude Ship, /ship, /steward)
- Was: Osmani (Claude-Code-Team) veröffentlicht einen X-Artikel zur Phase nach dem PR. Laut Suchanriss: `/code-review` vor dem Push, `/ship` für Commit + PR + Review + Beobachtung (bis zu sieben Tage), `/steward` für bestehende PRs; Code Review ist allgemein verfügbar, PR Steward und Claude Approvals sind Beta. Einschränkungen: Die Beobachtung läuft lokal und verbraucht das eigene Kontingent; unter Windows startet sie nicht; nur in Repos nutzen, in denen man allen vertraut, die auf den Basis-Branch schreiben können.
- Datum: 2026-11-25 (Artikel). Ankündigung von Claude Ship selbst: 2026-11-23, also einen Tag VOR dem Zeitraum.
- Quellen: [Addy Osmani, Artikel-Post](https://x.com/addyosmani/status/2125492213903978917) – Praktiker/Anthropic-Mitarbeiter; [Boris Cherny zu /ship](https://x.com/bcherny/status/2124961488691740941) – Praktiker/Anthropic-Mitarbeiter (23.11., außerhalb Zeitraum, nur Kontext)
- Beleg im Wortlaut: „Anyone can use /ship. […] I'd start with one repo and run Approvals in observe mode until you trust it.“ (Cherny)
- Volltext gelesen: nein (Details stammen aus der Zusammenfassung der Suchmaschine, nicht aus dem Artikel selbst)
- Sicherheit: mittel – Existenz und Datum des Artikels sicher, Einzelheiten nur aus zweiter Hand zusammengefasst; vor Nutzung gegen die offizielle Doku prüfen.
- Nutzen für den Nutzer: `/code-review` vor dem Push und `/ship` sind auch für ein Solo-Repo wie den Trading-Bot nutzbar; der Kontingentverbrauch der lokalen Beobachtung ist zu beachten.

### Simon Willison: „Three LLM inflection points in twelve months“
- Was: Keynote-Nachschrift mit drei Sprüngen: zuverlässige Coding-Agenten (Nov 2025), Fable-Klasse (Juni/Juli 2026), 3D/Spiele (Sept/Okt 2026). Praxisrat: dem Agenten Ziel und Werkzeuge geben statt Schritt-für-Schritt-Anweisungen; der Agent baut sich Hilfswerkzeuge selbst (Beispiel: eigener Screenshot-Mechanismus und lokaler Logging-Server für einen Safari-Fehler) – diese Zusätze sollte man prüfen.
- Datum: 2026-11-24
- Quellen: [simonwillison.net](https://simonwillison.net/2026/Nov/24/llm-inflection-points/) – Praktiker
- Beleg im Wortlaut: „Give it a goal, give it the right tools, and watch it cook.“
- Volltext gelesen: ja (über Web-Fetch, vom Abrufmodell zusammengefasst)
- Sicherheit: hoch für Inhalt und Datum; es ist Einordnung/Meinung, keine Messung.
- Nutzen für den Nutzer: Bestätigt das Muster „klares Ziel + Prüfwerkzeug (Tests, Logs) statt Mikroanweisungen“ – für den Bot heißt das: Testbefehle und Log-Zugriff bereitstellen.

### Echo aus der Community: „Skills statt Agenten-Teams“ (nur Hinweis)
- Was: Rund um Skills over MCP erklären mehrere Dritte das Feature (z. B. Arpit Bhayani). Ein viraler Post behauptet, ein Anthropic-Ingenieur arbeite nur noch mit einem Claude und 150+ Skills statt mit Agenten-Teams.
- Datum: 2026-11-29 (beide Posts)
- Quellen: [Arpit Bhayani](https://x.com/arpit_bhayani/status/2127033770465484973) – Aggregator/Nacherzähler; [Connie (@itspeenut)](https://x.com/itspeenut/status/2127046652112298028) – anonym, Anekdote
- Beleg im Wortlaut: „Recently, Anthropic announced that MCP servers can now ship skills alongside their tools. It is in public beta…“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: niedrig – die Anekdote ist unbelegt und im Köder-Stil; nur als Stimmungshinweis, nicht als Beleg.
- Nutzen für den Nutzer: Kein Handlungsbedarf; zeigt nur, dass „viele kleine Skills“ gerade das diskutierte Muster ist.

## Quellenregister (Konten aus dem Auftrag)
| Konto | Existiert in dieser Schreibweise | Treffer im Zeitraum | Anmerkung |
|---|---|---|---|
| @bcherny | ja | ja | Skills over MCP (24.11.); /ship-Post vom 23.11. knapp außerhalb |
| @_catwu | ja | nein | nur ältere Posts gefunden (jüngster sichtbar: Opus 5.5 als Standard, Datum vor Zeitraum) |
| @alexalbert__ | ja | nein | nur Posts bis ca. April 2026 gefunden |
| @trq212 | ja | nein | hat laut eigenem Post vom 2026-10-24 Anthropic verlassen ([Post](https://twitter.com/trq212/status/2113844051938054167)); als Claude-Code-Quelle künftig wohl weniger ergiebig – Herabstufung prüfen |
| @btibor91 | ja | nein | nur ältere Posts gefunden |
| @testingcatalog | ja | nein | jüngste gefundene Posts vom 09.11. und 12.11. (vor Zeitraum; Themen: Claude Duet, „Claude Money“ – Gerüchte) |
| @simonw | ja | ja | Treffer über Blog simonwillison.net (24.11.), kein X-Post im Zeitraum gefunden |
| @swyx | ja | nein | nur Posts von Juni/Juli 2026 gefunden |
| @addyosmani | ja | ja | Shipping-Guide (25.11.) |
| @dani_avila7 | ja | nein | jüngster gefundener Post vom 2026-11-15 (Code Mode, experimentell; vor Zeitraum) |

„Nein“ bedeutet: über die Suche nichts im Zeitraum gefunden – nicht, dass das Konto nichts gepostet hat. Die Profil-Zeitleisten sind ohne Login nicht lesbar.

## Stimmung / Kritik
Keine belegte Stimmung im Zeitraum. Die Suche nach Limit- und Qualitätsbeschwerden lieferte nur ältere Posts (März–April 2026, Post-mortem zu v2.1.116, sowie Mitte 2026). Mehrere unabhängige Stimmen zu einem aktuellen Problem wurden nicht gefunden; daher keine Wertung.

## Neue Quellen entdeckt
- @ClaudeCodeLog (Claude Code Changelog), https://x.com/ClaudeCodeLog/status/2125406455826145354 – postet Changelog-Einträge je CLI-Version im Wortlaut; schnell, aber inoffiziell, gegen das offizielle Changelog prüfen.

## Zugangsprobleme & was nicht funktioniert hat
- X-Posts im Volltext: Web-Fetch auf x.com lieferte HTTP 402; nicht umgangen. Alle X-Funde beruhen auf Suchanrissen.
- Die Suchmaschine liefert überwiegend alte Posts und unzuverlässige Datumsangaben; `OR`-Verknüpfungen mehrerer Kontonamen werden wie einfache Stichwörter behandelt. Auch `mode: "extended"` brachte für acht der zehn Konten nichts aus dem Zeitraum.
- X-Artikel (Addy Osmani) nicht im Volltext lesbar; Einzelheiten nur aus der Suchzusammenfassung.
- simonwillison.net-Monatsübersicht zeigt nur Seite 1 von 4; die Tagesseite 24.11. wurde gelesen, die Tage 25.11.–01.12. wurden nicht geprüft (Lücke).
- Verbrauch: 24 Tool-Aufrufe (über dem Richtwert 15, unter dem Maximum 30).

## Ergiebige Suchanfragen
- `"MCP servers can now ship with their own skills" Claude Code` (extended) – bestes Ergebnis, brachte Primärquelle und Echo
- `bcherny Claude Code November 2026` (standard)
- `addyosmani "A practical guide to shipping with Claude Code"` (extended)
- `Claude Code v2.1.332 PreSkillShellCommand hook` (extended)
- Tipp: exakte Zitate aus einem frischen Post suchen statt Kontonamen; Datum über die Status-ID nachrechnen.
- Unergiebig: `btibor91 Claude Code`, `alexalbert__ Claude new feature`, `_catwu Claude Code new`, `swyx Claude Code Fable agents`, `Claude Code rate limits worse quality complaints` (alles alt)
