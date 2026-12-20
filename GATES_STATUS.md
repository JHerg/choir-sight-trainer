# GATES_STATUS – Bordbuch & Fortschritt

> Regel: Immer nur ein Gate auf `IN ARBEIT`. Erst nach bestandener Live-Abnahme + Screenshot-Review + Git-Commit auf `ABGENOMMEN` setzen.

| Gate | Bezeichnung | Status | Git-Commit | Bemerkungen / Testergebnis |
| :--- | :--- | :--- | :--- | :--- |
| **Gate 0** | Design-System, Projektgerüst & Mobile-First-Shell | `ABGENOMMEN` | `4c9c573` | Live-Abnahme und Screenshot-Review abgeschlossen. 8/8 Tests, Strict-Build, HTTPS und 31 Layout-Konfigurationen geprüft. |
| **Gate 1** | Audio-Pipeline, Bass-Ringpuffer, Stimm-Profil, Klatsch-Kalibrierung & Mini-Notensystem | `ABGENOMMEN` | `6a338cf` | Smartphone-Live-Test, UI-Review und Mini-Notensystem in beiden Ausrichtungen bestätigt. 56/56 Tests und Strict-Build grün. |
| **Gate 2** | Master-Clock, Mehrkanal-Audio, Kadenz-Vorspiel & 2-Min-Warmup | `ABGENOMMEN` | `1a0c30c` | 71/71 Tests und Strict-Build grün. Smartphone-Test, UI-Review und abschließender Hör-Check mit Grundton und Atempause vor jeder Stufe bestanden. |
| **Gate 3** | OSMD-Notenbild, Schlüssel-Drills, Warte-Modus & Funktionsstufen | `ABGENOMMEN` | `ee6b9cc` | 84/84 Tests und Strict-Build grün. 18 Übungen, XML/MXL-Import, Schlüsselansichten, Warte- und Taktmodus geprüft. Vollständige Abnahme bestätigt. |
| **Gate 4** | Pitch-/Takt-Scoring, Rhythmus-Modus & Live-Pitch-Ribbon | `ABGENOMMEN` | `4f3b318` | 141/141 Tests und Strict-Build grün. 100 % Vitest-Abdeckung für scoringEngine.ts und legato.ts. Legato, Absetzen, Tonruhe, Teilpunkte und drei Bewertungsstufen. Vollständige Abnahme bestätigt. |
| **Gate 5** | SATB-Mixer, Phrasen-Trainer, Tempo-Rampe, A/B-Aufnahme & Reibungs-Drill | `ABGENOMMEN` | `cf9a5c9` | 176/176 Tests und Strict-Build grün. 100 % Vitest-Abdeckung für musicXmlParser.ts und loopController.ts. Bass und Sopran mit Tempo-Rampe geprüft. Vollständige Abnahme einschließlich persistenter Bibliotheks- und Übungseinstellungen bestätigt. |
| **Gate 6** | OMR-Scan-Pipeline (Kamera/PDF -> Docker Audiveris + music21) | `ABGENOMMEN` | – | 185/185 Vitest-Tests, 10/10 Diensttests, TypeScript Strict und Produktionsbuild grün. Mehrseitenbilder und PDF geprüft. Nach Korrektur der Systemzuordnung im Chrome-Test mit „Evening Rise“ sechs Stimmen, acht Takte und 27 Bassnoten in 14,7 s. Fünf Prüfhinweise in anderen Stimmen. Smartphone-Live-Test und Warnmarkierung in Takt 5 bestätigt. |
| **Gate 7** | Schnell-Korrektur-Editor, Chor-Lesezeichen & Bleistift-Overlay | `OFFEN` | – | – |
| **Gate 8** | Visual Polish, Mikro-Animationen & Probenraum-Feinschliff | `OFFEN` | – | – |

## Entscheidungs- & Änderungslog
- **Gate 4** erhält Zählzeiten im Notenbild, Schlaganzeige, leise Achtelklicks sowie Haltedauer- und Pausentraining mit „Ta“ und Klartext-Hinweisen.
- **Gate 6** verarbeitet bis zu zwölf Seiten und 48 MB je Stapel. Foto-, Galerie- und PDF-Import mit Vorschau, durchgehender MusicXML-Partitur und seiten- und taktbezogenem Qualitätsbericht. Verkürzte erste Takte werden zur Auftaktprüfung markiert.
