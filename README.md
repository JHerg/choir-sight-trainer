# Chorraum

**Chorraum** ist dein ruhiger, offline-fähiger Probenraum und digitales Notenpult – für iPhone, iPad, Android und Computer. Ob zum ersten Reinschnuppern zu Hause, zum Üben der eigenen Chorstimme oder zum entspannten Blättern im Konzert:

- **Kein Konto, kein Risiko:** Alles läuft zu **100 % lokal auf deinem Gerät** – ohne Anmeldung, ohne Cloud und ohne KI-API beim Singen. Du kannst jederzeit frei ausprobieren, ohne etwas kaputtzumachen.
- **Direkt ausprobieren (GitHub Pages):** [https://jherg.github.io/choir-sight-trainer/](https://jherg.github.io/choir-sight-trainer/)
- **Aktuelle Version:** `1.20.1`

![Startseite von Chorraum mit Stimmlage, Weiterüben und den drei Werkzeugen](./docs/bilder/probenraum.webp)
*Dein Probenraum: Stimmlage wählen, direkt weiterüben oder kurz anstimmen, einsingen und den eigenen Ton prüfen.*

![Partituransicht von Abend am Fluss mit ruhigem Notenpapier und Steuerleiste](./docs/bilder/partitur-ueben.webp)
*Notenpapier statt Techniker-Cockpit: anhören im Takt, auf den eigenen Ton warten, Stimmen mischen oder direkt in den Notenständer wechseln.*

---

## Dokumentation im Überblick

| Dokument | Zielgruppe | Inhalt |
| :--- | :--- | :--- |
| [Schnelleinstieg](docs/schnelleinstieg.md) | Chorsänger:innen (ideal zum Teilen in der Chorgruppe) | In 3 Minuten startklar: App auf den Home-Bildschirm legen, Stimmlage wählen, Mappe öffnen, blättern, „Kurz erklärt“-Glossar & Wegweiser. |
| [Handbuch](docs/handbuch.md) | Sänger:innen & Chorleitung | Alle Funktionen nach Alltagssituationen: Probenraum, Mappen, Mixer, Bleistift & Stempel, Notenständer, Strophen ausrollen, Druck/PDF, Editor, **Praxis-Rezept zum Abtippen** & Spickzettel. |
| [Architektur & Entwicklung](docs/architektur.md) | Entwickler:innen | Core-Reinheit, alle Speicher-Schlüssel, Dateiformate, Offline-Bild-Pipeline, OMR-Scan-Dienst, HTTPS-Dev-Server, Tests & Release-Ablauf. |
| [Design-System](DESIGN_SYSTEM.md) | Design & UI | Farbpalette, Liquid-Glass-Ebenentrennung (Matt vs. Glas), Touch-Ergonomie und Anti-Cockpit-Regeln. |

> **Hinweis:** `docs/schnelleinstieg.md`, `docs/handbuch.md` und alle Bilder in `docs/bilder/` sind die gemeinsame Quelle (*Single Source of Truth*) für dieses Repository **und** die eingebaute Offline-Hilfe direkt in der App.  
> [MASTERPLAN.md](MASTERPLAN.md) und [GATES_STATUS.md](GATES_STATUS.md) dokumentieren den historischen Projekt- und Gate-Verlauf.

---

## Lokal starten

Voraussetzung: Node.js 24 und npm 11.

```powershell
cd frontend
npm ci
npm run dev
```

Für Tests im lokalen WLAN (z. B. iPhone/iPad) `npm run dev:lan` nutzen. Weitere Details zu HTTPS (`mkcert`), dem optionalen lokalen Docker-Scan-Dienst (`omr-service`), Tests (`npm test`), Build (`npm run build`) und den Doku-Screenshots (`npm run docs:shots`) stehen in [docs/architektur.md](docs/architektur.md).
