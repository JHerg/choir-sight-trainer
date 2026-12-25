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

### Liquid-Glass-Tokens (zurückhaltend im *forScore*-Stil)
Alle schwebenden Steuerelemente nutzen einen 4-Schichten-Aufbau (`backdrop-filter` + `-webkit-backdrop-filter`, warm getönte Transluzenz, spekulare obere Lichtkante `inset 0 1px 0` und weicher Umgebungsschatten):
- **Light („Notenpapier“):** `--glass-bg: rgb(250 248 244 / 82%)`, `--glass-bg-elevated: rgb(244 241 235 / 90%)`, `--glass-border: rgb(28 30 33 / 9%)`, `--glass-highlight: inset 0 1px 0 rgb(255 255 255 / 80%)`, `--glass-blur: blur(18px) saturate(150%)`.
- **Dark („Abend-Probenraum“):** `--glass-bg: rgb(24 28 36 / 80%)`, `--glass-bg-elevated: rgb(28 32 41 / 90%)`, `--glass-border: rgb(255 255 255 / 11%)`, `--glass-highlight: inset 0 1px 0 rgb(255 255 255 / 12%)`, `--glass-blur: blur(20px) saturate(140%)`.
- **Strenge Ebenentrennung (Matt vs. Glas):**
  - **Strikt matt:** Notenpapier/Canvas, Partituren (OSMD), Fokus-Editor, Druckansicht und normale Inhalts-/Werkzeugkarten (niemals Milchglas über Noten).
  - **Liquid Glass:** Ausschließlich schwebende Steuerelemente (`nav`, sticky `header`, `BottomSheet`, `.stand-bar`, `.stand-coach`, `.score-controls`) sowie aktive Segment-Pillen. Keine verschachtelten `backdrop-filter` (Safari-Schutz) und kein Blur auf `.backdrop`.
- **Fallbacks:** Unter `@media (prefers-reduced-transparency: reduce)` und `@supports not (backdrop-filter)` fallen alle Glasflächen auf opakes `--bg-surface` + `--border-subtle` zurück; im `@media print` sind Blur und Schatten deaktiviert.

## 2. Typografie, Bewegung & Abstände
- **UI-Schrift:** System-Sans (`Inter`, `-apple-system`, `sans-serif`) mit `tabular-nums lining-nums` für Tempo, Timer, Zoom, Takte und Scores (verhindert Zittern oder Springen von Zahlen).
- **Stücktitel / Editorial-Akzente:** Optionale dezente Serif-Überschrift für Partiturtitel.
- **Abstands-Raster:** Strikte 8-px-Skala (`8 / 16 / 24 / 32 px`). Mindestens `16–24 px` Weißraum zwischen Funktionsgruppen.
- **Mikro-Bewegungen (`prefers-reduced-motion: no-preference`):** Ruhige Übergangskurve `--ease-quiet: cubic-bezier(0.22, 1, 0.36, 1)` (`110 ms` Druckfeedback `scale(0.985)` bei erhaltenem `:focus-visible`, `220 ms` für gleitende Segment-Pillen, `280 ms` für Bottom-Sheets). Unter `prefers-reduced-motion: reduce` entfallen alle Animationen.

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