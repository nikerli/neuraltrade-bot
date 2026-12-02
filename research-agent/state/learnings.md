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
- 2026-12-01: Scouts haben den Richtwert 15 durchweg überschritten (16–27 Aufrufe); 6 Scouts + Follow-up + Verifier + Judge sprengten das Nutzungslimit. Mit 4 Scouts planen: (1) offizielle Seiten + X offiziell, (2) Praktiker/X + Blogs, (3) Reddit indirekt + Agenten, (4) HN + Gegenprüfung; Entdeckung nur monatlich.
- 2026-12-01: Vom Scout übernommene Wertungen („billigste Maßnahme“, „kein Sabotage-Beleg“) hat der Verifier als unbelegt beanstandet. Eigene Einschätzungen im Report ausdrücklich als solche kennzeichnen.
- 2026-12-01: Der Judge bemängelte Wiederholungen (dasselbe Thema in 60-Sekunden-Block, Detailteil und Stimmung) und zu viel Team-/Enterprise-Detail für einen Einzelnutzer.
