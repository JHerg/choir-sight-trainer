# DESIGN_SYSTEM – „Notenpapier statt Techniker-Cockpit“

Dieses Dokument ist für jede UI-Entscheidung verbindlich. Ziel ist eine ruhige, edle Musik-App (orientiert an *forScore*, *Things 3* und *Apple Music*) statt eines grauen Mess-Tools.

## 1. Farbpalette (Design-Tokens)
Kein steriles Reinweiß (`#FFFFFF`), keine schrillen Standard-Ampelfarben.

### Light-Mode („Warmes Notenpapier“ – Standard)
- `--bg-canvas`: `#FAF8F4` (Haupt-Hintergrund / Notenpapier)
- `--bg-surface`: `#F2EFE9` (Subtile Panels / Bottom-Sheets)
- `--border-subtle`: `#E3DED4` (Feine 1-px-Trennlinien)
- `--text-primary`: `#1C1E21` (Anthrazit-Tinte für Noten & Überschriften)
- `--text-secondary`: `#5F6368` (Ruhiges Grau für Nebentexte)
- `--accent-primary`: `#1E3A5F` (Tiefes Mitternachtsblau für Fokus-Stimme & Primär-Aktionen)
- `--feedback-good`: `#3D7A5A` (Salbeigrün – Ton getroffen)
- `--feedback-warn`: `#C98A2E` (Warmes Ocker – leicht daneben / OMR-Hinweis)
- `--feedback-bad`: `#B84A42` (Gedämpftes Korallenrot – deutlich daneben)

### Dark-Mode („Abend-Probenraum“)
- `--bg-canvas`: `#141619`
- `--bg-surface`: `#1E2126`
- `--border-subtle`: `#2C313A`
- `--text-primary`: `#EDEAE4`
- `--text-secondary`: `#9AA0A6`
- `--accent-primary`: `#6BA3E0`
- Feedback-Farben leicht aufgehellt für WCAG-AA-Kontrast (>= 4,5:1).

## 2. Typografie & Abstände
- **UI-Schrift:** System-Sans (`Inter`, `-apple-system`, `sans-serif`) mit `tabular-nums` für Tempo, Takte und Scores (verhindert Zittern von Zahlen).
- **Stücktitel / Editorial-Akzente:** Optionale dezente Serif-Überschrift für Partiturtitel.
- **Abstands-Raster:** Strikte 8-px-Skala (`8 / 16 / 24 / 32 px`). Mindestens `16–24 px` Weißraum zwischen Funktionsgruppen.

## 3. Die 6 verbindlichen Anti-Cockpit-Gesetze
1. **Sichtbarkeits-Budget auf dem Sing-Screen:** Maximal **4 sichtbare Hauptelemente** gleichzeitig:
   1. Notenblatt (mindestens 65–70 % der Bildschirmfläche)
   2. Schmales, ruhiges Pitch-Ribbon (nur wenn aktiviert)
   3. Zentrale Transport-Leiste (Play / Singen / Vorzähler)
   4. Kompakter Schnellzugriff für Mixer-Sheet & Trainingsmodus
   *Alle Detail-Einstellungen (Tempo-Rampe, Cent-Toleranz, Latenz, Transposition, Schlüssel-Wahl) liegen in aufziehbaren Bottom-Sheets.*
2. **Technik-Werte-Verbot im Normalbetrieb:** Niemals rohe Werte wie `87.31 Hz`, `Buffer: 4096`, `Clarity: 0.91` oder `RMS: 0.04` im normalen Übungs-UI anzeigen. Sie gehören ausschließlich in ein eingeklapptes Untermenü „Audio-Diagnose“. Im Normalbetrieb nur musikalische Sprache (*„C3 · sauber“*, *„leicht zu tief“*, *„Einsatz exakt“*).
3. **Karten-Diät:** Verbot von „Box in einer Box“. Keine schweren Schlagschatten; Struktur entsteht durch Weißraum und feine `1px`-Trennlinien.
4. **Touch-Ergonomie (Smartphone-Pflicht):**
   - Alle interaktiven Buttons, Solo/Mute-Tasten und Slider-Griffe mindestens **44 × 44 px**.
   - Primäre Steuer-Elemente liegen im **unteren Bildschirm-Drittel** (Daumen-Zone).
   - Safe-Area-Padding zwingend respektieren (`env(safe-area-inset-top/bottom/left/right)`).
5. **Hoch- & Querformat-Intelligenz:**
   - **Hochformat (Smartphone):** Einzelstimmen-Ansicht (`only_active_voice`) als mobiler Standard, sauber skaliert.
   - **Querformat (Notenständer-Modus):** Kopfzeile und Navigation klappen automatisch ein; das Notenblatt nutzt nahezu 100 % Breite.
   - Während aktiver Übung **Screen Wake Lock** aktivieren, damit das Display nicht abdunkelt.
6. **Scroll- vs. Bearbeitungs-Schutz:** Auf der Notenfläche scrollt Finger-Wischen immer flüssig. Korrektur-Editor und Bleistift-Overlay werden erst durch einen deutlich markierten Modus-Umschalter scharfgeschaltet.