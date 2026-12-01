# Findings: Scout 4 „reddit-umfeld“ – 2026-12-01

Zeitraum: 2026-11-24 bis 2026-12-01. Track: agenten.
**Alle Funde sind „Reddit indirekt“** (Reddit selbst war nicht erreichbar; Belege stammen aus Newslettern,
Presse und Aggregator-Zusammenfassungen). Thread-URLs, Autoren und Upvote-Zahlen konnten nicht am Original
geprüft werden.

Status je Subreddit:
- r/LocalLLaMA – existiert (in Latent Space AINews und VentureBeat namentlich zitiert); **Treffer: ja** (indirekt, Funde 1–4).
- r/AI_Agents – existiert (Verzeichniseintrag thehiveindex.com, viele Roundups); **Treffer: nur schwach** – Aggregator-Anrisse ohne Subreddit-Angabe, vermutlich von dort (Funde 5–7), nicht bestätigt.
- r/LLMDevs – Existenz in diesem Lauf nicht unabhängig belegt (keine Quelle nannte es); **Treffer: keine**.

## Funde

### 1. Qwen3.8-Vergleich: 7 lokale Builds, 54 echte Aufgaben, 378 autonome OpenCode-Läufe (Reddit indirekt)
- Was: Ein Nutzer hat 7 lokale Qwen3.8-Builds (27B dense vs. 125B Flash MoE) auf einer RTX 5090 mit 378 autonomen OpenCode-CLI-Läufen über 54 reale Aufgaben getestet. Flash MoE war insgesamt vorn, 27B dense stark bei reinem Coden/Schreiben; der kleinste Quant (IQ3_XXS, ca. 104 tok/s) war am schnellsten, aber mit spröden Fehlerbildern. Der Thread lief laut Newsletter in r/LocalLLM (Schwester-Sub, im LocalLLaMA-Block des Recaps).
- Datum: Newsletter-Ausgabe 2026-11-25; Thread-Datum unklar (kurz davor)
- Quellen: [Latent Space AINews – „Math Proofs Are Landing Faster Than We Can Read Them“](https://latent.space/p/ainews-math-proofs-are-landing-faster-than-we-can-read-them) – Aggregator/Newsletter (Reddit-Recap)
- Beleg im Wortlaut: „Benchmarked 7 local Qwen3.8 builds (27B dense vs 125B Flash MoE) on 54 real tasks…“
- Volltext gelesen: ja (Newsletter, per Abruf zusammengefasst); Reddit-Thread nein
- Sicherheit: mittel – seriöser Newsletter, aber Einzelmessung eines anonymen Nutzers; kein direkter Claude-Vergleich
- Nutzen für den Nutzer: Zeigt, wie man Agenten-Evals mit vielen autonomen Läufen statt Einzeltests aufsetzt, und dass aggressive Quantisierung bei Agentenläufen unzuverlässig wird.

### 2. „Songe“ – Open-Source-Engine, die ein lokales Modell im Leerlauf auf eigenen Agenten-Traces nachtrainiert (Reddit indirekt)
- Was: Lokaler Proxy für OpenAI-kompatible Agenten, der in Leerlaufzeiten einen kleinen LoRA-Adapter auf den eigenen Traces trainiert und ihn nur übernimmt, wenn er den bisherigen schlägt. Kommentatoren warnen vor katastrophalem Vergessen und nennen das Projekt ohne öffentliche Benchmark-Deltas „unproven“.
- Datum: Newsletter 2026-11-25; Thread-Datum unklar
- Quellen: [Latent Space AINews 2026-11-25](https://latent.space/p/ainews-math-proofs-are-landing-faster-than-we-can-read-them) – Aggregator/Newsletter
- Beleg im Wortlaut: „Songe: open-source engine that fine-tunes your local model on your traces while your machine is idle“
- Volltext gelesen: ja (Newsletter); Projektseite/Thread nein
- Sicherheit: niedrig bis mittel – Existenz des Threads belegt, Wirksamkeit unbelegt
- Nutzen für den Nutzer: Beobachten, nicht einsetzen – interessantes Muster (Traces als Trainingsdaten), aber ohne Messwerte.

### 3. Ternary-Bonsai-2.5-27B: ~1,76 Bit/Gewicht, 5,93 GB, lokaler Coding-Agent auf 8 GB VRAM (Reddit indirekt)
- Was: PrismML veröffentlichte einen ternären Quant (5,93 GB statt 53,8 GB FP16, 262K Kontext); Herstellerangabe: Tool-Calling nahe FP16. Ein Nutzer meldete 13/13 versteckte Coding-Tests auf einem RTX-5060-Laptop mit 8 GB VRAM. Offen: Der nötige Quant-Typ ist noch nicht in llama.cpp upstream, es braucht PrismMLs eigenen Build.
- Datum: Newsletter 2026-11-25; Thread-Datum unklar
- Quellen: [Latent Space AINews 2026-11-25](https://latent.space/p/ainews-math-proofs-are-landing-faster-than-we-can-read-them) – Aggregator/Newsletter
- Beleg im Wortlaut: „Ternary-Bonsai-2.5-27B-GGUF“ (r/LocalLLaMA, Aktivität 490)
- Volltext gelesen: ja (Newsletter); Hugging-Face-Karte/Thread nein
- Sicherheit: niedrig bis mittel – Leistungsangaben vom Hersteller plus ein Einzelbericht
- Nutzen für den Nutzer: Möglicher billiger lokaler Sub-Agent für einfache Tool-Aufgaben; erst nach unabhängigen Tests ernst nehmen.

### 4. GLM-5.4 (Z.ai): Kritik aus r/LocalLLaMA, Tester: „nowhere near Opus 5.5“ (Reddit indirekt)
- Was: VentureBeat berichtet über GLM-5.4 (Loop-Transformer, 1M Kontext, Gewichte erst „nach Safety-Hardening“ angekündigt). Ein Reddit-Poster kritisiert das Modell außerhalb von Coding und bemängelt, dass etwa die Hälfte der Reasoning-Kette für Zulässigkeitsprüfungen draufgeht. Ein Tester nennt es „nowhere near Opus 5.5“; in KingBench 4 Platz 7 und 431 Min. gegenüber 109 Min. für Gemini 4 Neon. Im Launch-Post fehlen Coding-Benchmarks.
- Datum: Artikel 2026-11-23 (**ein Tag vor dem Zeitraum**); Reddit-Reaktionen Datum unklar
- Quellen: [VentureBeat – Z.ai's GLM-5.4 aims to match models up to four times its size…](https://venturebeat.com/technology/z-ais-glm-5-4-aims-to-match-models-up-to-four-times-its-size-by-running-28-layers-twice) – Tech-Presse; ergänzend [Latent Space AINews 2026-11-25](https://latent.space/p/ainews-math-proofs-are-landing-faster-than-we-can-read-them) („Glm 5.4 out“, dort aus r/SillyTavernAI)
- Beleg im Wortlaut: „nowhere near Opus 5.5“
- Volltext gelesen: ja (Artikel, per Abruf zusammengefasst)
- Sicherheit: mittel – Presse belegt, Reddit-Stimme nur paraphrasiert, Einzelmeinungen
- Nutzen für den Nutzer: Kein Anlass, für Agentenarbeit von Claude wegzuwechseln; GLM-5.4 ist langsam und braucht viele Schritte.

### 5. Thread „Silent failure modes in multi-step AI agents“ (Reddit indirekt)
- Was: Ein Reddit-Thread sammelt Fälle, in denen mehrstufige Agenten ohne Fehler oder Exception durchlaufen, aber falsche Ergebnisse liefern; der Ersteller katalogisiert die Muster. Subreddit, Autor und Thread-URL nennt die Quelle nicht.
- Datum: 2026-11-27 (Datum des Aggregator-Eintrags)
- Quellen: [KBlip – Silent failure modes in multi-step AI agents](https://kblip.com/social/silent-failure-modes-in-multi-step-ai-agents-MYdrydE) – Aggregator (KI-Zusammenfassung)
- Beleg im Wortlaut: „completing without errors or thrown exceptions despite producing wrong results“
- Volltext gelesen: ja (Aggregator-Seite); Thread nein – einzelne Fehlermuster sind dort nicht aufgeführt
- Sicherheit: niedrig – nur Aggregator, Subreddit unbestätigt
- Nutzen für den Nutzer: Erinnerung, bei eigenen Agenten das Ergebnis zu prüfen (Verifier je Aktion), nicht nur den Exit-Status.

### 6. „Your first AI agent fails because you build too much“ (Reddit indirekt)
- Was: Reddit-Beitrag (laut Aggregator von „Ganesh_1602“): Erste Agenten scheitern an zu viel Umfang; Rat: eine Aufgabe, ein bis zwei Tools, an ca. 10 echten Beispielen testen, protokollierte Fehler einzeln beheben. Ein 8-Tool-Agent sei Chaos gewesen, der Ein-Aufgaben-Agent lief vom ersten Tag an.
- Datum: 2026-12-01 (laut Suchanriss)
- Quellen: [AGI Hunt – Your first AI agent fails because you build too…](https://agihunt.info/en/p/1a2304ec9aadf8ae7577c54fdb5) – Aggregator
- Beleg im Wortlaut: „Ganesh_1602 · reddit · 2026-12-01“
- Volltext gelesen: nein (nur Suchanriss; Seite lieferte 403)
- Sicherheit: niedrig – anonymer Erfahrungsbericht, nur über Suchanriss, Subreddit unbestätigt
- Nutzen für den Nutzer: Bekannter, aber brauchbarer Grundsatz für neue Claude-Code-Projekte: klein anfangen, Fehler loggen, schrittweise erweitern.

### 7. Agenten in echten Abläufen = Software-Engineering; Memory-Übergaben brechen zuerst (Reddit indirekt)
- Was: Zwei weitere Reddit-Beiträge laut Aggregator: (a) Agenten in reale Workflows zu bringen sei vor allem Software-Engineering – das Modell entscheidet, normale Software übernimmt Berechtigungen, Validierung, Retries, Recovery; (b) in einem Produktions-Setup brachen zuerst die Memory-Übergaben zwischen Agenten, nicht Auth oder Kosten.
- Datum: (a) 2026-11-30 laut Suchanriss; (b) „etwa einen Tag früher“ – Datum unklar
- Quellen: [AGI Hunt – Putting agents in real workflows is mostly…](https://agihunt.info/en/p/1a22bd94c23caedb1570cc5e3f0) – Aggregator; [AGI Hunt – What breaks first in production AI agents?…](https://agihunt.info/en/p/1a22dcae00f098863801787607b) – Aggregator
- Beleg im Wortlaut: Suchanriss: „Putting agents in real workflows is mostly…“ / „What breaks first in production AI agents?…“
- Volltext gelesen: nein (nur Suchanriss; Zuordnung der beiden URLs zu (a)/(b) aus den Titeln abgeleitet)
- Sicherheit: niedrig – anonyme Aussagen, nur Suchanriss
- Nutzen für den Nutzer: Bestätigt das Muster „deterministische Hülle um das Modell“ und warnt vor impliziter Zustandsweitergabe zwischen Sub-Agenten.

### Randnotiz (kein eigener Fund, Reddit indirekt)
- NVIDIA Nemotron-Labs-Image-30B-A3B (offene Gewichte, Eval-Harness noch nicht freigegeben, „Will be released upon legal clearance.“) – Bildmodell, für den Track „agenten“ kaum relevant. Quelle: [Latent Space AINews 2026-11-25](https://latent.space/p/ainews-math-proofs-are-landing-faster-than-we-can-read-them).
- Im selben Newsletter verweist der Qwen-Benchmark auf ein „FrontierHarness“-Eval mit OpenCode bei ca. 50 % Pass – nicht weiter geprüft.

## Neue Quellen entdeckt
- Latent Space AINews, https://latent.space/ (Feed: https://latent.space/feeds/all.xml) – tägliche Ausgaben mit Reddit-Recap (r/LocalLLaMA, r/LocalLLM, teils r/ClaudeAI) samt Aktivitätszahlen; bester legitimer Ersatzweg für Reddit. Deckt r/AI_Agents und r/LLMDevs nicht ab.
- KBlip, https://kblip.com/ – Aggregator mit datierten Kurzfassungen von Reddit-Threads zu Agenten; dünn, ohne Thread-Links.
- AGI Hunt, https://agihunt.info/ – Aggregator mit datierten Kurzfassungen von Reddit-Beiträgen zu Agenten; in Suchanrissen brauchbar, Seitenabruf 403.

## Zugangsprobleme & was nicht funktioniert hat
- Reddit direkt: wie vorgegeben nicht versucht und nicht umgangen. Kein Thread wurde im Original gelesen; Thread-URLs fehlen durchgehend.
- agihunt.info: Abruf 403 – nicht umgangen, nur Suchanrisse verwendet (Funde 6, 7).
- r/LLMDevs: null Treffer über den Ersatzweg; r/AI_Agents: nur Aggregator-Anrisse ohne Subreddit-Nennung.
- Suchtreffer waren überwiegend alt (April/Mai 2026, v. a. dev.to-Roundups „10 trending Reddit posts“) – verworfen.
- Weitere AINews-Ausgaben des Zeitraums (26.11.–01.12.) wurden nicht gefunden; die geprüften Ausgaben waren vom 03.10. und 20.11. (außerhalb, verworfen). Ein Suchanriss erwähnt bösartige GGUF-Repos auf Hugging Face (Kopie auf Ollama noch am 29.11.) – Ausgabe nicht identifiziert, daher kein Fund; für den Lead evtl. nachprüfenswert.
- Ergänzende Praktiker-Blogs: nichts sicher im Zeitraum Datiertes gefunden (HPCWire-Beitrag zu Agenten in Produktion ist vom 10.11., PostHog vom 12.10.).
- Seiteninhalte wurden über ein Zusammenfassungsmodell gelesen; Zitate sind entsprechend kurz gehalten und nicht am Seitenquelltext gegengeprüft.

## Ergiebige Suchanfragen
- `Reddit LocalLLaMA users react new model release this week` (extended) → VentureBeat, Latent Space AINews
- `"Reddit" "r/AI_Agents" OR "r/LLMDevs" agent failure post viral December 2026` (extended) → KBlip, AGI Hunt
- `agihunt Reddit AI agents first agent fails` (extended) → datierte Aggregator-Anrisse
- Unergiebig: `r/<Subreddit> … November 2026` (standard) – liefert nur alte Roundups und undatierte Blogposts
