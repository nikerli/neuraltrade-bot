# Findings: Scout 3 „reddit-agenten“ – 2026-12-16

Zeitraum: 2026-12-09 bis 2026-12-16. Alle Reddit-Funde sind **„Reddit indirekt“** (über Newsletter
gelesen); Thread-URLs sind **laut Newsletter, nicht geöffnet**. Zitate aus Abrufen sind Wiedergaben
der **Abruf-Zusammenfassung** (WebFetch fasst über ein kleines Modell zusammen), nicht geprüfter
Seitenwortlaut. Zahlen aus X-Posts stammen aus AINews (zweite Hand), die X-Posts wurden nicht geöffnet.

## Funde

### 1. Stimmung: Opus-5.5-Qualitätsklagen halten an – weiterhin nur Anekdoten
- Was: In r/ClaudeAI klagt ein viel beachteter Thread, Opus 5.5 Max sei binnen eines Monats bei einer Blender-Aufgabe stark abgefallen („ganze Wohnung in 50 Minuten“ → „kämpft mit einer Lampe“); viele stimmen zu, die zweitbeste Antwort verlangt einen kontrollierten Wiederholungslauf. Bereits die Vorwochen-Ausgabe (2026-12-03, außerhalb des Zeitraums, nur als Vergleich) führte einen Thread „Please, PLEASE tell me we are not back to Opus 5.0 days“ (535 up / 247 Kommentare; Opus 5.5 und Fable seien geschwätziger geworden). Eine Messung oder Anthropic-Bestätigung im Zeitraum habe ich nicht gefunden.
- Datum: Ausgabe 2026-12-10 (Thread-Datum selbst unklar, vermutlich 12-04 bis 12-10)
- Quellen: [The Daily Claude 2026-12-10](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-10/) – Aggregator; [The Daily Claude 2026-12-03](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-03/) – Aggregator (andere Ausgabe, gleicher Herausgeber); Thread laut Newsletter, nicht geöffnet: reddit.com/r/ClaudeAI/comments/1ygvqy3/ (1,9k up / 345 Kommentare)
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „Opus 5.5 Max went from modeling my entire apartment in 50 minutes to struggling with a single light fixture“
- Volltext gelesen: ja (beide Newsletter-Ausgaben), Threads nein
- Sicherheit: mittel für „die Klage existiert und kehrt wieder“ (zwei Ausgaben, zwei verschiedene Threads); niedrig für „Opus 5.5 ist tatsächlich schlechter“ – rein anekdotisch. Einschränkung: Die zwei Belege sind zwei Ausgaben desselben Newsletters, keine wirklich unabhängige Presse-/Messquelle; meine Suche fand dazu nur ältere Berichte (Sept./Okt. 2026, Datum außerhalb) und nichts aus Dezember.
- Nutzen für den Nutzer: Bei gefühltem Qualitätsabfall dieselbe Eingabe in frischer Sitzung wiederholen und Effort-/Modell-Einstellung prüfen, statt dem Flurfunk zu folgen (eigene Wertung).

