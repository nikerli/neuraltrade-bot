# Changelog der Selbst-Updates

Jede Prozess-Änderung des Agenten: Datum · was · warum · woran der Erfolg gemessen wird.

- 2026-12-01 · Ersteinrichtung.
- 2026-12-02 · Budget gesenkt (4 Scouts à 10 Aufrufe, max. 1 Nachrunde, Obergrenze 9 Agenten) und Wiederaufnahme unfertiger Läufe bis 3 Tage erlaubt · Der erste Lauf brach nach Scouts, Entwurf und Verifier am 5-Stunden-Nutzungslimit ab · Erfolg: Lauf endet mit Judge-Noten und Status `done`.
- 2026-12-02 · `prompts/verifier.md`: Verifier legt zusätzliche Belege als `findings/<datum>-verifier.md` ab · Judge zog ab, weil Verifier-Zusätze nicht in den Findings standen · Erfolg: Judge meldet im nächsten Lauf keine Report-Aussage ohne Findings-Beleg.
- 2026-12-02 · `prompts/scout.md`: HN-Funde mit Einzelbeitrags-URL zitieren · Judge-Abzug bei Zitatgenauigkeit (0,8) wegen pauschaler Suchlinks · Erfolg: Zitatgenauigkeit ≥ 0,85.
- 2026-12-02 · `prompts/report-template.md`: jedes Thema nur einmal ausführen, Team/Enterprise höchstens ein Satz · Judge-Abzug bei Nutzen (0,8) wegen Wiederholungen · Erfolg: Nutzen ≥ 0,85 und kürzerer Report.
