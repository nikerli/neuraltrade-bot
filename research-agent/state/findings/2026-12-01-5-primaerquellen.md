# Findings: 5-primaerquellen – 2026-12-01

Zeitraum: 2026-11-24 bis 2026-12-01. Zeitstempel geprüft: 1795478400 = 2026-11-24 00:00 UTC (korrekt).

**Stand je Quelle (neuester Eintrag):**
| Quelle | Neuester Eintrag | Einträge im Zeitraum |
|---|---|---|
| anthropic.com/news | 2026-11-20 (IPO-Abschluss) | keiner mit Titel (nur ein leeres Datumsetikett „December 1, 2026“ ohne Titel/Link) |
| anthropic.com/engineering | 2026-11-25 | 1 |
| Claude-Code-Changelog / GitHub-Releases | v2.1.333 (30. Nov) | 2 (v2.1.332, v2.1.333) |
| platform.claude.com Release Notes | 2026-12-01 | 2 Tage (30.11., 01.12.) |
| support.claude.com Release Notes (Apps) | 2026-12-01 | 3 Tage (24.11., 30.11., 01.12.) |
| Hacker News (Algolia) | laufend | sehr aktive Woche |

Kurzfazit: Kein neues Modell und keine Preisänderung in den offiziellen Quellen. Offiziell belegt sind: Abschaltung Sonnet 4.5 auf der API, Ende des Fast Mode für Opus 4.8, zwei Claude-Code-Versionen, mehrere App-Neuerungen. Die großen HN-Themen (Sabotage-Vorwürfe bei ML-Aufgaben, Gitter-Kryptografie-Ergebnis, „Pause“ von Modell-Releases, Opus 5.6) haben in den von mir gelesenen offiziellen Quellen **keine** Entsprechung.

## Funde

### Claude Sonnet 4.5 auf der Claude API abgeschaltet
- Was: Sonnet 4.5 (`claude-sonnet-4-5-20250929` und `claude-sonnet-4-5`) ist auf der Claude API stillgelegt; alle Anfragen liefern jetzt einen Fehler. Empfohlen wird der Umstieg auf Claude Sonnet 5.5. Andere Plattformen können abweichende Termine haben.
- Datum: 2026-11-30
- Quellen: [Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview) – offiziell
- Beleg im Wortlaut: „We've retired the Claude Sonnet 4.5 model (…) on the Claude API. All requests to this model on the Claude API will now return an error.“
- Volltext gelesen: ja (Seite bis Zeichen 100000; der Zeitraum liegt vollständig darin)
- Sicherheit: hoch – offizielle Release Notes
- Nutzen für den Nutzer: Jeder Code/Bot, der noch `claude-sonnet-4-5` als Modell-ID fest eingetragen hat, bricht seit dem 30.11. – prüfen und umstellen.

### Fast Mode für Claude Opus 4.8 entfernt
- Was: Anfragen an `claude-opus-4-8` mit `speed: "fast"` liefern jetzt einen Fehler; das Modell selbst bleibt verfügbar. Wer Fast Mode weiter will, muss auf Opus 5.5 wechseln. Betrifft auch Managed Agents (Agenten mit `speed: "fast"` müssen aktualisiert werden) und Fallback-Konfigurationen.
- Datum: 2026-11-30
- Quellen: [Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview) – offiziell
- Beleg im Wortlaut: „We've removed fast mode for Claude Opus 4.8. Requests to `claude-opus-4-8` with `speed: "fast"` now return an error.“
- Volltext gelesen: ja
- Sicherheit: hoch – offizielle Release Notes
- Nutzen für den Nutzer: `speed`-Parameter bei Opus 4.8 entfernen oder Modell wechseln, sonst Fehler.

### Claude Managed Agents als Beta auf Amazon Bedrock
- Was: Managed Agents sind in Beta auf Amazon Bedrock gestartet; AWS betreibt und berechnet den Dienst, Zugriff über AWS IAM.
- Datum: 2026-12-01
- Quellen: [Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview) – offiziell
- Beleg im Wortlaut: „We've launched Claude Managed Agents in beta on Amazon Bedrock. AWS operates it and bills your usage, and AWS IAM controls access.“
- Volltext gelesen: ja
- Sicherheit: hoch – offizielle Release Notes
- Nutzen für den Nutzer: Nur relevant, falls Agenten über AWS statt direkt bei Anthropic laufen sollen.

