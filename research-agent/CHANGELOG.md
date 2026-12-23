# Changelog der Selbst-Updates

Jede Prozess-Änderung des Agenten: Datum · was · warum · woran der Erfolg gemessen wird.

- 2026-12-01 · Ersteinrichtung.
- 2026-12-02 · Budget gesenkt (4 Scouts à 10 Aufrufe, max. 1 Nachrunde, Obergrenze 9 Agenten) und Wiederaufnahme unfertiger Läufe bis 3 Tage erlaubt · Der erste Lauf brach nach Scouts, Entwurf und Verifier am 5-Stunden-Nutzungslimit ab · Erfolg: Lauf endet mit Judge-Noten und Status `done`.
- 2026-12-02 · `prompts/verifier.md`: Verifier legt zusätzliche Belege als `findings/<datum>-verifier.md` ab · Judge zog ab, weil Verifier-Zusätze nicht in den Findings standen · Erfolg: Judge meldet im nächsten Lauf keine Report-Aussage ohne Findings-Beleg.
- 2026-12-02 · `prompts/scout.md`: HN-Funde mit Einzelbeitrags-URL zitieren · Judge-Abzug bei Zitatgenauigkeit (0,8) wegen pauschaler Suchlinks · Erfolg: Zitatgenauigkeit ≥ 0,85.
- 2026-12-02 · `prompts/report-template.md`: jedes Thema nur einmal ausführen, Team/Enterprise höchstens ein Satz · Judge-Abzug bei Nutzen (0,8) wegen Wiederholungen · Erfolg: Nutzen ≥ 0,85 und kürzerer Report.
- 2026-12-09 · `RUNBOOK.md` Abschnitt 3: Claude-Code-Changelog im Rohtext per `curl` lesen statt per Web-Fetch · Judge-Abzug (Zitate 0,8, Quellen 0,7), weil der Changelog nur als abgeschnittene Zusammenfassung vorlag und zwei Abrufe sich widersprachen · Erfolg: Changelog-Zitate im nächsten Report wörtlich, kein „Liste abgeschnitten“.
- 2026-12-09 · `prompts/report-template.md`: Gerüchte-Abschnitt auf drei Ein-Satz-Punkte begrenzt · Judge-Abzug bei Nutzen (0,8) wegen zu viel Hype · Erfolg: Nutzen ≥ 0,85.
- 2026-12-09 · Prüfung der Änderungen vom 02.12.: alle drei beibehalten (Verifier-Datei wirkt; HN-Einzelbeiträge und „jedes Thema einmal“ nicht mehr bemängelt, Zielnoten aber aus anderen Gründen verfehlt).
- 2026-12-16 · `RUNBOOK.md` Abschnitt 3: Claude-Code-Doku als Markdown-Rohtext zur Gegenprüfung aufgenommen · Scout 4 hat damit zwei HN-Aufreger richtiggestellt (Hintergrund-Anfragen, Feedback-Entwürfe) · Erfolg: Behauptungen über Claude-Code-Verhalten im nächsten Report haben einen Doku-Beleg oder sind als ungeprüft markiert.
- 2026-12-16 · `prompts/report-template.md`: Nutzen-Test je Punkt und Zielumfang von etwa 900 Wörtern · Judge-Abzug bei Nutzen (0,8) wegen Länge und Punkten ohne Bot-Bezug · Erfolg: Nutzen ≥ 0,85.
- 2026-12-16 · Prüfung der Änderungen vom 09.12.: beide beibehalten (Rohtext-Changelog: alle Zitate vom Verifier bestätigt; Gerüchte-Grenze eingehalten).
- 2026-12-23 · `RUNBOOK.md` Abschnitt 3: eigene Zeile für Hacker News mit `search_by_date` und `curl -G --data-urlencode` · die bisherige URL gab roh HTTP 400, und die nützlichsten Beiträge (1–6 Punkte) fehlten in der Relevanz-Sortierung · Erfolg: HN-Scout braucht keinen Fehlversuch und liefert wieder Praxisfunde mit Messung.
- 2026-12-23 · `RUNBOOK.md` Abschnitt 5: Follow-up bevorzugt als Nachprüf-Scout an offiziellen Rohtext-Quellen · der Nachprüf-Scout hat fünf Lücken geklärt und zwei überzogene Aussagen richtiggestellt, Gesamtnote 0,86 · Erfolg: Quellenqualität und Zitatgenauigkeit bleiben ≥ 0,85.
- 2026-12-23 · Prüfung der Änderungen vom 16.12.: beide beibehalten (Doku-Gegenprüfung wirkt; Nutzen 0,85 erreicht, Längenziel verfehlt, bleibt bestehen).
- 2026-12-23 · (von Hand) Keine Nachrichten an andere Sitzungen mehr · Scouts und Lead meldeten sich per `send_message` bei der Einrichtungs-Sitzung und weckten sie mehrfach pro Lauf · Erfolg: nächster Lauf endet ohne Fremdnachricht.
