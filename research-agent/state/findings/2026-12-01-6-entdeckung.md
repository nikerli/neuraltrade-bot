# Findings: Scout 6 „entdeckung“ – 2026-12-01

Auftrag: neue Quellen finden (nicht Nachrichten sammeln). Zeitraum für Aktivitätsbelege
2026-11-24 bis 2026-12-01; Belege aus den letzten ~4 Wochen sind als „4-Wochen-Beleg“
gekennzeichnet. Datumsangaben zu X-Posts stammen aus dem Suchanriss (Login-Wand, Volltext
nicht gelesen), sofern nicht anders vermerkt.

## Funde

### Hinweis fürs Register: @trq212 (und evtl. @amorriscode) laut Berichten nicht mehr bei Anthropic
- Was: Ein X-Trend-Eintrag („Two Claude Code Engineers Depart Anthropic Ahead of IPO“) und ein Aggregator-Konto berichten, Thariq Shihipar (@trq212) habe Anthropic verlassen; für Anthony Morris wird dasselbe behauptet. Betrifft die Register-Notiz „Claude Code / Agent SDK“ zu @trq212.
- Datum: unklar (vermutlich Ende Oktober / Anfang November 2026)
- Quellen: [X-Trend](https://x.com/i/trending/2113887405459546296) – Aggregator; [AGTP](https://x.com/AGTPinsights/status/2113898455080783924) – Aggregator
- Beleg im Wortlaut: „Thariq (@trq212) posted on X that he's left Anthropic after more than a year working on Claude Code.“
- Volltext gelesen: nein (nur Suchanriss); Originalpost von @trq212 nicht gesehen
- Sicherheit: niedrig bis mittel – zwei Sekundärquellen, kein Primärbeleg
- Nutzen für den Nutzer: Der Scout für @trq212 sollte den Originalpost prüfen und die Register-Notiz ggf. anpassen.

### Claude Ship angekündigt (PR-Agenten, `/ship`)
- Was: Anthropic stellt „Claude Ship“ vor; laut @ClaudeDevs öffnet Claude per `/ship` den PR, reviewt und arbeitet Feedback/fehlgeschlagene Checks ab. Nur notiert, Auswertung liegt bei den anderen Scouts.
- Datum: 2026-11-23 (knapp vor dem Zeitraum)
- Quellen: [Introducing Claude Ship](https://claude.com/resources/articles/introducing-claude-ship) – offiziell; [@ClaudeDevs](https://x.com/ClaudeDevs/status/2124959438175981965) – offiziell
- Beleg im Wortlaut: „Try it on your next PR: update Claude Code and run /ship. It's rolling out in the CLI and desktop app now.“
- Volltext gelesen: nein (Blog-Index und Suchanriss)
- Sicherheit: hoch für die Existenz der Ankündigung, Details ungeprüft
- Nutzen für den Nutzer: Kandidat für den Hauptteil des Reports.

### Weitere offizielle Blog-Einträge im Zeitraum (nur Titel gesehen)
- Was: Im Index von claude.com/blog stehen „MCP servers can now ship skills, run tasks, and more with Claude“ (24.11.), „Turn artifacts into Mac and Windows apps“ (24.11.), „Migrating our Messages API to Rust“ (25.11.), „Claude projects are now in beta on Team and Enterprise plans“ (30.11.).
- Datum: 2026-11-24 bis 2026-11-30
- Quellen: [claude.com/blog](https://claude.com/blog) – offiziell; z. B. [Skills over MCP](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more), [Projects-Beta](https://claude.com/resources/articles/claude-projects-beta-on-team-and-enterprise)
- Beleg im Wortlaut: „MCP servers can now ship skills, run tasks, and more with Claude“
- Volltext gelesen: nein (nur Index mit Datum, Titel, URL)
- Sicherheit: hoch für Existenz/Datum, Inhalt nicht gelesen
- Nutzen für den Nutzer: Zeigt, dass der Blog-Index als Wochen-Checkliste taugt.

## Neue Quellen entdeckt

Zehn Vorschläge, nach Nutzen sortiert. Empfohlener Startstatus jeweils `Probe`.

### Primär- und Gegenprüfquellen

1. **claude.com/blog** – https://claude.com/blog
   - Warum: Offizieller Produkt-Blog mit datiertem Index; deckt Claude-Code- und Plattform-Ankündigungen ab, die nicht unter anthropic.com/news stehen. Guter Wochen-Einstieg.
   - Beleg im Zeitraum: [Claude projects are now in beta on Team and Enterprise plans](https://claude.com/resources/articles/claude-projects-beta-on-team-and-enterprise), 2026-11-30; [MCP servers can now ship skills, run tasks, and more](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more), 2026-11-24. Index direkt abgerufen.

2. **Anthropic Engineering** – https://www.anthropic.com/engineering
   - Warum: Offizielle Technikbeiträge zum Agentenbau (Speicher, Evaluierung, Infrastruktur); erscheint selten, aber substanziell.
   - Beleg im Zeitraum: [Migrating our Messages API to Rust](https://www.anthropic.com/research/migrating-api-to-rust), 2026-11-25. 4-Wochen-Belege: „Building strong safety evaluations“ (13.11.), [The components of agent memory](https://www.anthropic.com/research/components-of-agent-memory) (06.11.). Index direkt abgerufen; URLs aus relativen Pfaden der Seite zusammengesetzt.

3. **@ClaudeCodeLog** (X) – https://x.com/ClaudeCodeLog
   - Warum: Inoffizieller Bot („UNOFFICIAL – but tolerated“), postet je Claude-Code-Version Changelog plus Feature-Flag- und Systemprompt-Änderungen. Schneller als die Docs; Flag-Angaben sind Drittquelle und gegen den offiziellen Changelog zu prüfen.
   - Beleg im Zeitraum: [Claude Code 2.1.333 has been released](https://x.com/ClaudeCodeLog/status/2127534925863600406), laut Suchanriss 2026-11-30: „67 flag changes, 268 CLI changes … Workflows can stop one agent while siblings continue“. Nur Suchanriss.

4. **releases.sh – Coding-Agents-Digest** – https://releases.sh/collections/coding-agents
   - Warum: Wöchentliche Zusammenfassung der Release Notes von Claude Code, Codex, Devin, Grok Build u. a., jeder Punkt mit Link auf den Hersteller-Changelog. Gut für den Konkurrenzvergleich. Einschränkung: KI-generiert, als Beta markiert („may contain mistakes“), also nur als Wegweiser zu Primärquellen.
   - Beleg im Zeitraum: [Digest Woche 23.11.2026 – „Terminal agents learn to navigate their own conversations“](https://releases.sh/collections/coding-agents/digest/2026-11-23); Digest für die Woche ab 30.11. ist als „in Arbeit“ gelistet. Direkt abgerufen.

5. **Simon Willisons Blog, Tag `claude-code`** – https://simonwillison.net/tags/claude-code/
   - Warum: @simonw steht schon im Register, der Blog ist aber ohne Login-Wand voll lesbar und damit die bessere Zitierquelle für dieselben Praxisberichte.
   - Beleg im Zeitraum: [Three LLM inflection points in twelve months](https://simonwillison.net/2026/Nov/24/llm-inflection-points/), 2026-11-24. 4-Wochen-Beleg: [External sandboxes for coding agents](https://simonwillison.net/2026/Nov/17/external-sandboxes-for-coding-agents/), 2026-11-17. Tag-Seite direkt abgerufen, Artikel selbst nicht gelesen.

### X-Konten (Anthropic-Mitarbeiter)

6. **@lydiahallie** – https://x.com/lydiahallie
   - Warum: Arbeitet bei Anthropic an Claude Code (Rolle „DX & Developer Education“ nur aus einer Fan-Liste, unbestätigt). Postet konkrete, nachprüfbare Tipps und Statusmeldungen zu Limits.
   - Beleg (4-Wochen-Beleg, nicht im Kernzeitraum): [Stop-Hook-Tipp](https://x.com/lydiahallie/status/2121313048820617645), laut Suchanriss 2026-11-13: „Exit 2 sends Claude back to retry with the hook's stderr, exit 1 is non-blocking“. Außerdem [/doctor prompt-audit](https://x.com/lydiahallie/status/2121011733699633613) (ca. 12.11.). Im Zeitraum nur indirekt: [@aiDotEngineer](https://x.com/aiDotEngineer/status/2125001456105517122) meldet 1 Mio. Aufrufe ihres Vortrags „Rethinking Claude Code Best Practices“ (Datum unklar, Ende November). Nur Suchanriss.

7. **@noahzweben** – https://x.com/noahzweben
   - Warum: Bezeichnet sich als Claude-Code-PM; kündigt Funktionen rund um Cloud-Sitzungen, Remote Control und Auto-Fix selbst an.
   - Beleg (4-Wochen-Beleg): [Post zu Cloud-Umgebungen für Agenten](https://x.com/noahzweben/status/2118820232953536660), laut Suchanriss 2026-11-06: „Claude now works with you to get the network/dependency/API access it needs to build your app.“ Kein Post im Kernzeitraum gefunden. Nur Suchanriss.

### X-Communities (Aktivität im Zeitraum NICHT belegt)

Die Community-Seiten liefern beim Abruf HTTP 402; gesehen wurden nur Titel, URL und Kurzbeschreibung im Suchergebnis. Vor dem Eintragen sollte ein Lauf prüfen, ob sich daraus überhaupt datierte Posts gewinnen lassen.

8. **Claude Code Community** – https://x.com/i/communities/1937922000384626858
   - Warum: Größte thematisch passende Community; Beschreibung laut Suchanriss „A community for building and shipping with claude code“. Zugehöriges Konto: https://x.com/claude_code (nach eigener Angabe unabhängig von Anthropic).
   - Beleg: nur Existenz (Suchtreffer in diesem Lauf). Mitgliederzahl und letzte Aktivität unbekannt.

9. **Everything Claude Code** – https://x.com/i/communities/2013070671887151421
   - Warum: Community zum gleichnamigen Open-Source-Setup (Skills, Subagenten, Hooks); laut Suchtitel 5,3 Tsd. Mitglieder.
   - Beleg: nur Existenz. Achtung: Rund um das Repo kursieren viele Engagement-Köder-Posts.

10. **AI Agents** – https://x.com/i/communities/1670204079619055616
    - Warum: Breiteste Agenten-Community (laut Suchanriss ca. 15,5 Tsd. Mitglieder; Themen Agenten-Speicher, Evaluierung). Alternative mit mehr Entwicklerfokus: „RAG and AI Agent Developers“, https://x.com/i/communities/1838763245567369450 (ca. 23,4 Tsd.).
    - Beleg: nur Existenz. Zahlen können veraltet sein.

### Geprüft, nicht vorgeschlagen
- **Subreddits:** kein Vorschlag. Für r/mcp und r/vibecoding gibt es nur Erwähnungen in Drittartikeln ohne Datum; für r/ClaudeCodeTips, r/AgentsOfAI, r/ClaudeCowork keinen Treffer. Kein Beleg aus dem Zeitraum beschaffbar.
- **code.claude.com/docs/en/whats-new** (offizieller Wochen-Digest zu Claude Code): Der Abruf zeigte als neuesten Eintrag „Week 37“ (7.–11. September 2026). Entweder eingestellt oder veraltete Auslieferung; als Wochenquelle derzeit nicht verlässlich, einmal nachprüfen.
- **Latent Space AINews** (https://latent.space/news/, früher news.smol.ai): täglich aktiv (Ausgaben 24., 25., 27., 30.11.), aber kein Titel im Zeitraum zu Claude/Claude Code. Allgemeine KI-Lage, für diesen Report nachrangig.
- **Buttondown „Claude Code Daily Digest“**, **blog.mean.ceo**, **codenewsletter.ai**, **joinnextdev.com**, **daily.dev**: Aggregatoren ohne eigenen Beleg, teils nur bis Oktober sichtbar.
- **@hwchase17, @steipete, @amorriscode, @adocomplete, @felixrieseberg:** keine Posts aus den letzten 4 Wochen gefunden (neuester Treffer @hwchase17 ca. Mitte/Ende Oktober).
- **X-Communities „OPENCLAUDE“ und „CHLOE“:** mit Token-Kontraktadressen in der Beschreibung, Krypto-Werbung. Ebenso die Bewerbungs-Community claudecode.community von @businessbarista (geschlossen, Stand Januar 2026).
- **Engagement-Köder-Konten** aus den Treffern (z. B. @misat0x, @0xCodez, @LimestoneHQ, @undefinedKi, @AGTPinsights): aussortiert.

## Zugangsprobleme & was nicht funktioniert hat
- X-Community-Seiten: WebFetch liefert HTTP 402, Inhalte und Aktivität nicht einsehbar. Nicht umgangen.
- X-Posts: nur Suchanrisse; Datumsangaben stammen aus der Suchzusammenfassung, die selbst auf widersprüchliche Altersangaben hinweist.
- Reddit: wie angekündigt nicht erreichbar; Subreddit-Suche über das offene Web brachte nur undatierte Drittartikel.
- `OR`-Verknüpfungen mehrerer Handles funktionieren in der Suche schlecht; es kommt meist nur ein Konto zurück.
- Die Suche nach Posts mit konkreten Tagesangaben („Nov 28“ usw.) lieferte nichts Tagesgenaues.

## Ergiebige Suchanfragen
- `Claude Code community x.com/i/communities` (Domainfilter X) – liefert Community-URLs direkt
- `AI Agents community x.com/i/communities` (Domainfilter X)
- `ClaudeCodeLog Claude Code released flag changes CLI changes` (Domainfilter X)
- `<handle> Claude Code November 2026` (Domainfilter X, extended) – ein Handle pro Anfrage
- `Claude Code newsletter weekly November 2026` – führte zu releases.sh
- Direktabruf der Indexseiten: claude.com/blog, anthropic.com/engineering, simonwillison.net/tags/claude-code/, releases.sh/collections/coding-agents