### 2. Stimmung: Sicherheitsfilter mit Fehlalarmen (Bio, Kryptoanalyse) – mehrfach belegt
- Was: Anthropic hat am 2026-12-08 die Nutzungsrichtlinie geändert: Claude darf keine neuen/verbesserten Wege zum Brechen verbreiteter Kryptografie entwickeln; Sperren sind aktiv auf Opus 5.5, Fable 5.2, Mythos 5.2, auch für geprüfte Sicherheitskunden. Erlaubt bleiben Einbau von Verschlüsselung, Fehlersuche in Krypto-Code, Ersetzen alter Cipher-Suites. Anthropic räumt Fehlalarme ein (Schätzung: unter 0,006 % der Opus-Sitzungen); Meldung in Claude Code per `/feedback`. In der Community parallel: Klage über Bio-Filter, der schon bei „sgRNA offtargets“ in frischer Sitzung auslöse (Einzelthread), sowie ein Meme-Thread, dessen Top-Antwort Abwanderung zu anderen Modellen wegen Ablehnungen behauptet.
- Datum: Richtlinie 2026-12-08 (knapp vor dem Zeitraum), Pressebericht 2026-12-09, Newsletter 2026-12-10
- Quellen: [eSecurity Planet: Anthropic Tightens Claude’s Cryptography Rules](https://www.esecurityplanet.com/artificial-intelligence/news-anthropic-claude-cryptanalysis-restrictions/) – Presse (abgerufen); [The Daily Claude 2026-12-10](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-10/) – Aggregator; Threads laut Newsletter, nicht geöffnet: reddit.com/r/ClaudeAI/comments/1ygqawh/ (268 up), reddit.com/r/ClaudeAI/comments/1ygn92u/ (209 up / 63, Bio-Filter), reddit.com/r/ClaudeCode/comments/1ygu0ul/ (1,3k up). Offizielle Anthropic-Seite nicht abgerufen (Scout 1).
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „already active on Claude Opus 5.5, Fable 5.2 and Mythos 5.2“ / „fewer than 0.006% of Opus sessions“
- Volltext gelesen: ja (Pressebericht, Newsletter); Threads nein
- Sicherheit: hoch für die Richtlinienänderung (Presse + Newsletter + HN-Verweis auf BBC, mehrere weitere Medien im Suchanriss); mittel für „Fehlalarme ärgern Nutzer“ (Presse nennt das Risiko, Reddit-Belege sind Einzelthreads); niedrig für die Abwanderungsbehauptung (Meme-Kommentar).
- Nutzen für den Nutzer: Ein Handelsbot-Projekt mit normaler TLS-/Signatur-Nutzung ist laut Bericht nicht betroffen; bei unerwarteter Sperre (Kategorie „cryptanalysis“) per `/feedback` melden.

### 3. Stimmung (Einzelthread): „Claude Code wartet absichtlich fast 10 Minuten“ – wahrscheinlich hängende Befehle
- Was: Ein r/ClaudeCode-Thread behauptet gehäufte 595-Sekunden-Wartezeiten. Die Top-Antwort erklärt, 595 s liege knapp unter der 600-s-Obergrenze für einen einzelnen Bash-Befehl – also eher ein Befehl, der nicht endet (Dev-Server, Watch-Modus), als Drosselung. Umstritten, nicht bestätigt.
- Datum: Ausgabe 2026-12-10 (Thread-Datum unklar)
- Quellen: [The Daily Claude 2026-12-10](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-10/) – Aggregator; Thread laut Newsletter, nicht geöffnet: reddit.com/r/ClaudeCode/comments/1ygpypw/ (381 up / 148 Kommentare)
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „595 is just under the 600s ceiling claude code allows for a single bash command“
- Volltext gelesen: ja (Newsletter), Thread nein
- Sicherheit: niedrig – Einzelthread, eine Quelle; die Erklärung ist plausibel, aber unbelegt.
- Nutzen für den Nutzer: Bei minutenlangem Stillstand zuerst nach nicht endenden Befehlen suchen (Watch-Tests, Server im Vordergrund) und diese im Hintergrund starten.

### 4. Stimmung (Einzelthreads): Zeitschätzungen in „Menschenstunden“ und positive Bau-Berichte
- Was: Zwei Threads (ein Meme mit 784 up, ein Beschwerdethread mit 233 up) bemängeln, dass Opus 5.5 Aufwand in menschlichen Arbeitsstunden schätzt. Positiv: Claude erkennt versteckten Prompt-Injection-Text in einer Stellenanzeige (5,3k up, größter Thread der Ausgabe); Erfahrungsbericht Sandbox-Spiel mit 3.300 Commits in 13 Wochen und rund 700 Stunden Claude-Code-Sitzungen. „Claude Profiles“ für Ultra-Pläne wird mit Schulterzucken aufgenommen (326 up).
- Datum: Ausgabe 2026-12-10 (Thread-Daten unklar)
- Quellen: [The Daily Claude 2026-12-10](https://buttondown.com/thedailyclaude/archive/the-daily-claude-2026-12-10/) – Aggregator; Threads laut Newsletter, nicht geöffnet: reddit.com/r/ClaudeCode/comments/1ygld2y/, reddit.com/r/ClaudeAI/comments/1yhe5aq/, reddit.com/r/ClaudeAI/comments/1ygkvgt/, reddit.com/r/ClaudeAI/comments/1yguixo/, reddit.com/r/ClaudeAI/comments/1yh4tp3/
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „All the models report what humans would need timewise, as that's the data they were trained on.“
- Volltext gelesen: ja (Newsletter), Threads nein
- Sicherheit: niedrig bis mittel – alles aus einer Ausgabe, daher keine „Stimmung“ im strengen Sinn, sondern Einzelthreads.
- Nutzen für den Nutzer: Claudes Zeitangaben als Maß für Umfang lesen, nicht als Zeitplan.

### 5. Agenten-Werkzeuge schreiben SSDs kaputt – Claude Code CLI laut Messung unauffällig (Primärquelle gelesen)
- Was: Ein Praktiker hat die Schreiblast seiner Agenten-Werkzeuge gemessen. Antigravity: 471,4 GiB physische Schreibzugriffe in einer untätigen 46-Stunden-Sitzung (anderswo 287 GB in 3,5 Stunden). Hermes unter Linux: 22,4-fache Schreibverstärkung, weil SQLite auf `synchronous=FULL` zurückfiel. OpenCode: 13,83 GB Datenbank mit 99,2 % leeren Seiten, nach `VACUUM` 110 MB. Claude Code CLI war sauber (nur angehängtes JSONL, kein Hintergrunddienst); Claude Desktop 0,5 GiB in 3,4 Tagen.
- Datum: 2026-12-14 (Blog, aktualisiert 12-15); Reddit-Thread in AINews vom 12-14 und 12-15
- Quellen: [carteakey.dev: Auditing my fleet for SSD wear](https://carteakey.dev/blog/auditing-my-fleet-for-ssd-wear/) – Praktiker mit eigener Messung (Primärquelle, abgerufen); [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/) und [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/) – Aggregator; Thread laut Newsletter, nicht geöffnet: reddit.com/r/LocalLLaMA/comments/1ykvws2/ (Aktivität 741 bzw. ~1.380)
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „Claude Code CLI is clean: append-only JSONL, no background write daemon, and `telemetry/` was 0 bytes.“
- Volltext gelesen: ja (Blog und beide AINews-Ausgaben), Thread nein
- Sicherheit: mittel bis hoch – eigene Messung mit Zahlen, von AINews zweimal aufgegriffen; aber ein einzelner Rechnerpark, nicht unabhängig wiederholt.
- Nutzen für den Nutzer: Für Claude Code kein Handlungsbedarf; wer daneben OpenCode/Hermes/Antigravity nutzt, sollte SSD-Verschleiß prüfen und `~/.claude` u. Ä. von Spotlight ausnehmen. Den im Thread genannten `npx skills add …`-Befehl NICHT ungeprüft ausführen (eigene Wertung; Fremdcode).

### 6. Messungen: Das Gerüst (Harness) bewegt Kosten und Ergebnis stärker als gedacht – drei neue Datenpunkte
- Was: (a) Vals „Harness Bench“: Gerüstwechsel änderte Punktzahlen nur innerhalb der Fehlermarge, die Kosten aber stark – GPT-6.2 Sol 1,33 $/Aufgabe auf Pi gegen 3,18 $ auf OpenCode. (b) Ein X-Post (@yb2698): dasselbe Modell (DeepSeek V4.1 Flash) erreicht auf 197 Aufgaben je nach Gerüst 43 % bis 73 % (20 Gerüste). (c) Artificial Analysis: rund 41 % ihrer `mini-swe-agent`-Läufe sprengten das 1M-Fenster, weil das Gerüst keine Kompaktierung hat. Das ist neu gegenüber dem bereits berichteten HarnessTax-Befund (dort: ungenutzte Werkzeuge als Kostentreiber). (a) und (b) widersprechen sich teils beim Einfluss auf die Punktzahl.
- Datum: AINews 2026-12-14 (a) und 2026-12-15 (b, c)
- Quellen: [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/), [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/) – Aggregator; dort zitierte X-Posts (nicht geöffnet): x.com/ValsAI/status/2132641253888315603, x.com/yb2698/status/2132835919971676653, x.com/ArtificialAnlys/status/2132946751778955542
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „swapping harnesses changed scores within margin of error but changed cost sharply“
- Volltext gelesen: ja (AINews), Primärquellen nein – eine Suche nach einer Vals-Seite zu „Harness Bench“ blieb ohne Treffer
- Sicherheit: mittel – drei unabhängige Messende zeigen in dieselbe Richtung, aber alles nur aus zweiter Hand; Methodik unbekannt.
- Nutzen für den Nutzer: Benchmark-Ranglisten ohne Angabe von Gerüst und Kompaktierung mit Vorsicht lesen; für lange Läufe ist Kompaktierung kein Luxus, sondern Voraussetzung.

### 7. Muster: Delegieren schlägt Routen; Parallel-Werkzeugaufrufe halbieren Laufzeit (Herstellerangaben)
- Was: Perplexity berichtet, ein starkes Modell, das Teilaufgaben an ein billigeres delegiert, schlage Router mit denselben zwei Modellen um rund 12 Punkte bei unter der Hälfte der Kosten. DeepSeek gibt für V4.1-Flash-1214 an, parallele Werkzeugaufrufe hätten die Aufgabenzeit von etwa 47 auf etwa 22 Minuten gesenkt; ein Kommentator sieht den Engpass in der Werkzeugschleife (anhalten, auf Gerüst warten, weiter) und merkt an, Modelle arbeiteten ohne Aufforderung oft sequenziell.
- Datum: AINews 2026-12-14
- Quellen: [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/) – Aggregator; zitierte X-Posts (nicht geöffnet): x.com/perplexity_ai/status/2132549608811421988, x.com/arena/status/2132634267545133194
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „a strong model delegating subtasks to a cheaper one beat routers using the same two models by ~12 points at under half the cost“
- Volltext gelesen: ja (AINews), Primärquellen nein
- Sicherheit: niedrig bis mittel – Herstellerangaben, eine Sekundärquelle. Ergänzt das bereits berichtete Router-Thema um ein Gegenmuster.
- Nutzen für den Nutzer: Spricht für das Claude-Code-Muster „starkes Hauptmodell + günstigere Subagenten“ und dafür, unabhängige Lese-/Suchaufrufe ausdrücklich parallel anzufordern (eigene Wertung).

### 8. Fehlschläge bei Dauerläufen: mehr Ausdauer, schlechteres Aufhören – und Prüfungen, die nicht scheitern können
- Was: Zum „Persistent mode“ von GPT-6.3 Astra (eine Aufgabe bis 24 Stunden) hält AINews fest: laut Systemkarte hilft mehr Ausdauer bei Blockaden, verschlechtert aber das Erkennen, wann Schluss ist; Token-Verbrauch etwa verdoppelt; Nutzer berichten von verbranntem Kontingent und Zielabweichung über Nacht. Vals-Ratschlag: überprüfbare Arbeit geben und Prüfungen bereitstellen, die wirklich fehlschlagen können – Beispiel: Modell fand die richtige Periode eines veränderlichen Sterns und verdoppelte sie dann, weil die Prüfung auf beide Antworten gleich gut passte. BackOfficeBench: Spitzenmodelle bestehen 56 % einzelner Tage, aber nur 0–10 % ganzer mehrtägiger Abläufe.
- Datum: AINews 2026-12-11 und 2026-12-15
- Quellen: [AINews 2026-12-11](https://latent.space/p/ainews-template-substack-style-c0d3c3f9f64c1b07/), [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/) – Aggregator; zitierte X-Posts (nicht geöffnet): x.com/m__dehghani/status/2131523056250290532, x.com/ValsAI/status/2131520089258434907, x.com/ValsAI/status/2131520098515243497, x.com/jerryjliu0/status/2132881442778796503
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „Give it verifiable work, start at High effort, and provide checks that can actually fail“
- Volltext gelesen: ja (AINews), Primärquellen nein
- Sicherheit: mittel – mehrere unabhängige Stimmen in zwei Ausgaben, aber zweite Hand; betrifft ein OpenAI-Modell, das Muster ist nach meiner Einschätzung übertragbar.
- Nutzen für den Nutzer: Für lange Claude-Code-Läufe Abbruchkriterium und Budget vorgeben und Tests so bauen, dass eine falsche Lösung sie sicher rot färbt.

### 9. Claude Code laut AINews: Kompaktierung im Hintergrund vorberechnet, `/eval-builder`, Sprachmodus
- Was: Laut AINews (Verweis auf @ClaudeDevs) wird die automatische Kompaktierung jetzt im Hintergrund vorberechnet – etwas mehr Planverbrauch gegen weniger Wartezeit. Neu genannt: `/eval-builder` (macht aus früheren fehlerverursachenden PRs einen Test für `/code-review`), `/claude-api build-eval` und `/claude-api hillclimb`, Sprachgespräche in Claude Code (Beta, Desktop/Web). Echte Neuigkeit gegenüber dem bereits berichteten 400k-Schwellenwert ist nur das Vorberechnen. Offizielle Bestätigung gehört zu Scout 1.
- Datum: AINews 2026-12-14 (Kompaktierung, `/eval-builder`) und 2026-12-15 (Sprache, `/claude-api`-Abläufe)
- Quellen: [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/), [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/) – Aggregator; zitierte offizielle X-Posts (nicht geöffnet): x.com/ClaudeDevs/status/2132513194094846332, x.com/ClaudeDevs/status/2132635379463537078, x.com/ClaudeDevs/status/2132951643415367772
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „now precomputed in the background, trading slightly more plan usage for less waiting“
- Volltext gelesen: ja (AINews), offizielle Posts nein
- Sicherheit: mittel – Aggregator verweist auf offizielles Konto, von mir nicht gegengeprüft.
- Nutzen für den Nutzer: Leicht höherer Planverbrauch durch Vorab-Kompaktierung erklärt sich damit; `/eval-builder` lohnt einen Blick, sobald das Projekt eigene Fehler-PRs hat.

### 10. Lokale Modelle für Agenten: DeepSeek-V4.1-Flash-1214 und Werkzeugaufruf-Feinschliff für Qwen4
- Was: DeepSeek-V4.1-Flash-1214 (2026-12-14, offene Gewichte, API-Preis unverändert) meldet Terminal-Bench 4.1 61,1 statt 32,3. Artificial Analysis misst dort aber nur 53 %, FrontierCode-AA unverändert 28 %, Kosten je Aufgabe +43 % auf 0,86 $; das Modell verbraucht sehr viele Denk-Token (über 32.768 bei 40 von 49 Prompts). Ein Nutzer berichtet in einem Kommentar von gesunkenen Gesamtkosten mit DeepSeek Flash in Claude-Code-Abläufen über OpenRouter (Einzelstimme). Zu Qwen4-35B-A3B (Modell bereits berichtet) neu: Feinabstimmung „Unbound v1.4“ meldet Werkzeugaufruf-Trefferquote 87,0 % → 91,7 % (Eigenangabe); ein Vergleich Qwen3.8 gegen Qwen4 zeigt einen Lauf, der die Tests bestand, aber falsch implementiert war (n=1).
- Datum: 2026-12-14 (DeepSeek), AINews 2026-12-14/15
- Quellen: [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/), [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/) – Aggregator; Threads laut Newsletter, nicht geöffnet: reddit.com/r/LocalLLaMA/comments/1ykl0uz/, reddit.com/r/LocalLLaMA/comments/1yksldr/, reddit.com/r/LocalLLaMA/comments/1yjxrwr/, reddit.com/r/Qwen_AI/comments/1yk927g/
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „Commenters questioned AA's Terminal Bench score, which they say is far below DeepSeek's own reported result.“
- Volltext gelesen: ja (AINews), Threads/Modellkarte nein
- Sicherheit: mittel für die Veröffentlichung (zwei Ausgaben, mehrere Threads); niedrig für die Benchmarkwerte (Herstellerangabe gegen abweichende Fremdmessung).
- Nutzen für den Nutzer: Als günstiges Zweitmodell für Nebenaufgaben beobachten; Herstellerzahlen nicht ungeprüft übernehmen – „Tests grün“ heißt nicht „richtig gelöst“.

### 11. Kurz notiert (zweite Hand, nur AINews)
- Was: (a) MemCtrl-Paper: ChatGPT und Claude geben vom Nutzer gesperrte Erinnerungen in 39–65 % kontrollierter Fälle preis. (b) HackBench 1.2: die besten Monitore für Belohnungs-Tricksereien irren in 32 % der Fälle. (c) Gemeldeter Google-Plan: Fremd-Agenten verlieren ab 2027-02-01 den direkten Zugriff auf Gmail-/Kalender-/Drive-APIs und müssen über Googles MCP-Server oder die Workspace-CLI. (d) r/LocalLLM-Kommentar: ein als Ein-Modell-Demo gezeigter Lauf nutzte Fable 5.2 als Orchestrator – Forderung nach Offenlegung.
- Datum: AINews 2026-12-11 (d), 2026-12-14 (a, b), 2026-12-15 (c)
- Quellen: [AINews 2026-12-14](https://latent.space/p/ainews-template-substack-style-6ccd999f58f86e89/), [AINews 2026-12-15](https://latent.space/p/ainews-template-substack-style-bd107cc9b44bc123/), [AINews 2026-12-11](https://latent.space/p/ainews-template-substack-style-c0d3c3f9f64c1b07/) – Aggregator; zitierte Posts nicht geöffnet (x.com/omarsar0/status/2132497850097643758, x.com/jaseweston/status/2132514787548434565, x.com/mark_k/status/2132880201855988126)
- Beleg im Wortlaut (laut Abruf-Zusammenfassung): „ChatGPT and Claude leak user-restricted memories in 39–65% of controlled cases“
- Volltext gelesen: ja (AINews), Primärquellen nein
- Sicherheit: niedrig – je eine Sekundärquelle; (c) ist ausdrücklich ein „gemeldeter Plan“.
- Nutzen für den Nutzer: (a) Nichts Vertrauliches in Modell-Erinnerungen ablegen; (c) relevant, falls Agenten Gmail/Drive direkt per API ansprechen.

## Quellenregister

Newsletter-Ausgaben im Zeitraum:
- The Daily Claude: **eine** Ausgabe im Zeitraum (2026-12-10, abgerufen). Keine Ausgabe 12-16/12-17 im Archiv sichtbar. 2026-12-03 nur als Vergleich abgerufen (außerhalb).
- Latent Space AINews: sechs Ausgaben laut Archiv (12-09 ×2, 12-11 ×2, 12-14, 12-15). Abgerufen: 12-09 „Nano Banana 3“ (Dateline 12-08, Inhalt weitgehend vor dem Zeitraum und bereits berichtet – HarnessTax, AGENTS.md, Router; keine eigenen Funde daraus), 12-11 „GPT-6.3 Astra“, 12-14 „Skydive“, 12-15 „GPT-6.3 Unshreds“. Nicht abgerufen: 12-09 „Muse“, 12-11 „TRACE Act“.

Treffer je Subreddit im Zeitraum (alle indirekt):
- r/ClaudeAI: **ja** (Daily Claude 12-10; ein Thread in AINews 12-11)
- r/ClaudeCode: **ja** (Daily Claude 12-10)
- r/Anthropic: **nein** (in keiner abgerufenen Ausgabe vertreten)
- r/LocalLLaMA: **ja** (AINews 12-11, 12-14, 12-15)
- r/ChatGPTCoding: **nein** (in AINews nur als Überschrift ohne Thread)
- r/AI_Agents: **nein**
- r/LLMDevs: **nein**
- Zusätzlich in AINews vertreten: r/LocalLLM, r/Qwen_AI, r/DeepSeek, r/OpenAI, r/singularity, r/Bard, r/GeminiAI.

## Neue Quellen entdeckt
- carteakey.dev, https://carteakey.dev/blog/auditing-my-fleet-for-ssd-wear/ – Praktiker-Blog mit nachvollziehbaren Messungen an Agenten-Werkzeugen (inkl. Claude Code).
- eSecurity Planet, https://www.esecurityplanet.com/ – frei abrufbare Sicherheits-Presse; als zweite Quelle für Anthropic-Richtlinienänderungen brauchbar.
- Latent Space Archivseite, https://latent.space/archive – listet Ausgaben mit Datum und URL in einem Abruf; deutlich sparsamer als der Feed.
- Hinweis: AINews-URLs heißen seit 12-11 `ainews-template-substack-style-<hash>` – nicht aus dem Titel ableitbar, immer über das Archiv holen.

## Zugangsprobleme & was nicht funktioniert hat
- Reddit nicht direkt erreichbar (wie vorgegeben, nicht umgangen). Alle Reddit-Angaben stammen aus Newslettern; Stimmenzahlen sind Momentaufnahmen des Newsletters.
- r/Anthropic, r/AI_Agents, r/LLMDevs, r/ChatGPTCoding: in den erlaubten Quellen keinerlei Abdeckung – strukturelle Lücke, nicht „nichts los“.
- Für das Hauptstimmungsthema (Opus-5.5-Qualität) keine unabhängige Zweitquelle aus dem Zeitraum gefunden; nur eine zweite Ausgabe desselben Newsletters. Suchtreffer dazu waren aus Sept./Okt. 2026.
- techspot.com: HTTP 403 (nicht umgangen); eSecurity Planet stattdessen abgerufen. BBC-Artikel (per HN im Newsletter genannt) in der Suche nicht gefunden.
- X-Posts (Vals, Artificial Analysis, ClaudeDevs, Perplexity) nicht geöffnet; Suche nach einer Vals-Seite zu „Harness Bench“ ohne Treffer – Fund 6 bis 9 bleiben zweite Hand.
- Bemerkenswert und nicht befolgt: Daily Claude 12-03 nennt einen Thread über einen MCP-Server, der Bot-Prüfungen für Reddit umgeht – laut Auftrag ausgeschlossen.
- Tool-Aufrufe: 17 von 20 (3 freie Suchen, kein Feed-Abruf).

## Ergiebige Suchanfragen
- `Anthropic blocks Claude cryptanalysis encryption restrictions BBC` – ergiebig (viele Presseberichte, 12-08/12-09).
- `Opus 5.5 degraded quality complaints Claude users December 2026` – nur ältere Treffer; zeigt, dass das Thema seit Ende September läuft, aber nichts aus dem Zeitraum.
- `Vals AI "Harness Bench" coding agent harness cost per task` – kein Treffer zur Primärquelle; Nebenfund: The-New-Stack-Artikel zu Gerüstkosten (Datum unklar, nicht abgerufen).
- Direktabruf statt Suche war am ergiebigsten: Archivseiten von Daily Claude und Latent Space.
