# Findings: 3-reddit-agenten – 2026-12-09

Zeitraum: 2026-12-02 bis 2026-12-09. Alle Reddit-Funde sind **„Reddit indirekt“**: gesehen wurden nur die Newsletter (The Daily Claude, Latent Space AINews), nie die Threads selbst. Thread-URLs sind „laut Newsletter, nicht geöffnet“. Alle Zitate sind „laut Abruf-Zusammenfassung“ (WebFetch liefert Zusammenfassungen, keinen Rohtext). Upvote-/Aktivitätszahlen stammen aus den Newslettern.

## Funde

### 1. Auto-Compact bei 400k als neuer Standard: Ärger über Kontextverlust (Stimmung, mehrere Stimmen)
- Was: Claude Code kompaktiert bei 1M-Kontext-Modellen jetzt standardmäßig bei rund 400k Tokens. Zwei getrennte Threads in r/ClaudeCode drehen sich darum: einer fragt, wozu dann das 1M-Fenster gut ist (410 Upvotes, 164 Kommentare), ein zweiter warnt, dass Kompaktierung früher vereinbarte Einschränkungen verliert (296 Upvotes, 98 Kommentare). Genannte Gegenmittel: Regeln in CLAUDE.md statt im Chat, Agent vor vollem Kontext eine Zustandsnotiz schreiben lassen, `/autocompact 1m` stellt das volle Fenster wieder her.
- Datum: Newsletter-Ausgabe 2026-12-03; Einzeldatum der Threads nicht belegt. Laut Suchzusammenfassung kam die Änderung mit Claude Code v2.1.334 am 2026-12-01 (einen Tag vor dem Zeitraum, nicht an Primärquelle geprüft).
- Quellen: [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/) – Aggregator (gelesen). Threads laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ClaudeCode/comments/1yapctf/why_keep_a_1m_context_window_if_claude_code_now/ und https://www.reddit.com/r/ClaudeCode/comments/1ybbufb/psa_autocompaction_is_a_huge_source_of_claude/ – anonym. Presse laut Suchanriss, nicht geöffnet: [The New Stack](https://thenewstack.io/claude-code-400k-autocompact/), [wmedia](https://wmedia.es/en/tips/claude-code-compacts-at-400k-1m-context).
- Beleg im Wortlaut: „what helps is keeping the rules in CLAUDE.md instead of the chat.“ (laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja (als Zusammenfassung); Threads und Presse nein
- Sicherheit: mittel – zwei unabhängige Threads plus Presseanriss sagen dasselbe; die Änderung selbst ist Sache von Scout 1 (offizielle Quelle: Post von Lydia Hallie, im Newsletter ohne Link). Die in der Suche auftauchenden Issue-Tracker-Einträge (v2.1.92, 2.1.117, Opus 4.6) sind älter und gehören nicht in den Zeitraum.
- Nutzen für den Nutzer: Dauerhafte Regeln gehören in CLAUDE.md; bei langen Sitzungen bewusst entscheiden, ob 400k oder `/autocompact 1m`.

### 2. Beschwerde über geschwätzige Antworten von Opus 5.5 und Fable (Einzelthread)
- Was: Ein Thread in r/ClaudeAI klagt, Opus 5.5 und Fable seien wortreicher geworden; der meistgewählte Kommentar stört sich an einem wiederkehrenden „es ist eigentlich dies, nicht das“-Formulierungsmuster, danach folgen die üblichen Nerf-Theorien. 535 Upvotes, 247 Kommentare.
- Datum: Newsletter-Ausgabe 2026-12-03; Thread-Datum nicht belegt
- Quellen: [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/) – Aggregator. Thread laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ClaudeAI/comments/1yb3yl0/please_please_tell_me_we_are_not_back_to_opus_50/ – anonym
- Beleg im Wortlaut: „Please, PLEASE tell me we are not back to Opus 5.0 days“ (Thread-Titel laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Thread nein
- Sicherheit: niedrig – ein einzelner Thread, keine Messung, keine zweite unabhängige Quelle. Nicht als Stimmungstrend werten.
- Nutzen für den Nutzer: Kein Handlungsbedarf; bei eigener Beobachtung hilft eine Stilvorgabe in CLAUDE.md.

### 3. Microsoft-Paper „Freehand“: Nur-Shell-Harness schlägt volle Harnesses, aber nur bei starken Modellen
- Was: Laut AINews schlägt ein Bash-only-Harness von Microsoft Codex, Claude Code und Gemini CLI im Schnitt um 5,1 % bei 49 % geringeren Kosten; schwächeren Modellen schadet es. Der zugehörige r/ClaudeCode-Thread (Aktivität 1330) verweist auf die „bitter lesson“, hält aber dagegen, dass Harnesses Punkte gegen Sicherheit, Zugriffskontrolle und Nachvollziehbarkeit tauschen, und bezweifelt die Übertragbarkeit der Kostenersparnis.
- Datum: AINews-Ausgabe für 2026-12-06/07
- Quellen: [AINews: Top 100 Papers of 2026 and NeurIPS 2026 field report](https://latent.space/p/ainews-top-100-papers-of-2026-and-neurips-2026-field-report/) – Aggregator (gelesen). Dort verlinkt, nicht geöffnet: https://x.com/askalphaxiv/status/2129881606638956677 ; Thread laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ClaudeCode/comments/1ye5kfq/microsoft_paper_finds_that_frontier_agents_score/
- Beleg im Wortlaut: „beats Codex, Claude Code and Gemini CLI by 5.1% on average“ (laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Paper und Thread nein
- Sicherheit: mittel – Zahlen nur aus zweiter Hand, Paper nicht geprüft
- Nutzen für den Nutzer: Stützt die Linie „wenige Werkzeuge, viel Shell“; eigene MCP-/Tool-Listen kritisch ausdünnen.

### 4. Harness-Kosten: ungenutzte Werkzeuge und Subagenten kosten Geld ohne messbaren Erfolg
- Was: Drei Messungen der Woche zeigen in dieselbe Richtung. (a) „HarnessTax“ (Arena, 11.887 Läufe mit Claude Code, Codex, Pi, Cursor): Werkzeuge, die Claude Code nie aufrief, kosteten bei kurzen Aufgaben bis zu 31 %. (b) Harness-Vergleich über acht Modelle: Erfolgsquote kaum verschieden, Kosten stark; Claude Code mit Fable 5 kostete 2,1-mal so viel wie Pi, Codex-Subagenten verdreifachten die Kosten auf Terminal-Bench 2.0 ohne Gewinn. (c) Zeitgleich veröffentlichte Claude Devs einen Beitrag zu Harness-Anti-Mustern samt Erkennungs-Skill.
- Datum: AINews-Ausgaben für 2026-12-03/04 und vom 2026-12-08/09
- Quellen: [AINews 12-05](https://latent.space/p/ainews-anthropic-joins-openai-and-mai-to-shows-its-pretraining-curve/), [AINews 12-09](https://latent.space/p/ainews-nano-banana-3-editability-is-all-you-need/) – Aggregator (gelesen). Dort verlinkt, nicht geöffnet: https://x.com/arena/status/2130471768548897149 , https://x.com/omarsar0/status/2128860130443981000 , https://x.com/ClaudeDevs/status/2130377920824877172 (offiziell, Scout 1)
- Beleg im Wortlaut: „tools Claude Code never called cost up to 31% on short tasks“ (laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Originalposts nein
- Sicherheit: mittel – zwei unabhängige Messungen mit gleicher Aussage, aber nur über den Aggregator gesehen
- Nutzen für den Nutzer: Nicht benötigte MCP-Server und Tools pro Projekt abschalten; Subagenten nur dort einsetzen, wo sie nachweislich etwas bringen.

### 5. Regeldateien werden nach Kompaktierung deutlich häufiger gebrochen (Messung)
- Was: Laut AINews wurden in 1.138 Läufen mit gpt-oss-120b AGENTS.md-Regeln in 38 % der Fälle gebrochen, nach Kompaktierung in 84 %. Ein zusätzlicher Prüfer („Chaperone“) senkte Läufe mit Verstößen von 11/20 auf 2/20.
- Datum: AINews-Ausgabe vom 2026-12-08/09
- Quellen: [AINews 12-09](https://latent.space/p/ainews-nano-banana-3-editability-is-all-you-need/) – Aggregator (gelesen). Dort verlinkt, nicht geöffnet: https://x.com/dair_ai/status/2130313457052655873
- Beleg im Wortlaut: „AGENTS.md rules were broken 38% of the time, rising to 84% after compaction“ (laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Paper nein
- Sicherheit: mittel – nur ein offenes Modell gemessen, nicht Claude; Übertragbarkeit offen
- Nutzen für den Nutzer: Eigene Wertung: passt zu Fund 1 – harte Regeln besser per Hook oder Prüfschritt erzwingen als sich auf Regeltext nach langer Sitzung zu verlassen.

### 6. Erfahrungsberichte: Kosten pro erledigter Aufgabe und „Agenten löschen nichts“ (zwei Einzelthreads)
- Was: (a) Ein Poster in r/ChatGPTCoding maß Kosten pro fertiger Aufgabe statt pro Token: bei vier kleinen Node.js-Aufgaben kostete ein billiges Modell mit Eskalation nach drei Fehlversuchen insgesamt rund 0,03 $ gegenüber rund 0,47 $ mit Claude Sonnet; er empfiehlt eine strikte Wiederholungsgrenze. (b) Ein zweiter Thread beschreibt, dass Coding-Agenten neue Codepfade hinzufügen und alte Guards, Fallbacks und Defaults stehen lassen.
- Datum: AINews-Ausgabe für 2026-12-03/04
- Quellen: [AINews 12-05](https://latent.space/p/ainews-anthropic-joins-openai-and-mai-to-shows-its-pretraining-curve/) – Aggregator (gelesen). Threads laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ChatGPTCoding/comments/1ybhmvf/i_measured_cost_per_finished_coding_task_instead/ und https://www.reddit.com/r/ChatGPTCoding/comments/1yboov2/why_is_it_so_hard_to_get_coding_agents_to_delete/ – anonym
- Beleg im Wortlaut: „Why is it so hard to get coding agents to delete the old thing?“ (Thread-Titel laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Threads nein
- Sicherheit: niedrig – je ein Einzelthread, vier Aufgaben sind keine belastbare Stichprobe, geringe Aktivität (70 bzw. 82)
- Nutzen für den Nutzer: Im Auftrag ausdrücklich „alten Pfad entfernen“ verlangen und im Review auf liegengebliebene Fallbacks achten.

### 7. r/LocalLLaMA: Qwen4-35B-A3B dominiert die Woche, mit Hinweisen für Agenten-Einsatz
- Was: Qwen4-35B-A3B erschien (Top-Thread Aktivität 5966) und beherrscht die Reddit-Recaps von drei AINews-Ausgaben. Für Agenten relevant: Kommentatoren ziehen Q6 gegenüber Q4 für agentisches Coding vor, warnen, dass `max_tokens=16K` schwere Coding-Aufgaben abschneiden kann (13K–29K Tokens Vorab-Reasoning), und nennen anhaltende Decode-Geschwindigkeit bei großem Kontext als Schlüsselgröße für lange Agentenläufe. Am 2026-12-07 folgte ein verbessertes MTP-Modul (ein Nutzer: 250 auf 358 tok/s).
- Datum: AINews-Ausgaben für 2026-12-03/04, 12-06/07 und vom 12-08/09
- Quellen: [AINews 12-05](https://latent.space/p/ainews-anthropic-joins-openai-and-mai-to-shows-its-pretraining-curve/), [AINews 12-08](https://latent.space/p/ainews-top-100-papers-of-2026-and-neurips-2026-field-report/), [AINews 12-09](https://latent.space/p/ainews-nano-banana-3-editability-is-all-you-need/) – Aggregator (gelesen). Threads laut Newsletter, nicht geöffnet, u. a. https://www.reddit.com/r/LocalLLaMA/comments/1ycdxl0/qwen435ba3b_benchmarks_evaluations_ts_stats/
- Beleg im Wortlaut: „72 tok/s at 215K context“ (Kommentar laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Threads nein
- Sicherheit: mittel – viele unabhängige Threads zum selben Modell; Einzelmesswerte sind Nutzerangaben
- Nutzen für den Nutzer: Nur relevant, falls lokale Modelle als billige Nebenagenten erwogen werden; das ist ein Nachfolger des letzte Woche berichteten Qwen3.8, also echte Neuigkeit.

### 8. r/LocalLLaMA: KI-Router leiten Prompts und Geheimnisse weiter
- Was: Ein Thread (Aktivität 449) berichtet, dass über KI-Router geschickte Prompts mit eindeutig verfolgbaren Geheimnissen wieder auftauchten. Kommentatoren meinen, Zero-Data-Retention-Zusagen deckten Zwischenhändler nicht ab; nur lokale Inferenz oder direkte Verträge mit dem Anbieter böten echte Vertraulichkeit.
- Datum: AINews-Ausgabe vom 2026-12-08/09
- Quellen: [AINews 12-09](https://latent.space/p/ainews-nano-banana-3-editability-is-all-you-need/) – Aggregator (gelesen). Thread laut Newsletter, nicht geöffnet: https://www.reddit.com/r/LocalLLaMA/comments/1yf9q51/ai_routers_prompts_with_unique_trackable_secrets/ – anonym
- Beleg im Wortlaut: „ZDR flags don't cover intermediaries“ (Kommentar-Kern laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Thread nein
- Sicherheit: niedrig – Einzelthread, Methodik nicht gesehen
- Nutzen für den Nutzer: Bei einem Trading-Bot keine API-Schlüssel oder Strategiedetails über Router-Dienste Dritter schicken.

### 9. Unbelegte Mathematik-Durchbruchsmeldungen in r/ClaudeAI (Hype, zwei Threads)
- Was: Ein Titel-only-Post behauptet, ein internes Claude-Modell habe das Invariant-Subspace-Problem gelöst (1,7k Upvotes, 498 Kommentare, kein Paper). Wenige Tage später ein Thread zur Behauptung von Anthropic-Mitarbeiter Levent Alpöge, die abc-Vermutung mit starker Claude-Hilfe bewiesen zu haben (Aktivität 1519). In beiden Fällen ist die Reaktion laut Newslettern überwiegend skeptisch; es liegt kein Manuskript vor.
- Datum: Daily Claude 2026-12-03 und AINews vom 2026-12-08/09
- Quellen: [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/), [AINews 12-09](https://latent.space/p/ainews-nano-banana-3-editability-is-all-you-need/) – Aggregator. Threads laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ClaudeAI/comments/1yb9bwo/breaking_an_internal_claude_model_at_anthropic/ , https://www.reddit.com/r/ClaudeAI/comments/1yfk296/anthropics_levent_alp%C3%B6ge_claims_to_have_solved/
- Beleg im Wortlaut: „Overwhelmingly skeptical. No manuscript is public.“ (laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Threads nein
- Sicherheit: niedrig – unbelegte Behauptungen; gesichert ist nur, dass die Community skeptisch reagiert (zwei Threads, gleiche Reaktion)
- Nutzen für den Nutzer: Keiner für die Praxis; nur als Hype-Einordnung.

### 10. Positive Stimmung: Praxis-Builds in r/ClaudeAI und r/ClaudeCode
- Was: Mehrere stark bewertete Threads zeigen Zufriedenheit: Auto-Diagnose aus einer 2-Minuten-Tonaufnahme (1,5k), „Show me your most advanced Claude build“ (232 Upvotes, 279 Kommentare; u. a. rund 30 Ingenieur-Rechen-Apps in einer Woche), ein Kleinunternehmens-Fall (352, vom zweithöchsten Kommentar als übertriebener Titel bezeichnet). Die Frage, ob jemand mit Claude-Builds monatlich Geld verdient (652 Upvotes, 761 Kommentare), bekommt überwiegend Witze statt Belege.
- Datum: Newsletter-Ausgabe 2026-12-03; Thread-Daten nicht belegt
- Quellen: [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/) – Aggregator. Threads laut Newsletter, nicht geöffnet, z. B. https://www.reddit.com/r/ClaudeAI/comments/1ybhi49/show_me_your_most_advanced_claude_build_i_think/
- Beleg im Wortlaut: „Yes, those who make courses of how to earn money with Claude“ (Top-Antwort laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Threads nein
- Sicherheit: mittel für „Showcase-Threads laufen gut“ (mehrere Threads); niedrig für jede Einzelbehauptung
- Nutzen für den Nutzer: Gering; zeigt, dass interne Kleinwerkzeuge der häufigste belegte Erfolgsfall sind, nicht Einnahmen.

### 11. Randnotiz: MCP-Server „sharp-search“ zum Lesen von Reddit an Bot-Prüfungen vorbei (Einzelthread)
- Was: Ein r/ClaudeCode-Thread (1,3k Upvotes) stellt einen MCP-Server vor, der Seiten hinter Bot-Prüfungen ohne Browser abruft; Eigenbenchmark des Autors: 42 von 64 geschützten Seiten. Ein Kommentar fragt nach dem Wartungsaufwand.
- Datum: Newsletter-Ausgabe 2026-12-03
- Quellen: [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/) – Aggregator. Thread laut Newsletter, nicht geöffnet: https://www.reddit.com/r/ClaudeCode/comments/1yb2j3z/claude_code_cant_read_reddit_so_i_built_an_mcp/
- Beleg im Wortlaut: „Claude Code can't read Reddit, so I built an MCP that passes bot checks without a browser“ (Thread-Titel laut Abruf-Zusammenfassung)
- Volltext gelesen: Newsletter ja; Thread nein
- Sicherheit: niedrig – Eigenangaben des Autors
- Nutzen für den Nutzer: Eigene Wertung: nicht für diesen Research-Lauf geeignet, weil es genau die Umgehung wäre, die die Zugangsregeln ausschließen; weder geöffnet noch installiert.

## Quellenregister (für den Lead)
- r/ClaudeAI: Treffer im Zeitraum **ja** (indirekt, Daily Claude 12-03, AINews 12-09)
- r/ClaudeCode: Treffer im Zeitraum **ja** (indirekt, Daily Claude 12-03, AINews 12-08 und 12-09)
- r/Anthropic: **nein** (in keiner gesehenen Quelle zitiert)
- r/AI_Agents: **nein**
- r/LLMDevs: **nein**
- r/LocalLLaMA: **ja** (indirekt, AINews 12-05, 12-08, 12-09)
- Zusätzlich über AINews gesehen: r/LocalLLM, r/ChatGPTCoding, r/MachineLearning, r/singularity, r/Qwen_AI
- The Daily Claude: **eine** Ausgabe im Zeitraum (2026-12-03). Erscheint trotz des Namens wöchentlich donnerstags; eine Ausgabe für 12-10 steht noch aus. Die Ausgabe deckt damit eher die Tage bis 12-03 ab, der Rest des Zeitraums (12-04 bis 12-09) ist für r/ClaudeAI/r/ClaudeCode nur über AINews abgedeckt.
- Latent Space AINews: **drei** Ausgaben im Zeitraum gesehen und abgerufen (veröffentlicht 12-05, 12-08, 12-09). Der Feed ist sehr lang und wurde nur bis Zeichen 300.000 gelesen; weitere Ausgaben vom 12-02 bis 12-04 sind möglich, aber nicht gesehen.

## Neue Quellen entdeckt
- Latent Space „The Case for AI Systems Engineering“, https://latent.space/p/aisys/ (2026-12-06) – Engineering-Essay, nicht geöffnet; Titel passt zum Agenten-Track.
- Latent Space Podcast mit Thariq Shihipar zu Claude Code (Prompts, Harnesses, Plugins), https://latent.space/p/thariq/ – nur als Hinweis in AINews gesehen, Datum unklar.
- The New Stack, https://thenewstack.io/claude-code-400k-autocompact/ – Pressebericht zur 400k-Kompaktierung, nur Suchanriss.
- AINews-Abschnitt zu r/ChatGPTCoding – liefert Praxisberichte zu Coding-Agenten, die in den Zielsubreddits fehlen.

## Zugangsprobleme & was nicht funktioniert hat
- Reddit selbst nicht geöffnet (Vorgabe); alle Thread-Inhalte nur aus zweiter Hand, Kommentare nur als Kurzfassung der Newsletter.
- WebFetch liefert Zusammenfassungen: Wortlautzitate sind nicht am Rohtext geprüft; Einzel-Zeitstempel der Threads fehlen in beiden Newslettern.
- The Daily Claude hat nur eine Ausgabe im Zeitraum, vom zweiten Tag des Zeitraums.
- r/Anthropic, r/AI_Agents und r/LLMDevs kommen in keiner erlaubten Quelle vor; für diese Subreddits gibt es diese Woche keine Abdeckung.
- Freie Suche nach datierten Erfahrungsberichten zum Agentenbau („lessons building AI agents in production December 2026“) lieferte nur undatierte oder ältere dev.to-/Anbieter-Beiträge; nichts davon übernommen.
- Die Suche zur 400k-Kompaktierung mischt aktuelle Presse mit alten Issue-Tracker-Einträgen (v2.1.92, 2.1.117); nur der aktuelle Teil wurde verwendet, und das Datum 12-01 für v2.1.334 stammt allein aus der Suchzusammenfassung.
- Budget: 15 Tool-Aufrufe, 2 von 3 freien Suchen genutzt.

## Ergiebige Suchanfragen
- Abruf `https://buttondown.com/thedailyclaude/archive/` und der Ausgabe 12-03 – ergiebig für r/ClaudeAI und r/ClaudeCode.
- Abruf `https://latent.space/feeds/all.xml` mit `offset` 0, 100000, 200000, um AINews-Ausgaben mit Datum zu finden – ergiebig, aber teuer (ein Aufruf je 100.000 Zeichen).
- `Claude Code auto-compact 400k default users complain` – brauchbar (Presse zum Thema, aber mit Altlasten).
- `lessons building AI agents in production December 2026` – unergiebig.
