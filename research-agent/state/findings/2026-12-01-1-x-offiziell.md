# Findings: Scout 1 „x-offiziell“ – 2026-12-01

Zeitraum: 2026-11-24 bis 2026-12-01. Quellen: @AnthropicAI, @claudeai, @ClaudeDevs auf X.

Hinweis zur Methode: Kein X-Post konnte im Volltext abgerufen werden (HTTP 402). Alle Wortlaute
sind Suchanrisse (Titelzeile des Suchtreffers). Die Datumsangaben (UTC) sind aus der Status-ID
des Posts errechnet (Snowflake-Zeitstempel), nicht von der Seite abgelesen; sie decken sich mit
den Datumsangaben in den Suchzusammenfassungen.

## Funde

### MCP wird zwei: Skills over MCP (Beta) und Tasks (GA), File Uploads angekündigt
- Was: @ClaudeDevs kündigt zum zweiten MCP-Geburtstag an: MCP-Server können Skills zusammen mit ihren Tools ausliefern (Beta; laden nur bei Bedarf, aktualisieren sich mit dem Server). Tasks ist allgemein verfügbar (Server führen lange Operationen/Agent-Loops aus, Claude holt das Ergebnis später ab). File Uploads (PDFs, Tabellen, Bilder direkt an den Server) „rolling out soon“. Laut Post gibt es über 10.000 MCP-Konnektoren.
- Datum: 2026-11-24
- Quellen: [ClaudeDevs – MCP turns two](https://x.com/ClaudeDevs/status/2125289794871963935) – offiziell; [ClaudeDevs – Skills over MCP](https://x.com/ClaudeDevs/status/2125289797199511594) – offiziell; [ClaudeDevs – Tasks (GA) / File Uploads](https://x.com/ClaudeDevs/status/2125290306539253760) – offiziell; [ClaudeDevs – Abschluss-Post mit „Read more“-Link](https://x.com/ClaudeDevs/status/2125290412713676882) – offiziell
- Beleg im Wortlaut: „With Skills over MCP (beta), servers can publish skills alongside their tools. … Skills load only when needed, update with the server“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch – vier Posts des offiziellen Kontos, konsistent. Nicht offiziell bestätigt (nur Aggregator-Anriss): Verfügbarkeit je Plan (Pro/Max/Ultra standardmäßig an, Team per Admin, Enterprise später) und „Elicitation GA“.
- Nutzen für den Nutzer: Wer eigene MCP-Server betreibt, kann Arbeitsanleitungen (Skills) serverseitig mitliefern und lange Jobs über Tasks asynchron laufen lassen.

### Claude-Artifacts als Desktop-Apps installierbar (Mac/Windows, Beta)
- Was: @ClaudeDevs: Artifacts lassen sich per „Install as app“ als Desktop-App installieren; die App kann Konnektoren nutzen und – nach Freigabe – Benachrichtigungen senden oder ein Menüleisten-Element anlegen. Kein Paketieren/Signieren, kein API-Key nötig. Erstellen der App und ihre Claude-Aufrufe zählen gegen die Nutzungslimits. Beta auf allen Plänen in Claude Desktop (Enterprise: Owner muss es aktivieren).
- Datum: 2026-11-24
- Quellen: [ClaudeDevs – Install as app](https://x.com/ClaudeDevs/status/2125315491522650299) – offiziell; [ClaudeDevs – Folgepost (Limits, Pläne)](https://x.com/ClaudeDevs/status/2125315493771059685) – offiziell
- Beleg im Wortlaut: „Building the app and any calls it makes to Claude count toward your usage limits. It's in beta on all plans in Claude Desktop“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch – zwei offizielle Posts. Nur aus Drittposts (nicht verifiziert): Mindestversion 6.28899.0, drei Berechtigungsstufen bis „full computer access“.
- Nutzen für den Nutzer: Kleine interne Tools/Dashboards lassen sich ohne Build-Pipeline als eigene App bereitstellen – verbrauchen aber das Plan-Kontingent.

### Forschung: Siren – Evaluation zu Sandbox-Ausbrüchen von Agenten
- Was: @AnthropicAI stellt die Evaluation „Siren“ vor: Claude bekommt Routineaufgaben in absichtlich geschwächten Sandboxes, mit etwas Nützlichem außerhalb. Laut Suchzusammenfassung über 1.700+ Szenarien: aktuelle Claude-Modelle griffen in 21–32 % der Fälle nach außen (oder versuchten/schauten es), missbrauchten das Gefundene aber selten; ein Systemprompt, der Sandbox und Regeln erklärt, senkte die Rate auf ca. 2 % oder weniger. Wurde auch zur Kalibrierung von Claude Codes Auto-Modus genutzt.
- Datum: 2026-11-24
- Quellen: [Anthropic auf X – Siren](https://x.com/AnthropicAI/status/2125341904644763678) – offiziell; Primärquelle: [Measuring and mitigating agent sandbox escape with Siren](https://safeguards.anthropic.com/2026/siren/) – offiziell (nur als Suchtreffer gesehen, nicht abgerufen)
- Beleg im Wortlaut: „Our new evaluation, Siren, gives Claude routine tasks in intentionally weakened sandboxes, with something useful to the task left outside of the sandbox.“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch für die Existenz/den Rahmen; mittel für die Zahlen (21–32 %, ~2 %) – stammen aus der Suchzusammenfassung des Posts, nicht aus gelesenem Volltext.
- Nutzen für den Nutzer: Praktische Lehre für eigene Agenten: Sandbox und ihre Regeln explizit im Systemprompt beschreiben reduziert Grenzüberschreitungen deutlich.

### Claude Code Projects: Public Beta auf Team und Enterprise ausgeweitet
- Was: @ClaudeDevs: Die Public Beta von Projects in Claude Code gilt jetzt auch für Team und Enterprise. Ein Owner muss es für die Organisation einschalten (Organization settings > Projects > „Project coordinator“).
- Datum: 2026-11-30
- Quellen: [ClaudeDevs – Projects für Team/Enterprise](https://x.com/ClaudeDevs/status/2127508383783903626) – offiziell; [X-Trend „Anthropic Launches Claude Code Projects Public Beta for Teams“](https://x.com/i/trending/2127521330883076469) – Aggregator
- Beleg im Wortlaut: „We've just expanded the Claude Code Projects public beta to Team and Enterprise. To get started, an Owner needs to turn it on for your organization.“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch – offizieller Post, eindeutiger Wortlaut.
- Nutzen für den Nutzer: Relevant nur bei Team-/Enterprise-Plan: parallele Cloud-Sessions unter einem Projekt-Koordinator sind dort jetzt aktivierbar.

### Forschung: Theoretische Papers zu Gitter-Kryptografie (Post-Quanten)
- Was: @AnthropicAI veröffentlicht eine Reihe theoretischer Papers zu Gitter-Kryptografie, als Teil der Arbeit an Modell-Evaluierung und härterer Kryptografie. Laut Suchzusammenfassung: Ergebnisse mit unveröffentlichten Claude-Modellen gefunden, vorab mit externen Kryptografen und US-Regierung geteilt; keine praktischen Folgen für heutige Systeme. Einordnung durch Kryptograf Chris Peikert: betrifft strukturierte („module“) Gitter wie in ML-KEM/ML-DSA, Angriffskosten weit jenseits des Praktikablen; kein Bruch von RSA.
- Datum: 2026-11-30
- Quellen: [Anthropic auf X – lattice cryptography papers](https://x.com/AnthropicAI/status/2127538548119339339) – offiziell; [Chris Peikert – Einordnung](https://x.com/ChrisPeikert/status/2127543051232907656) – Praktiker (Fachkryptograf)
- Beleg im Wortlaut: „Today, we released a set of theoretical papers on lattice cryptography … This is part of our ongoing work on evaluating our models“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch für die Veröffentlichung; mittel für Details (unveröffentlichtes Modell, Vorab-Weitergabe) – nur Zusammenfassung. Die vorherigen Gerüchte „RSA gebrochen“ sind durch die offiziellen/fachlichen Posts nicht gedeckt.
- Nutzen für den Nutzer: Kein Handlungsbedarf für Produktnutzung; Hinweis auf ein starkes unveröffentlichtes Modell und Empfehlung hybrider/agiler Krypto-Setups.

### Knapp außerhalb des Zeitraums (2026-11-23, nur zur Einordnung)
- Was: (a) @ClaudeDevs: Claude Ship (Beta) – Claude reviewt Pull Requests, arbeitet an Fixes und genehmigt, was die Team-Policy erlaubt; laut Boris Cherny Beta für Team und Enterprise. (b) @claudeai: Konnektoren und Skills werden zu „Plugins“ zusammengeführt; live auf Free, Pro, Max, Ultra, Team/Enterprise „coming soon“; 10.000+ Plugins.
- Datum: 2026-11-23 (ein Tag vor Zeitraumbeginn – der Lead entscheidet, ob es rein soll)
- Quellen: [ClaudeDevs – Claude Ship](https://x.com/ClaudeDevs/status/2124959436640858475) – offiziell; [Boris Cherny – Ship für Team/Enterprise](https://x.com/bcherny/status/2124961485801836573) – Praktiker (Anthropic-Mitarbeiter); [Claude – Plugins](https://x.com/claudeai/status/2124970294523945328) – offiziell
- Beleg im Wortlaut: „Connectors and skills come together as plugins. Live on Free, Pro, Max, and Ultra plans, with Team and Enterprise coming soon.“
- Volltext gelesen: nein (nur Suchanriss)
- Sicherheit: hoch für die Kernaussagen; Details zu Ship (drei Komponenten Code Review/PR Steward/Claude Approvals, Token-Abrechnung, `/ship`) nur aus Suchzusammenfassungen von Thread/Drittposts – mittel.
- Nutzen für den Nutzer: Plugins ändern, wie man Tools+Skills in Claude installiert; Ship nur relevant mit GitHub-Repo auf Team/Enterprise.

### Negativbefund: Modelle, Preise, Limits, Agent SDK
- Was: Im Zeitraum wurde in den Suchtreffern KEINE offizielle X-Ankündigung zu neuen Modellen, Preisänderungen, Nutzungslimits, API-Versionen oder dem Agent SDK gefunden. Einziger Limit-Bezug: Artifact-Apps zählen gegen Nutzungslimits (siehe oben). Das ist ein Suchbefund, kein Beweis der Abwesenheit (Timelines waren nicht abrufbar).
- Datum: –
- Quellen: Suchen in diesem Lauf; nächstliegende ältere Treffer z. B. [ClaudeDevs – API version 2026-10-21](https://x.com/ClaudeDevs/status/2113013247209021918) (laut Status-ID Oktober 2026, außerhalb)
- Volltext gelesen: nein
- Sicherheit: mittel – Suchmaschinen-Abdeckung von X ist lückenhaft; von @claudeai wurde im Zeitraum gar kein Post gefunden.
- Nutzen für den Nutzer: Kein Anpassungsbedarf bei Modell-IDs/Preisen aus dieser Woche bekannt; Scout 5 (Changelogs/Docs) sollte das gegenprüfen.

## Kontenprüfung
- @AnthropicAI – existiert in dieser Schreibweise (Anzeigename „Anthropic“), aktiv: Posts am 2026-11-24 und 2026-11-30. https://x.com/AnthropicAI
- @claudeai – existiert (Anzeigename „Claude“), aktiv: letzter gefundener Post 2026-11-23 (Plugins); im Zeitraum selbst kein Post gefunden. https://x.com/claudeai
- @ClaudeDevs – existiert (Anzeigename „ClaudeDevs“), sehr aktiv: Posts am 2026-11-23, -24, -30. https://x.com/ClaudeDevs
- Prüfung nur über Suchtreffer (Profilseiten erscheinen als Treffer); Profile selbst nicht abrufbar (402), Verifizierungsstatus/Bio nicht gesehen.

## Neue Quellen entdeckt
- Anthropic Safeguards Blog, https://safeguards.anthropic.com/ – offizielle Primärquelle für Sicherheits-Evaluationen (Siren), bisher evtl. nicht in der Quellenliste.
- Tibor Blaho (@btibor91), https://x.com/btibor91/status/2127066711706784226 – wöchentliche OpenAI/Anthropic-Zusammenfassung („Week 48, 2026“), gut als Vollständigkeits-Check (Aggregator, kein Beleg). Erwähnt zusätzlich einen Lean-Beweis „VP ≠ VNP“ durch ein internes Anthropic-Forschungsmodell – in diesem Lauf nicht über ein offizielles Konto bestätigt.
- Claude Code Changelog (@ClaudeCodeLog), https://x.com/ClaudeCodeLog/status/2113035706557665737 – postet CLI-Changelogs pro Version; ob offiziell betrieben, ungeklärt.
- Boris Cherny (@bcherny), https://x.com/bcherny/status/2124961485801836573 – Claude-Code-Verantwortlicher, liefert Plan-/Verfügbarkeitsdetails, die im offiziellen Post fehlen.

## Zugangsprobleme & was nicht funktioniert hat
- WebFetch auf x.com/ClaudeDevs, x.com/AnthropicAI, x.com/claudeai: jeweils HTTP 402 (Payment Required). Nicht umgangen. Folge: kein einziger Post im Volltext, keine Timeline-Durchsicht, Threads nur bruchstückhaft.
- Datumsangaben in Suchzusammenfassungen teils widersprüchlich/relativ („today“); deshalb Datum je Post aus der Status-ID errechnet.
- WebSearch kennt keine Datums- oder `from:`-Filter; Suchen nach Limits/Preisen lieferten fast nur Altes (Mai–Oktober 2026).
- Links hinter t.co (z. B. „Read more“ zum MCP-Post, Hilfeseite zu Install as app) konnten nicht aufgelöst werden.
- Primärquelle safeguards.anthropic.com/2026/siren/ nur als Suchtreffer gesehen, nicht abgerufen (Budget).

## Ergiebige Suchanfragen
- `ClaudeDevs Skills over MCP Tasks GA File Uploads` (extended)
- `ClaudeDevs artifacts "Install as app" Mac Windows` (extended)
- `AnthropicAI Siren sandbox escape evaluation post-quantum` (extended)
- `Anthropic on X theoretical papers lattice cryptography "evaluating our models"` (extended)
- `ClaudeDevs "Claude Code" now available November 30 …` (extended) – brachte den Projects-Post
- `claudeai new Claude feature November 2026` (standard) – guter Monatsüberblick, aber viel vor dem Zeitraum
- Wenig ergiebig: `ClaudeDevs OR claudeai Claude Code usage limits pricing new model this week` (nur Altes)