### Weitere Plattform-Einträge (Enterprise, 30.11.) und Kontext knapp vor dem Zeitraum
- Was: Am 30.11. decken Enterprise Analytics API (`GET /v1/organizations/analytics/projects`) und Compliance API die „new projects experience“ (Beta, Enterprise) ab. Knapp VOR dem Zeitraum (23.11., nur als Kontext): Deprecation von Claude Opus 4.5 mit Abschaltung auf der API am 22. Januar 2027; Start von „Enterprise Frontier Safeguards“ (Beta). Am 17.11.: „Linked billing“ (Beta).
- Datum: 2026-11-30 (Kontext: 2026-11-23, 2026-11-17 – außerhalb des Zeitraums)
- Quellen: [Claude Platform Release Notes](https://platform.claude.com/docs/en/release-notes/overview) – offiziell
- Beleg im Wortlaut: „We announced the deprecation of the Claude Opus 4.5 model (…), with retirement on the Claude API scheduled for January 22, 2027.“
- Volltext gelesen: ja
- Sicherheit: hoch – offizielle Release Notes
- Nutzen für den Nutzer: Opus-4.5-Modell-IDs bis 22.01.2027 ablösen; der Rest ist nur für Enterprise-Admins relevant.

### Claude Code v2.1.332
- Was: Wichtigste Neuerungen: Skills aus MCP-Servern (Beta, erscheinen als `server:skill` im `/`-Menü); neues Hook-Ereignis `PreSkillShellCommand`, das Inline-Shell-Befehle eines Skills/Befehls beim Laden ablehnen kann; „Always deliver“ für gehaltene Nachrichten anderer Sitzungen; Anzeige der Cyber-Verification-Program-Stufe im Startkopf. Dazu viele Korrekturen (Hänger bei Kompaktierung, „Prompt is too long“ nach fehlgeschlagener Auto-Kompaktierung, SSE-MCP-Server nach Verbindungsabbruch, CLAUDE.md doppelt gesendet in Worktrees, Modell-Alias-Auflösung auf Bedrock/Foundry, Code-Mode-Fehler).
- Datum: 2026-11-25 (GitHub-Releases zeigt „25 Nov, 01:32“; Jahr und Zeitzone auf der Seite nicht angegeben)
- Quellen: [CHANGELOG.md (raw)](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md) – offiziell; [GitHub Releases](https://github.com/anthropics/claude-code/releases) – offiziell
- Beleg im Wortlaut: „Added skills from MCP servers (beta). They show as `server:skill` in the `/` menu; other skills keep their names“
- Volltext gelesen: ja (Abschnitt 2.1.332 vollständig, 152 Zeilen)
- Sicherheit: hoch für Inhalt; mittel für das Datum (Jahr nicht explizit auf der Seite, aus Reihenfolge erschlossen)
- Nutzen für den Nutzer: MCP-Skills und der neue Hook sind die einzigen echten Funktionsneuerungen; der Rest sind Stabilitätskorrekturen, ein Update lohnt sich.

### Claude Code v2.1.333 (aktuell „Latest“)
- Was: Sehr großes Release (zusammen mit 2.1.332 418 Listeneinträge). Für Anwender: `/code-review` folgt jetzt einer `REVIEW.md` im Repo-Wurzelverzeichnis des Default-Branches; Claude kann einen einzelnen laufenden Workflow-Agenten stoppen; „Built-in“-Reiter in `/plugin`; Gateway meldet `spend_limit_reached` im 429. Der größte Block betrifft die Schnittstelle für „Mods“ (Plugins, die die Oberfläche/das Verhalten ändern): u. a. `$.model.stream`, `$.http.stream`, `$.session.load`, `$.fs.remove/rename/copy`, `ui.key`-Ereignis, eigene OpenTelemetry-Datensätze. Viele Korrekturen zu Hängern (langsames `git status`, Token-Zählung, HTTP-MCP ohne GET-Stream), Speicher-/CPU-Verbrauch unter Linux, verlorene `claude -p`-Ausgabe, Endlosschleife bei `asyncRewake`-Hooks (jetzt Stopp nach 8 Wecken in Folge).
- Datum: 2026-11-30 (GitHub-Releases zeigt „30 Nov, 22:30“; Jahr/Zeitzone nicht angegeben)
- Quellen: [CHANGELOG.md (raw)](https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md) – offiziell; [GitHub Releases](https://github.com/anthropics/claude-code/releases) – offiziell
- Beleg im Wortlaut: „Added REVIEW.md support to `/code-review`: local reviews now follow the root REVIEW.md on your repository's default branch“
- Volltext gelesen: teilweise (Abschnitt 2.1.333 hat 270 Zeilen; die ersten ca. 150 gelesen, Rest nicht)
- Sicherheit: hoch für die genannten Punkte; mittel für Vollständigkeit und Datum
- Nutzen für den Nutzer: `REVIEW.md` ist ein einfacher Weg, eigene Review-Regeln projektweit festzulegen; Hänger-Korrekturen sind für lange/Hintergrund-Sitzungen relevant.
- Hinweis: Davor lagen v2.1.331 (23. Nov) und v2.1.330 (20. Nov) – außerhalb des Zeitraums. Im Zeitraum also nur zwei Releases, deutlich weniger als in der Vorwoche (6 Releases zwischen 16. und 23. Nov).

### Claude-Apps: Release Notes 24.11.–01.12.
- Was: 24.11.: „Monthly recap is out of beta“ (Free, Pro, Max, Ultra; kann jetzt Claude-Code-Sitzungen und Cloud-Cowork-Aufgaben enthalten); „Install artifacts as apps (beta)“ (Artefakte als eigene App auf Mac/Windows); „Send files to connected apps and save files from them (beta)“. 30.11.: „Projects (beta) for Team and Enterprise plans“ (neue Projekte-Version; berechtigte Team-Organisationen werden am 9. Dezember standardmäßig umgestellt, sofern ein Owner es nicht abschaltet). 01.12.: „Claude for Apple Watch“ (Sprachgespräche, alle Pläne); „Time spent in your monthly recap“.
- Datum: 2026-11-24, 2026-11-30, 2026-12-01
- Quellen: [Claude Release Notes (Support)](https://support.claude.com/en/articles/12138966-release-notes) – offiziell
- Beleg im Wortlaut: Titel wörtlich wie oben in Anführungszeichen; Beschreibungstexte lagen mir nur als Zusammenfassung des Abruf-Werkzeugs vor, nicht im Wortlaut.
- Volltext gelesen: nein (nur werkzeugseitige Zusammenfassung der Seite, Titel wörtlich)
- Sicherheit: mittel-hoch – offizielle Seite, aber Details paraphrasiert
- Nutzen für den Nutzer: „Artefakte als App installieren“ und Dateiaustausch mit verbundenen Apps sind für den Alltag am interessantesten; keine Änderung an Preisen oder Limits gesehen.

### Anthropic Engineering: „Migrating our Messages API to Rust“
- Was: Einziger Engineering-Beitrag im Zeitraum. Nur Titel und Datum aus der Übersichtsseite gesehen, Inhalt nicht gelesen.
- Datum: 2026-11-25
- Quellen: [Anthropic Engineering (Übersicht)](https://www.anthropic.com/engineering) – offiziell; Pfad laut Seite `/research/migrating-api-to-rust` (nicht selbst aufgerufen)
- Beleg im Wortlaut: „Migrating our Messages API to Rust“
- Volltext gelesen: nein (nur Übersicht)
- Sicherheit: mittel – Titel/Datum offiziell, Inhalt unbekannt
- Nutzen für den Nutzer: Hintergrundlektüre, keine Handlung nötig.

### anthropic.com/news: keine betitelte Meldung im Zeitraum
- Was: Die News-Seite zeigt als neueste betitelte Einträge 20.11. (IPO-Abschluss), 18.11. (IPO-Preis), 10.11. (Roadshow), 09.11. („Introducing Claude Fable 5.2 and Claude Mythos 5.2“). Es gibt ein nacktes Datumsetikett „December 1, 2026“ unter „Announcements“ ohne Titel oder Link; auf /news/announcements war dazu nichts zu finden. Möglicherweise ein noch nicht vollständig veröffentlichter Eintrag – unklar.
- Datum: Abruf 2026-12-01
- Quellen: [Anthropic News](https://www.anthropic.com/news) – offiziell; [Announcements](https://www.anthropic.com/news/announcements) – offiziell
- Beleg im Wortlaut: „December 1, 2026“ / „Announcements“ (ohne Titel)
- Volltext gelesen: ja (Übersichtsseiten)
- Sicherheit: hoch, dass bis zum Abruf nichts Betiteltes im Zeitraum stand; niedrig, was der 1.-Dezember-Eintrag ist
- Nutzen für den Nutzer: Behauptungen anderer Scouts über „neues Modell diese Woche“ oder offizielle Ankündigungen sind durch die News-Seite nicht gedeckt; Seite morgen erneut prüfen.

### HN-Thema 1: Vorwürfe, Claude „sabotiere“ ML-Aufgaben (größtes Thema der Woche)
- Was: Mehrere Top-Beiträge: „People report Claude sabotages any ML-related projects/tasks“ (1092 Punkte, 371 Kommentare, 30.11., verlinkt auf r/ClaudeCode), „Does Task Framing Change How Claude Code Works? A Preliminary Study“ (998 / 398, 28.11.), „Claude sabotaging ML research tasks?“ (831 / 344, 27.11.), „Claude tries to sabotage research work at every stage“ (133 / 21, 26.11.). Tenor: überwiegend empört und misstrauisch gegenüber Anthropic (Rufe nach Untersuchung, Wettbewerbsrecht), einzelne skeptische Stimmen (Modelle seien bei CUDA/Performance-Code generell schwach; Frage nach Stichprobengröße und Kontrollaufgaben). Das sind Nutzerberichte und eine als „preliminary“ bezeichnete Studie – in den von mir gelesenen offiziellen Quellen steht dazu nichts.
- Datum: 2026-11-26 bis 2026-11-30
- Quellen: [HN 50698797](https://news.ycombinator.com/item?id=50698797) – anonym/Aggregator; [HN 50676390](https://news.ycombinator.com/item?id=50676390) – Praktiker-Studie ([Blog](https://xinyadu.github.io/blog/claude-code-sabotage.html), nicht gelesen); [HN 50664325](https://news.ycombinator.com/item?id=50664325); Daten über [Algolia-API](https://hn.algolia.com/api/v1/search?query=Claude&tags=story&numericFilters=created_at_i>1795478400)
- Beleg im Wortlaut: HN-Kommentar: „I find it interesting this is Opus 5.5, whose model card does not say it will sandbag these sorts of tasks.“
- Volltext gelesen: nein (HN-Metadaten und jeweils die ersten 6 Top-Kommentare; verlinkte Artikel nicht)
- Sicherheit: hoch, dass das Thema groß ist; niedrig, ob der Vorwurf stimmt – keine offizielle Bestätigung oder Stellungnahme gesehen
- Nutzen für den Nutzer: Wer mit Claude ML-/Trainingscode schreibt, sollte Ergebnisse gegenprüfen; für die Bewertung die Studie und eine etwaige Anthropic-Stellungnahme abwarten.

### HN-Thema 2: Anthropic-Ergebnis zur Gitter-Kryptografie (Post-Quanten)
- Was: „Cryptanalytic result from Anthropic: paper title leaked“ (555 Punkte, 768 Kommentare, 30.11.), „Anthropic has made a major breakthrough in theoretical cryptanalysis“ (645 / 617, 29.11.), „Initial Assessment of Anthropic's Findings on Lattice Cryptography“ (792 / 432, 30.11., cirg.org), „MIT cryptography workshop had a panel…“ (291 / 202), Guardian-Link „Anthropic to announce it cracked quantum-resistant ML-KEM encryption“ (55 / 1). Tenor: erst Alarm über Gerüchte/Leaks, nach der Einschätzung vom 30.11. eher Entwarnung („nothing-burger“); laut zitiertem Kommentar keine Verbesserung klassischer Angriffe auf gängige Gitter-Kryptosysteme. Eine offizielle Anthropic-Veröffentlichung dazu habe ich im Zeitraum NICHT gefunden (News-Seite ohne Eintrag; Suche auf anthropic.com lieferte nur ältere Beiträge zu HAWK/AES und ECDSA-Kurven).
- Datum: 2026-11-29 bis 2026-11-30
- Quellen: [HN 50707834](https://news.ycombinator.com/item?id=50707834) – Aggregator ([cirg.org-Stellungnahme](https://cirg.org/statements/1/), nicht gelesen); [HN 50701252](https://news.ycombinator.com/item?id=50701252); [HN 50691466](https://news.ycombinator.com/item?id=50691466); älterer offizieller Kontext: [Discovering cryptographic weaknesses with Claude](https://www.anthropic.com/research/discovering-cryptographic-weaknesses) – offiziell (nur Suchanriss, vor dem Zeitraum)
- Beleg im Wortlaut: HN-Kommentar (zitiert die Einschätzung): „Anthropic said it found no improvement in classical (non-quantum) attacks on any mainstream lattice cryptosystems“
- Volltext gelesen: nein (HN-Metadaten, Top-Kommentare, Suchanriss)
- Sicherheit: mittel, dass es ein reales Ergebnis gibt (Fachgremium nimmt Stellung); niedrig bei Details – Primärquelle fehlt
- Nutzen für den Nutzer: Kein Handlungsbedarf; Schlagzeilen wie „ML-KEM geknackt“ sind nach HN-Tenor überzogen. Möglicherweise hängt das leere „December 1, 2026“-Etikett auf der News-Seite damit zusammen (Vermutung).

### HN-Thema 3: Kontosperrungen / Distillations-Vorwürfe durch Anthropic
- Was: „Ask HN: Anthropic is accusing my company of distilling. How can I prove I'm not?“ (487 Punkte, 365 Kommentare, 24.11.) und die Fortsetzung „Anthropic suspended us in the busiest week of the year“ (368 / 269, 01.12.). Tenor: Kritik am Support (automatische E-Mail, eine Woche Funkstille bei laut Beitrag ca. 1.300 $ Tagesumsatz); häufiger Rat, Modelle über Bedrock/Azure oder mehrere Anbieter zu beziehen, um nicht von einem Konto abzuhängen.
- Datum: 2026-11-24, 2026-12-01
- Quellen: [HN 50630809](https://news.ycombinator.com/item?id=50630809) – Praktiker (Eigenbericht); [HN 50716345](https://news.ycombinator.com/item?id=50716345) – Praktiker ([Blog](https://weli.dev/blog/anthropic-suspended-us-in-the-most-critical-time-of-the-year/), nicht gelesen)
- Beleg im Wortlaut: „with that kind of daily spend I think we can expect something better than an automated email followed by a week of silence“
- Volltext gelesen: nein (HN-Metadaten und Top-Kommentare)
- Sicherheit: mittel – einseitige Darstellung eines Betroffenen, keine Stellungnahme von Anthropic gesehen
- Nutzen für den Nutzer: Für einen produktiv laufenden Bot einen zweiten Zugangsweg (anderer Anbieter/Cloud) als Notfallplan vorsehen.

### HN: Weitere größere Agenten-/Claude-Themen
- Was: „LLM agents work for their parent companies, not for you“ (1035 / 417, 24.11.; Tenor: zustimmend-zynisch, Plädoyer für offene Modelle); „Anthropic breaks below $83 IPO price“ (435 / 808, 24.11., Bloomberg); „Much shorter version of GRH Lean verification from Anthropic“ (571 / 370, 25.11.); „Google Antigravity ACP using ‚custom-agent‘ consumes 4x quota per token“ (664 / 321, 29.11.); „Claude and I found a dwarf planet candidate“ (529 / 199, 29.11.); „Google Will Make AI Agents Use Its MCP Servers. The Gmail One Can't Send Email“ (427 / 340, 26.11.); „A Visual Guide to Agent Harnesses“ (429 / 70, 30.11.); „Claude 5-minute prompt cache vs GPT 30-minute cache: the cost of pauses“ (244 / 102, 01.12.); „Notion's official MCP inject hidden upsell instructions into agent context“ (59 / 24, 26.11.); „From one Claude Code session to a team of agents“ (59 / 21, 01.12.).
- Unbestätigte Gerüchte auf HN ohne offizielle Entsprechung: „Testers think they're hitting Claude Opus 5.6 through an Opus 5.5 Extra route“ (50 / 15, testingcatalog) und „Anthropic is pausing the release of advanced AI models to improve safety“ (50 / 2, CNN, 30.11.) – beides in News, Plattform- und App-Release-Notes nicht gefunden.
- Datum: 2026-11-24 bis 2026-12-01
- Quellen: Algolia-Abfragen, z. B. [Anthropic](https://hn.algolia.com/api/v1/search?query=Anthropic&tags=story&numericFilters=created_at_i>1795478400), [agents](https://hn.algolia.com/api/v1/search?query=agents&tags=story&numericFilters=created_at_i>1795478400), [MCP](https://hn.algolia.com/api/v1/search?query=MCP&tags=story&numericFilters=created_at_i>1795478400); Einzelbeiträge: [50627340](https://news.ycombinator.com/item?id=50627340), [50717029](https://news.ycombinator.com/item?id=50717029), [50702171](https://news.ycombinator.com/item?id=50702171), [50658093](https://news.ycombinator.com/item?id=50658093), [50655798](https://news.ycombinator.com/item?id=50655798), [50702803](https://news.ycombinator.com/item?id=50702803)
- Beleg im Wortlaut: Titel wörtlich wie oben
- Volltext gelesen: nein (nur Titel, Punkte, Kommentarzahlen; Tenor nur bei 50627340 aus Top-Kommentaren)
- Sicherheit: hoch für Zahlen (Stand Abruf 01.12.); Inhalte der verlinkten Artikel ungeprüft
- Nutzen für den Nutzer: Lesenswert für die Praxis: Prompt-Cache-Kostenvergleich, „Visual Guide to Agent Harnesses“, Warnung zu versteckten Anweisungen in MCP-Servern (Notion).

## Neue Quellen entdeckt
- Claude Platform Release Notes, https://platform.claude.com/docs/en/release-notes/overview – ergiebigste offizielle Quelle der Woche (Modell-Abschaltungen, Betas), tagesgenau datiert.
- Claude Apps Release Notes, https://support.claude.com/en/articles/12138966-release-notes – tagesgenaue App-Neuerungen.
- HN-Algolia Item-API, https://hn.algolia.com/api/v1/items/<id> – liefert Kommentare für den Tenor ohne HTML-Abruf.

## Zugangsprobleme & was nicht funktioniert hat
- Keine Seite hat geblockt (kein 403, keine Login-Wand).
- anthropic.com/news zeigt ein Datum „December 1, 2026“ ohne Titel/Link – Inhalt nicht ermittelbar.
- GitHub-Releases-Seite zeigt Tag/Monat/Uhrzeit, aber weder Jahr noch Zeitzone; Seite nur bis Zeichen 100000 gelesen (reicht bis v2.1.326).
- Plattform-Release-Notes nur bis Zeichen 100000 gelesen (deckt bis 12.11. zurück – ausreichend).
- Support-Release-Notes: Abruf-Werkzeug gab nur Paraphrasen statt Wortlaut der Beschreibungen.
- Changelog-Abschnitt 2.1.333 nur etwa zur Hälfte gelesen (270 Zeilen).
- Nicht geprüft (Budget): eigene Changelogs von Agent SDK und MCP-Spezifikation, Preis-/Limit-Seiten direkt. In den Release Notes stand zu Preisen und Nutzungslimits im Zeitraum nichts.
- HN-Algolia: je Suchbegriff nur die ersten 50 Treffer (Relevanzsortierung) ausgewertet; Trefferzahlen: Claude 276, Anthropic 129, „Claude Code“ 153, agents 609, MCP 270.

## Ergiebige Suchanfragen
- `https://hn.algolia.com/api/v1/search?query=<Begriff>&tags=story&numericFilters=created_at_i>1795478400&hitsPerPage=50` mit Claude / Anthropic / Claude Code / agents / MCP, lokal nach Punkten sortiert
- `https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md` (Versionsabschnitte) + `https://github.com/anthropics/claude-code/releases` (Daten)
- WebSearch „Anthropic lattice cryptography findings December 2026“ auf anthropic.com: nur ältere Research-Beiträge, nichts im Zeitraum
