# Lehren aus früheren Läufen

Vom Agenten gepflegt (RUNBOOK 7.2). Max. 40 Einträge, konkret und überprüfbar.

- 2026-12-01 (Einrichtung): `WebSearch` mit `allowed_domains: ["x.com","twitter.com"]` liefert Post-URLs mit Anriss; Treffer sind zeitlich gemischt → Datum immer prüfen.
- 2026-12-01 (Einrichtung): `reddit.com` ist ohne API-Zugangsdaten nicht abrufbar (403) und in `WebSearch` als Domain gesperrt. Nicht umgehen.
- 2026-12-01: Web-Fetch auf x.com (Posts, Profile, Communities) liefert immer HTTP 402. Nicht versuchen; Post-Datum aus der Status-ID (Snowflake) errechnen statt der Suchzusammenfassung zu trauen.
- 2026-12-01: X-Suche nach Kontonamen bringt fast nur Altes (7 von 10 Praktiker-Konten ohne Treffer). Ergiebig sind exakte Zitate aus frischen Ankündigungen und ein Handle pro Anfrage; `OR` über mehrere Handles funktioniert nicht.
- 2026-12-01: Die ergiebigsten Quellen waren offizielle Seiten mit Datum: platform.claude.com Release Notes, support.claude.com Release Notes, claude.com/blog-Index, Claude-Code-Changelog (raw). Damit beginnen, X nur zur Ergänzung.
- 2026-12-01: Einziger brauchbarer indirekter Reddit-Weg: Newsletter „The Daily Claude“ (Kern-Subreddits) und Latent Space AINews (r/LocalLLaMA). Allgemeine Suchen nach „r/<sub> … <Monat>“ liefern nur Altes. Reddit-Spiegel (z. B. r.datuan.dev) nicht aufrufen.
- 2026-12-01: HN-Algolia mit `numericFilters=created_at_i>` ist zuverlässig; im Report den Einzelbeitrag (`news.ycombinator.com/item?id=`) zitieren, nicht den Suchlink (Judge-Abzug bei Zitatgenauigkeit).
- 2026-12-01: Der Verifier fand über HN zusätzliche Belege (Presse-Titel, X-Post des Sprechers), die in keinen Findings standen → Judge-Abzug. Verifier-Zusätze müssen als Findings-Datei abgelegt werden.
- 2026-12-09 (ersetzt 12-01): 4 Scouts + Verifier + Judge liefen ohne Abbruch durch. Scouts brauchen real 14–19 Aufrufe (Richtwert 10 wird nie gehalten, Maximum 20 schon). Aufteilung beibehalten: (1) offizielle Seiten + X offiziell, (2) Praktiker/X + Blogs, (3) Reddit indirekt + Agenten, (4) HN + Gegenprüfung; Entdeckung nur monatlich.
- 2026-12-01: Vom Scout übernommene Wertungen („billigste Maßnahme“, „kein Sabotage-Beleg“) hat der Verifier als unbelegt beanstandet. Eigene Einschätzungen im Report ausdrücklich als solche kennzeichnen.
- 2026-12-01: Der Judge bemängelte Wiederholungen (dasselbe Thema in 60-Sekunden-Block, Detailteil und Stimmung) und zu viel Team-/Enterprise-Detail für einen Einzelnutzer.
- 2026-12-09: WebFetch fasst den Claude-Code-Changelog zusammen und schneidet nach 100.000 Zeichen ab; zwei Abrufe lieferten für denselben Eintrag verschiedene Wortlaute (Judge-Abzug). Changelog-Abschnitte je Version im Rohtext per `curl` + Textsuche lesen.
- 2026-12-09: The Daily Claude erscheint nur donnerstags (eine Ausgabe je Lauf, vom Anfang des Zeitraums); AINews liefert den Rest, kostet aber einen Abruf je 100.000 Zeichen Feed. Zwei Threads aus derselben Newsletter-Ausgabe zählt der Judge nicht als „unabhängige Stimmen“.
- 2026-12-09: Beste X-Anfrage des Laufs war ein Serien-Titel als exaktes Zitat (`adocomplete "Advent of Claude 2026" Day`). Die Kernkonten @bcherny, @addyosmani, @_catwu, @swyx, @lydiahallie, @noahzweben brachten zum zweiten Mal nichts – höchstens je eine Anfrage, sonst Budget für Blogs nutzen.
- 2026-12-09: Der Verifier hat mit einem Doku-Abruf (tools-reference) eine HN-Aufregung richtiggestellt. Bei HN-Vorwürfen zu Claude-Code-Verhalten gleich den Scout die offizielle Doku prüfen lassen.
- 2026-12-09: Prüfung der Änderungen vom 02.12.: Verifier-Findings-Datei funktioniert (Judge fand keine unbelegte Aussage); HN-Einzelbeiträge wurden zitiert; Wiederholungen nicht mehr bemängelt. Die Zielnoten (Zitate ≥ 0,85, Nutzen ≥ 0,85) wurden aus anderen Gründen verfehlt – Änderungen bleiben.
- 2026-12-09: Judge-Abzug bei Nutzen für Hype-Themen (Krypto-Erklärung, Mathe-Gerüchte, „Model 4“) und für Vorbehalts-Klammern in jedem Satz. Vorbehalte je Abschnitt einmal bündeln.
