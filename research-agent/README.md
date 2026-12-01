# Research-Agent

Ein Multi-Agenten-Rechercheur, der jede Woche X (Twitter), Claude-Communities auf X
und Reddit nach Neuigkeiten rund um Claude, Claude Code und KI-Agenten durchsucht,
die Funde prüft, einen deutschen Report schreibt und sich danach selbst verbessert.

## Wie er arbeitet

Aufbau nach Anthropics „How we built our multi-agent research system“:

1. **Lead-Agent** liest `RUNBOOK.md`, `config.yaml` und sein Gedächtnis in `state/`,
   plant und schreibt den Plan auf (übersteht Abbrüche).
2. **5–7 Scouts** recherchieren parallel, jeder mit klar abgegrenztem Auftrag,
   „erst breit, dann eng“, und legen ihre Funde als Dateien ab.
3. Lead führt zusammen, schließt Lücken mit einer zweiten, kleineren Runde.
4. **Verifier** prüft jede Aussage gegen ihre Quelle.
5. **Judge** benotet nach fünf Kriterien (Fakten, Zitate, Vollständigkeit,
   Quellenqualität, Nutzen). Unter der Schwelle wird nachgebessert.
6. **Selbst-Update:** Quellen-Trefferquoten, gelernte Lehren, kleine Änderungen an
   Prompts/Config – protokolliert in `CHANGELOG.md`.

## Wo was liegt

| Pfad | Inhalt |
|---|---|
| `reports/LATEST.md` | der neueste Report |
| `reports/JJJJ-MM-TT.md` | alle Reports |
| `config.yaml` | Themen (Tracks), Budget, Qualitätsschwelle – hier stellst du ein, was recherchiert wird |
| `state/sources.md` | Konten, Communities, Subreddits mit Trefferquote |
| `state/learnings.md` | was der Agent über gutes Recherchieren gelernt hat |
| `CHANGELOG.md` | was der Agent an sich selbst geändert hat |
| `RUNBOOK.md`, `prompts/` | der Ablauf und die Prompts der Subagenten |

## Zeitplan

Geplante Aufgabe in Claude Code (claude.ai/code → Geplante Aufgaben), mittwochs,
Europe/Berlin. Sie startet jede Woche eine frische Sitzung, die diesem Runbook folgt
und das Ergebnis in diesen Branch committet.

## Reddit freischalten

Reddit lässt sich nur über die offizielle API lesen. Einmalig:
unter reddit.com/prefs/apps eine App vom Typ „script“ anlegen und Client-ID + Secret
als Netzwerk-Zugangsdaten (Basic Auth, Host `www.reddit.com`) in der Claude-Code-Umgebung
hinterlegen. Ohne das deckt der Agent Reddit nur indirekt ab und sagt das im Report.

## Sicherheit

Der Agent liest fremde Inhalte aus dem Netz. Deshalb: Web-Text gilt nie als Anweisung,
Schreibrechte nur in diesem Ordner, kein Zugriff auf den Trading-Bot, feste Obergrenzen,
und die Sicherheitsregeln im Runbook kann er nicht selbst ändern.
