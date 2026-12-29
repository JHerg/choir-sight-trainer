# Chorraum

**Chorraum** ist dein ruhiger, offline-fähiger Probenraum und digitales Notenpult – für iPhone, iPad, Android und Computer. Ob zum entspannten Blättern im Konzert, zum ersten Reinschnuppern zu Hause oder zum Üben der eigenen Chorstimme:

- **Kein Konto, kein Risiko:** Alles läuft zu **100 % lokal auf deinem Gerät** – ohne Anmeldung, ohne Cloud und ohne KI-API beim Singen. Du kannst jederzeit frei ausprobieren, ohne etwas kaputtzumachen.
- **Direkt ausprobieren (GitHub Pages):** [https://jherg.github.io/choir-sight-trainer/](https://jherg.github.io/choir-sight-trainer/)
- **Aktuelle Version:** `1.24.0`

![Startseite von Chorraum mit Stimmlage, Auftrittskarte Direkt zum Notenständer, Weiterüben und den drei Werkzeugen](./docs/bilder/probenraum.webp)
*Dein Probenraum: Mit einem Tipp über **Direkt zum Notenständer** ins nächste Konzert, direkt weiterüben oder kurz anstimmen, einsingen und den eigenen Ton prüfen.*

![Partituransicht von Abend am Fluss mit ruhigem Notenpapier und Steuerleiste](./docs/bilder/partitur-ueben.webp)
*Notenpapier statt Techniker-Cockpit: anhören im Takt, auf den eigenen Ton warten, Stimmen mischen oder direkt in den Notenständer wechseln.*

---

## Dokumentation im Überblick

| Dokument | Zielgruppe | Inhalt |
| :--- | :--- | :--- |
| [Notenständer & Auftritt (einfache Anleitung)](docs/notenstaender.md) | Chormitglieder fürs Lesen & Blättern (seniorentauglich, ideal zum Ausdrucken) | Ohne Fachbegriffe: Startbildschirm, **Direkt zum Notenständer**, Blättern per Tipp/Fußpedal, Schrift groß stellen, direkt zu einem Takt springen, dunkle Ansicht, Auftritts-Datei öffnen & „Keine Panik“-Hilfe. |
| [Schnelleinstieg](docs/schnelleinstieg.md) | Neueinsteiger:innen (ideal zum Teilen in der Chorgruppe) | In 3 Minuten startklar: Stimmlage, 3-Reiter-Bibliothek, Übungsmodi, Werkzeuge, „Kurz erklärt“-Glossar & Wegweiser. |
| [Handbuch](docs/handbuch.md) | Sänger:innen & Chorleitung | Alle Funktionen nach Alltagssituationen: Probenraum, 3-Reiter-Bibliothek & Mappen, Mixer, Bleistift & Stempel, Notenständer inkl. Zählhilfe & Ausrollen, Druck/PDF, Editor, **Praxis-Rezept zum Abtippen** & Spickzettel. |
| [Architektur & Entwicklung](docs/architektur.md) | Entwickler:innen | Core-Reinheit, alle Speicher-Schlüssel, Dateiformate, Offline-Bild-Pipeline, OMR-Scan-Dienst, HTTPS-Dev-Server, Tests & Release-Ablauf (`v1.24.0`). |
| [Design-System](DESIGN_SYSTEM.md) | Design & UI | Farbpalette, Liquid-Glass-Ebenentrennung (Matt vs. Glas), Touch-Ergonomie und Anti-Cockpit-Regeln. |

> **Hinweis:** `docs/notenstaender.md`, `docs/schnelleinstieg.md`, `docs/handbuch.md` und alle Bilder in `docs/bilder/` sind die gemeinsame Quelle (*Single Source of Truth*) für dieses Repository **und** die eingebaute Offline-Hilfe direkt in der App (inkl. PDF-Druck).  
> [MASTERPLAN.md](MASTERPLAN.md) und [GATES_STATUS.md](GATES_STATUS.md) dokumentieren den historischen Projekt- und Gate-Verlauf.

---

## Schnellstart für Entwickler:innen

```bash
cd frontend
npm install
npm run dev        # lokal (bei Bedarf für LAN/Smartphone: npm run dev:lan)
npm test           # Vitest-Testsuite (Core-, UI- & Doku-Tests)
npm run build      # TypeScript strict + Produktions-Build (PWA)
npm run docs:shots # aktualisiert alle 16 WebP-Screenshots in docs/bilder/
```

Alle technischen Details (u. a. `frontend/README.md`, lokales HTTPS für Mikrofon-Tests im WLAN, optionaler OMR-Scan-Container unter `scan-service/`) stehen in [docs/architektur.md](docs/architektur.md).
