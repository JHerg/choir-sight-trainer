# Chorraum

**Chorraum** ist eine ruhige, offline-fähige Web-App (PWA) zum Vom-Blatt-Singen, Üben mehrstimmiger Chorpartituren und digitalen Lesen am Notenpult – für iPhone, iPad, Android und Computer.

Alle Audio-, Stimm-, Mixer- und Bewertungsfunktionen laufen zu **100 % lokal im Browser** – ohne Benutzerkonto, ohne Cloud und ohne KI-API im Live-Betrieb.

- **Direkt ausprobieren (GitHub Pages):** [https://jherg.github.io/choir-sight-trainer/](https://jherg.github.io/choir-sight-trainer/)
- **Aktuelle Version:** `1.19.0`

---

## Dokumentation im Überblick

| Dokument | Zielgruppe | Inhalt |
| :--- | :--- | :--- |
| [Schnelleinstieg](docs/schnelleinstieg.md) | Chorsänger:innen (auch zum Teilen in der Chorgruppe) | In 2 Minuten startklar: App installieren, Stimmlage wählen, Mappe öffnen, blättern & anstimmen. |
| [Handbuch](docs/handbuch.md) | Sänger:innen & Chorleitung | Alle Funktionen nach Alltagssituationen: Probenraum, Mappen, Mixer, Bleistift & Stempel, Notenständer, Strophen ausrollen, Druck/PDF, Editor, Sicherung & Spickzettel. |
| [Architektur & Entwicklung](docs/architektur.md) | Entwickler:innen | Core-Reinheit, alle 15 Speicher-Schlüssel, Dateiformate, OMR-Scan-Dienst, HTTPS-Dev-Server, Tests & Release-Ablauf. |
| [Design-System](DESIGN_SYSTEM.md) | Design & UI | Farbpalette, Liquid-Glass-Ebenentrennung (Matt vs. Glas), Touch-Ergonomie und Anti-Cockpit-Regeln. |

> **Hinweis:** `docs/schnelleinstieg.md` und `docs/handbuch.md` sind die gemeinsame Quelle (*Single Source of Truth*) für dieses Repository **und** die eingebaute Offline-Hilfe in der App.  
> [MASTERPLAN.md](MASTERPLAN.md) und [GATES_STATUS.md](GATES_STATUS.md) dokumentieren den historischen Projekt- und Gate-Verlauf.

---

## Lokal starten

Voraussetzung: Node.js 24 und npm 11.

```powershell
cd frontend
npm ci
npm run dev
```

Für Tests im lokalen WLAN (z. B. iPhone/iPad) `npm run dev:lan` nutzen. Weitere Details zu HTTPS (`mkcert`), dem optionalen lokalen Docker-Scan-Dienst (`omr-service`), Tests (`npm test`) und Build (`npm run build`) stehen in [docs/architektur.md](docs/architektur.md).
