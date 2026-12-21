# MASTERPLAN – Chor- & Gehörbildungs-App (Vom-Blatt-Singen & Nachsing-Trainer)

## 1. Projektziel & Grundprinzip
Eine Mobile-First Progressive Web App (PWA) für Chorsänger zum Vom-Blatt-Singen, Gehörbilden und Einüben mehrstimmiger Chorpartituren (inkl. Notenscan).

**Goldene Architekturregel:**
Sämtliche Echtzeit-Audio-, Pitch-, Takt-, Mixer- und Bewertungsfunktionen laufen **zu 100 % lokal im Browser** (unter 20 ms Latenz, ohne Cloud-/KI-API im Live-Betrieb). Nur die asynchrone Noten-Digitalisierung (OMR) läuft in einem separaten Docker-Backend-Service.

---

## 2. Verbindlicher Tech-Stack
- **Frontend & PWA:** React + TypeScript + Vite + vite-plugin-pwa (HTTPS-Pflicht für Mikrofon & AudioWorklet)
- **UI & Styling:** Tailwind CSS + Radix UI / shadcn-ui + Lucide Icons (streng nach `DESIGN_SYSTEM.md`)
- **Notensatz & Rendering:** OpenSheetMusicDisplay (OSMD v3.0) für MusicXML (`.xml` / `.mxl`)
- **Echtzeit-Pitch & Onset:** Natives `AudioWorklet` + `pitchy` (McLeod Pitch Method) oder `@audio/pitch` (YIN) im eigenen Thread
- **Audio-Wiedergabe & Mixer:** Native Web Audio API (`AudioContext.currentTime` als einzige Zeitbasis, Lookahead-Scheduler ~100 ms) + `smplr` (`SplendidGrandPiano`, Cello/Bass, weiches Pad)
- **Musiktheorie:** `tonal` (MIDI/Hz/Cent, Tonarten, `I–IV–V–I`-Kadenzen, relative Funktionsstufen, Transposition)
- **Persistenz:** `IndexedDB` (MVP für Partituren, Overlays, Profil, Fortschritt; sauber abstrahiert für späteren Supabase-Sync)
- **Tests:** `Vitest` (Pflicht-Unit-Tests für `src/core/`)
- **OMR-Backend (Gate 6):** Docker-Container mit Python 3 + FastAPI + Java/Audiveris + `music21` (Frontend-Bildvorbereitung mit Perspektiv-Entzerrung/Kontrast via `jscanify` / Canvas)

---

## 3. Ziel-Ordnerstruktur
```text
choir-sight-trainer/
├── MASTERPLAN.md
├── DESIGN_SYSTEM.md
├── AGENTS.md
├── GATES_STATUS.md
├── frontend/
│   ├── public/
│   │   ├── worklets/
│   │   │   └── pitch-processor.js      # AudioWorklet: Ringpuffer (2048/4096), MPM/YIN, RMS-Onset
│   │   ├── exercises/                  # 15–20 eingebaute Chor- & Schlüssel-Übungen (.mxl)
│   │   └── icons/                      # PWA-Icons & Splash-Assets
│   ├── src/
│   │   ├── core/                       # REINES TypeScript (NULL React-/Browser-Imports, 100 % Vitest)
│   │   │   ├── types.ts
│   │   │   ├── musicXmlParser.ts       # Part/Voice-Extraktion (SATB inkl. geteilter Systeme)
│   │   │   ├── pitchSmoothing.ts       # Hz-Stimmfilter, Clarity-Gate (>= 0.88), Median-Filter (3–5 Frames)
│   │   │   ├── staffPosition.ts        # Schlüssel, diatonische Position, Vorzeichen und Hilfslinien
│   │   │   ├── scoringEngine.ts        # Intonation, Onset-Takt, Stabilität, Tendenz, rhythm_only, Oktav-Regel
│   │   │   ├── theoryHelpers.ts        # Kadenzen (I-IV-V-I), Stufen (1-7 / Do-Re-Mi), Transposition
│   │   │   ├── drillGenerator.ts       # Schlüssel-Drills (Violin/Bass/Kombi), 2-Min-Warmup, Reibungs-Drill
│   │   │   └── loopController.ts       # Wait-Mode, Phrasen-Loop, Tempo-Rampe, Führungs-Fadeout
│   │   ├── audio/                      # Web Audio API & Browser-Hardware-Schicht
│   │   │   ├── audioEngine.ts          # Master-Clock, Lookahead-Scheduler, iOS-Audio-Unlock, Mikrofon-Setup
│   │   │   ├── multiTrackMixer.ts      # GainNode + StereoPannerNode je Spur, Solo/Mute, Presets, smplr
│   │   │   ├── latencyCalibrator.ts    # 3-Sekunden-Klatsch-Kalibrierung
│   │   │   └── takeRecorder.ts         # Lokaler AudioBuffer für Eigenaufnahme + synchroner A/B-Vergleich
│   │   ├── storage/                    # IndexedDB-Repository (Partituren, Overlays, Einstellungen)
│   │   ├── ui/                         # Mobile-First React-Komponenten (streng nach DESIGN_SYSTEM.md)
│   │   └── App.tsx
│   └── tests/                          # Vitest-Testsuite für src/core/
└── omr-service/                        # Docker-Service (Gate 6)
    ├── Dockerfile                      # Java + Audiveris + Python 3 + FastAPI + music21
    ├── main.py                         # POST /scan -> MusicXML + OmrQualityReport (JSON)
    └── validator.py                    # music21 Takt-Summen-, Schlüssel- & Vorzeichenprüfung
```

---

## 4. Zentrale Datenmodelle (`src/core/types.ts`)
```typescript
export type VoiceRole = 'soprano' | 'alto' | 'tenor' | 'bass' | 'piano' | 'custom';
export type ClefType = 'treble' | 'treble_8vb' | 'bass';
export type ClefTrainingMode = 'treble' | 'bass' | 'combined_alternate' | 'combined_grand_staff';
export type SingingOctaveMode = 'strict' | 'adapt_to_voice';
export type TrainingMode =
  | 'wait_mode'         // Cursor wartet je Note bis Ton >= 300 ms sauber getroffen
  | 'phrase_loop'       // Vorspielen -> Vorzähler -> Nachsingen -> Bewerten (optional Tempo-Rampe)
  | 'guided_fadeout'    // 1. laut, 2. leise Stütze, 3. stumm (nur Begleitung/Klick)
  | 'exam_run'          // Komplettdurchlauf + Takt-Heatmap (Klick auf Takt -> Phrasen-Loop)
  | 'rhythm_only'       // Isolierter Klatsch-/„Ta“-Modus ohne Pitch-Wertung
  | 'friction_hold'     // Halte-Drill gegen fremde Akkorde / enge Gegenstimmen
  | 'warmup_2min';      // 2-Minuten-Einsing-Routine in eigener Stimmlage

export interface SingerProfile {
  voiceRole: VoiceRole;
  minFreqHz: number;             // Bass: 70, Tenor: 115, Alt: 160, Sopran: 240
  maxFreqHz: number;             // Bass: 380, Tenor: 480, Alt: 740, Sopran: 1150
  workletBufferSize: 2048 | 4096;// 4096 Standard für Bass-Profil (sichere Erkennung bis E2 / 82 Hz)
  calibratedLatencyMs: number;   // Ergebnis der 3-Sekunden-Klatsch-Kalibrierung (Standard: 60 ms)
}

export interface TargetNote {
  id: string;
  measure: number;               // 1-basiert
  beatStart: number;             // Start in Viertelschlägen ab Stückbeginn
  durationBeats: number;
  midi: number | null;           // null = Pause
  scaleDegree?: string;          // "1".."7" oder "Do".."Ti"
  lyric?: string;
}

export interface VoiceTrack {
  id: string;                    // z. B. "P2-V2" (MusicXML Part 2, Voice 2)
  label: string;                 // z. B. "Bass"
  role: VoiceRole;
  clef: ClefType;
  notes: TargetNote[];
}

export interface MixerChannelState {
  trackId: string;
  volume: number;                // 0.0 bis 1.0
  muted: boolean;
  solo: boolean;
  pan: number;                   // -1.0 bis +1.0
  instrument: 'piano' | 'cello' | 'soft_pad';
}

export interface ScoreAnnotation {
  id: string;
  measure: number;
  noteId?: string;
  type: 'bookmark' | 'breath_mark' | 'pencil_note';
  label: string;                 // z. B. "Refrain", "V", "Achtung: Gis!"
}

export interface OmrQualityReport {
  sourceFilename: string;
  flaggedMeasures: Array<{
    measure: number;
    voiceId?: string;
    reason: string;
  }>;
  manuallyVerified: boolean;
}

export interface TrainingSessionConfig {
  scoreId: string;
  mode: TrainingMode;
  activeVoiceTrackId: string;
  displayMode: 'all_highlight_active' | 'only_active_voice';
  mixer: Record<string, MixerChannelState>;
  singerProfile: SingerProfile;
  singingOctaveMode: SingingOctaveMode;
  clefTrainingMode: ClefTrainingMode;
  transposeSemitones: number;    // -6 bis +6
  playCadenceBeforeStart: boolean;
  degreeHintMode: 'off' | 'numbers_1_7' | 'solfege_do_re_mi' | 'auto_fade_hints';
  showPitchRibbon: boolean;
  recordUserTake: boolean;
  tempoBpm: number;
  loopMeasures?: { from: number; to: number };
  tempoRamp?: {
    enabled: boolean;
    stepBpm: number;
    targetBpm: number;
    requiredScorePercent: number;
  };
}

export interface PitchFrame {
  audioTime: number;             // AudioContext.currentTime in Sekunden
  frequencyHz: number;
  midiFloat: number;
  clarity: number;               // 0.0 bis 1.0
  rmsVolume: number;
}

export interface NoteEvaluation {
  noteId: string;
  measure: number;
  status: 'green' | 'yellow' | 'red' | 'missed';
  intonationScore: number | null;// null im rhythm_only-Modus
  avgCentDeviation: number;      // z. B. -15 Cent (= Tendenz zu tief)
  onsetDeltaMs: number | null;
  rhythmScore: number;
  stabilityScore: number;
}
```

---

## 5. Stufenplan (Gate 0 bis Gate 10)

### Gate 0 – Design-System, Projektgerüst & Mobile-First-Shell
- **Umfang:** Vite + React + TypeScript + PWA-Manifest + Vitest + Tailwind/Radix/Lucide aufsetzen. Alle Design-Tokens (Farben, Notenpapier-Light- & Probenraum-Dark-Mode, Typografie, 8-px-Raster, Bottom-Sheet-Komponente, Querformat-Layout-Hook, Screen-Wake-Lock-Helper) aus `DESIGN_SYSTEM.md` implementieren. Eine leere, ästhetische App-Shell mit Beispiel-Navigation und `src/core/types.ts` erstellen.
- **Abnahme:** App lädt sauber auf Desktop und mobilem Viewport (390×844 Hochformat & Querformat), Light/Dark-Toggle und Bottom-Sheet wirken ruhig und aufgeräumt; `npm run build` und `npm run test` sind grün.

### Gate 1 – Audio-Pipeline, Bass-Ringpuffer, Stimmlagen-Profil & Klatsch-Kalibrierung
- **Umfang:** `getUserMedia` zwingend mit `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`. `AudioWorklet` liest immer reale `sampleRate` des `AudioContext`, nutzt dynamischen Ringpuffer (`2048` / `4096 Samples` fürs Bass-Profil) mit überlappender Auswertung (alle 10–15 ms), Clarity-Gate (`>= 0.88`), Stimmlagen-Hz-Filter (Bass/Tenor/Alt/Sopran) und 3–5-Frame-Median-Filter (`src/core/pitchSmoothing.ts`). Saubere iOS-Safari-Audio-Aktivierung (`resume()` nach Berührung/Standby).
- **Zusatz-Feature:** **3-Sekunden-Klatsch-Kalibrierung** (4 Klicks -> Klatschen -> automatischer `calibratedLatencyMs`-Offset).
- **Freier Stimm-Check:** Der geschriebene Notenname und ein kleines SVG-Notensystem bilden eine gemeinsame Live-Anzeige. Die fünf Linien, der Schlüssel, der Notenkopf, das Vorzeichen und nötige Hilfslinien werden lokal ohne OSMD gezeichnet. Beide Darstellungen verwenden denselben geglätteten Ton. Bei Stille bleiben nur Schlüssel und Linien im System stehen.
- **Schlüsselwahl:** Bass nutzt den Bassschlüssel, Alt und Sopran den Violinschlüssel. Tenor nutzt den Violinschlüssel mit einer kleinen 8 darunter. Der Notenkopf steht dabei eine Oktave über dem klingenden Ton, der geschriebene Name zeigt die klingende Lage.
- **Abnahme der Anzeige:** A♯2 liegt im Bassschlüssel mit Kreuz im ersten Zwischenraum von unten. Schlüsselwechsel, Hilfslinien und Stille werden in Vitest und am Gerät geprüft. Die Anzeige bleibt in beiden Ausrichtungen ruhig und hält das Sichtbarkeitsbudget ein.
- **Abnahme:** Tiefes gesungenes **G2 / C3** über 3 Sekunden steht stabil ohne Oktavsprünge; Stille fällt sauber zurück; Klatsch-Kalibrierung liefert reproduzierbaren ms-Wert; Vitest-Tests für `pitchSmoothing.ts` (inkl. Bass-G2- und Sopran-G5-Testfällen) grün.

### Gate 2 – Master-Clock, Mehrkanal-Audio, Kadenz-Vorspiel & 2-Minuten-Warmup
- **Umfang:** Lookahead-Scheduler auf `AudioContext.currentTime` (kein `setInterval`-Drift), Metronom-Klick, `smplr`-Instrumente (Klavier, Cello/Bass, weiches Pad) und Mehrkanal-Architektur mit eigenem `GainNode` + `StereoPannerNode` je Stimme (`multiTrackMixer.ts`).
- **Zusatz-Features:** Automatisches **`I–IV–V–I`-Kadenz-Vorspiel** aus der Tonart (`tonal`) vor dem Einsatzton + **2-Minuten-Einsing-Warmup** (Dreiklänge auf-/abwärts passend zur gewählten Stimmlage).
- **Abnahme:** 2 Minuten Metronom + Mehrspur-Test bei 80 BPM ohne Drift beim Scrollen; Kadenz und Einsing-Warmup laufen taktfest.

### Gate 3 – OSMD-Notenbild, Schlüssel-Drills, Warte-Modus & Funktionsstufen
- **Optionale Live-Referenz:** Das SVG-Mini-Notensystem aus dem freien Stimm-Check kann beim Singen den gerade gesungenen Ton zur Partitur zeigen. Im Bottom-Sheet zuschaltbar und standardmäßig ausgeblendet. Das Notenblatt behält Vorrang.
- **Umfang:** Integration von OpenSheetMusicDisplay (OSMD v3.0) inkl. mobilem Zoom/Reflow, MusicXML-Parser -> `TargetNote[]`, Cursor-Sync via `requestAnimationFrame` aus Master-Clock, **15–20 eingebaute progressive Chor-Übungen** (C/G/F-Dur: Tonleitern, Dreiklänge, Sprünge, punktierte Rhythmen) + Import eigener MusicXML-Dateien. Wahl zwischen **Violinschlüssel, Bassschlüssel und Kombination** (`combined_alternate` Wechsel-Drill & `combined_grand_staff` Großes System) inkl. `adapt_to_voice`-Oktavregel (-12 Halbtöne für Bass im Violinschlüssel).
- **Zusatz-Features:** **Warte-Modus (`wait_mode`)** (Cursor wartet bis Zielnote >= 300 ms sauber getroffen) + optional einblendbare **Funktionsstufen (`1–7` / `Do–Re–Mi`)** mit automatischem „Stützräder“-Ausblenden ab Durchlauf 2.
- **Abnahme:** Kombi-Übung (Violin/Bass) lässt sich im Warte-Modus ohne Zeitdruck Ton für Ton singen und im Takt-Modus synchron mit Klavier & Cursor abspielen.

### Gate 4 – Pitch-/Takt-Scoring, Rhythmus-Modus & Live-Pitch-Ribbon
- **Zähl- und Haltedauer-Training** mit allen Optionen im Bottom-Sheet gemäß `DESIGN_SYSTEM.md`
  - Zählzeiten direkt im Notenbild wahlweise aus, Viertel („1 2 3 4“) oder Achtel („1 + 2 + 3 + 4 +“). Auf Wunsch verschwinden sie ab Durchlauf 2. Eine ruhige Schlaganzeige betont die Eins.
  - Das Metronom kann auf den Achtel-Zwischenzeiten („und“) leiser mitklicken.
  - Im Modus `rhythm_only` gibt es neben dem Klatschen gesungene „Ta“-Silben auf beliebiger Tonhöhe. Trainiert werden Einsatz, Haltedauer langer und punktierter Noten sowie das rechtzeitige Absetzen vor Pausen.
  - Die Auswertung nennt pro Note verständliche Hinweise wie „Einsatz zu früh“, „Einsatz zu spät“, „zu früh abgesetzt“, „zu lange gehalten“ oder „in die Pause gesungen“. Synthetische Vitest-Tests in `frontend/src/core/` sichern diese Fälle ab.
- **Optionale Live-Referenz:** Mini-Notensystem und Pitch-Ribbon teilen sich den Bereich für Live-Feedback. Das Sichtbarkeitsbudget aus `DESIGN_SYSTEM.md` bleibt gewahrt. Im reinen Rhythmusmodus bleibt die Tonanzeige ausgeblendet.
- **Umfang:** Vollständige `scoringEngine.ts` (100 % Vitest-getestet):
  - **Bewertungsstrenge** im Trainings-Bottom-Sheet mit lokaler Speicherung in IndexedDB. In der Reihenfolge Locker / Chor (Standard) / Präzise gelten die folgenden Grenzen.
  - **Intonation** nach Median der Abweichung. Grün bis ±50 / 35 / 20 Cent, Gelb bis ±75 / 65 / 40 Cent. Einschwingen bis 150 ms (maximal 25 %), Ausklingen bis 80 ms (maximal 20 %). Grün zählt voll, Gelb zur Hälfte. Ab 65 % der Punkte ist der Durchlauf bestanden. Systematischer Tendenz-Hinweis („im Schnitt X Cent zu tief/hoch“).
  - **Rhythmus und Einsatz** nach Korrektur um `calibratedLatencyMs`. Grün bis ±200 / 150 / 100 ms, Gelb bis ±320 / 260 / 180 ms. Sauber gehalten ab 55 / 65 / 80 % des Notenwerts. Überziehen zählt nur vor Pausen und am Stückende.
  - **Stabilität:** Tonruhe nach Einschwingphase.
  - Einfärbung der Notenköpfe in OSMD.
- **Zusatz-Features:** **Isolierter Rhythmus- & Klatsch-Modus (`rhythm_only`)** ohne Pitch-Prüfung + **Live-Intonationskurve („Pitch-Ribbon“)** als ruhiges Canvas-Overlay.
- **Abnahme:** Absichtlich zu tief, zu früh und am Ende abgesackt gesungene Töne werden exakt erkannt, eingefärbt und im Pitch-Ribbon sichtbar.

### Gate 5 – SATB-Stimmen-Mixer, Phrasen-Trainer, A/B-Aufnahme & Spezial-Drills
- **Umfang:** Vollständige SATB-Extraktion (`part` + `voice`, auch bei gemeinsamen Systemen Sopran/Alt und Tenor/Bass; `clef-octave-change` für Tenor). Interaktiver Mixer im Bottom-Sheet: **Lautstärkeregler (0–100 %), Solo, Mute, Klangfarbentrennung** und **4 Fokus-Presets** (*Solo lernen*, *Fokus-Probe 100 %/25 %*, *Stütze leise 35 %/75 %*, *Chor-Karaoke 0 %/80 %* inkl. Kopfhörer-Hinweis). Optische OSMD-Abblendung (30 % Deckkraft) oder Einzelstimmen-Ansicht (`only_active_voice`, Mobil-Standard). Alle drei Nachsing-Modi: **Phrasen-Loop** (Takt X–Y), **Führungs-Fadeout** und **Prüfungs-Durchlauf mit Takt-Heatmap** (Klick auf wackeligen Takt startet Phrasen-Loop).
- **Zusatz-Features:** **Automatische Tempo-Rampe im Loop** (+5 BPM ab 85 % Score bis Zieltempo), **Eigenaufnahme + synchroner A/B-Abhörvergleich** gegen Referenz/Chormix, **Partitur-Transposition (±6 Halbtöne)** und **Reibungs- & Halte-Drill (`friction_hold`)**.
- **Abnahme:** In einer 4-stimmigen Chor-MusicXML wird die Basslinie isoliert/fokussiert, Takte 5–8 mit Tempo-Rampe geübt, bewertet und per A/B-Vergleich im Chormix abgehört.

### Gate 6 – OMR-Scan-Pipeline (Kamera/PDF -> geprüftes MusicXML)
- **Mehrseitige Chorsätze** ergänzen Einzelbilder und PDFs. Mehrere Seiten nacheinander fotografieren oder aus der Galerie wählen. Eine kurze Vorschau erlaubt es, die Reihenfolge zu prüfen und zu ändern, einzelne Seiten neu aufzunehmen oder zu löschen.
- Das Frontend übergibt die zugeschnittenen und kontrastoptimierten Seiten in der bestätigten Reihenfolge als Stapel oder mehrseitiges PDF an den `omr-service`. Audiveris und `music21` erzeugen eine einzige durchgehende MusicXML-Partitur. Der `OmrQualityReport` ordnet Auffälligkeiten ihrer Quellseite und dem zugehörigen Takt in der Gesamtpartitur zu.
- **Umfang:** Mobiler Kamera-/PDF-Upload (`accept="image/*"`, Rückkamera-Vorschlag) inkl. Zuschneiden, Perspektiv-Entzerrung und Kontrast-Optimierung im Browser (`jscanify`/Canvas). Separater Docker-Service (`omr-service/`): FastAPI + Audiveris + `music21`-Plausibilitätsprüfung (Taktsummen, Schlüssel, Vorzeichen) liefert MusicXML + `OmrQualityReport`. Gescannte Partituren werden in IndexedDB gespeichert, verdächtige Takte in OSMD gelb markiert und sofort vorspielbar gemacht.
- **Abnahme:** Abfotografierte Notenseite wird in 10–20 Sekunden als spielbares MusicXML in OSMD gesetzt, Fehler-Takte sind gelb hervorgehoben.

### Gate 7 – Schnell-Korrektur-Editor, Chor-Lesezeichen & Bleistift-Overlay
- **Warnungen verstehen.** Antippen eines ocker markierten Takts zeigt den konkreten Prüfgrund aus dem `OmrQualityReport` in Klartext, etwa „Takt 5 hat 4,5 statt 4 Schläge“. Die Prüfung berücksichtigt die ursprünglichen Notenwerte vor der Begrenzung für die Wiedergabe.
- **Noten und Pausen korrigieren.** Im ausdrücklich aktivierten 15-Sekunden-Editor lassen sich einzelne Noten und Pausen löschen, umwandeln, in der Dauer ändern und einer Stimme zuordnen. Tonhöhe und Vorzeichen sind für Noten direkt änderbar. Die Taktsumme wird neu geprüft.
- **Eigene Stücke löschen.** Eine kurze Bestätigung schützt vor versehentlichem Entfernen gescannter oder importierter Stücke aus IndexedDB. Eingebaute Übungen bleiben geschützt.
- **Seiten ergänzen.** Das Stück-Menü nimmt weitere Fotos oder PDFs an. Der OMR-Dienst fügt die neuen Takte mit Audiveris und music21 in Stimmenreihenfolge hinten an. Frühere Korrekturen bleiben erhalten. Seitenbereiche, Taktbezüge und Prüfhinweise werden im Bericht fortgeschrieben und mit dem Stück in IndexedDB gespeichert.
- **Umfang:** Explizit umschaltbarer Korrektur-Modus (verhindert versehentliches Tippen beim Scrollen): Note antippen -> Tonhöhe ±1 Halbton, Vorzeichen, Notendauer oder Stimmen-Zuordnung korrigieren, sofort vorhören und als verifiziert speichern; Export/Re-Import für MuseScore.
- **Zusatz-Feature:** **Chor-Lesezeichen & Bleistift-Overlay** (`bookmark`, Atemzeichen `V`, kurze Takt-Notizen) als non-destruktives JSON-Overlay getrennt von der MusicXML-Datei.
- **Abnahme:** Falsch gescannte Töne aus Gate 6 werden in unter 15 Sekunden korrigiert, Atemzeichen/Sprungmarke gesetzt und direkt in der Bass-Probe genutzt.

### Gate 8 – Visual Polish, Mikro-Animationen & Bühnen-/Probenraum-Feinschliff
- **Umfang:** Keine neue Kernlogik – reiner Feinschliff für „Kauf-App-Qualität“: sanftes Canvas-Easing im Pitch-Ribbon, flüssige Bottom-Sheet-Übergänge, Kontrast-Audit im Probenraum-Dark-Mode, saubere Einbindung finaler PWA-Icons/Splashscreens, vollständiger Smartphone-End-to-End-Check in Hoch- und Querformat.
- **Abnahme:** Alle Kernabläufe laufen auf dem Smartphone mit ruhiger Optik, null Layout-Brüchen und angenehmer Einhand-Bedienung.

### Gate 9 – GitHub Pages und Prüfung vor der Veröffentlichung
- **Ziel:** Die PWA unter https://jherg.github.io/choir-sight-trainer/ bereitstellen. Vor der Freigabe den Arbeitsbaum und die Git-Historie auf private Daten, Zugangsdaten, Zertifikate, Scans und Nutzungsrechte prüfen. Funde dokumentieren und lokale Dateien ausschließen.
- **Betrieb:** Produktionsbuild einschließlich Manifest, Startbildern, Service Worker, Offline-Cache, AudioWorklet, Klängen und Übungen auf den Projektpfad begrenzen. Lokale Entwicklung über HTTPS bleibt unter `/`. Die öffentliche App benötigt keine besonderen Server-Header. Der Scan-Dialog erklärt die lokale PC-Voraussetzung. Auf Pages gibt es keine Anfragen an den Scan-Dienst.
- **Auslieferung:** GitHub Actions prüft nach Push auf `main` oder manuellem Start den gesperrten Abhängigkeitsstand mit `npm ci`, TypeScript Strict und Vitest. Nur `frontend/dist` wird als Pages-Artefakt ausgeliefert. Der Docker-Dienst bleibt lokal.
- **Abnahme:** Die Produktionsvorschau lädt unter dem Projektpfad ohne fehlende Dateien. Installation, Offline-Neustart nach dem ersten Laden, Mikrofon, Wiedergabe, MusicXML-Import und Scan-Hinweis prüfen. Veröffentlichung und Änderungen der Repository-Sichtbarkeit erfolgen erst nach Freigabe.

### Gate 10 – Liedtext-Scan und Anzeige (Durchstich 1)
- **Scan und Import** berücksichtigen vorhandene Liedtexte. Audiveris erkennt Deutsch und Englisch lokal in einem Durchlauf. Fehlender Text verhindert den Notenscan nicht.
- **Stimmen und Export** erhalten Strophennummern und Silbentypen. Gemeinsam gesetzte Silben bleiben auch in der Bassansicht sichtbar.
- **Lesetraining** zeigt die Strophen unter den Noten. „Text anzeigen“ ist anfangs aktiv und wird lokal gespeichert. Das Ausblenden verändert die Partitur nicht.
- **Abnahme** umfasst Scan, MusicXML- und MXL-Import, Stimmenwechsel und erneuten Export sowie die Lesbarkeit in beiden Ausrichtungen und Farbmodi. Über einen eigenen Texteditor wird erst nach dem Praxistest entschieden.

---

## 6. Weitere Planung

### Gate 10.1 – Verbesserte Notensuche (geplant, klein)
- **Suche starten.** Die Enter-Taste und der Button „Suchen“ im Eingabefeld lösen dieselbe Suche direkt aus.
- **Live-Treffer in der Suchmaske.** Die Suche läuft auf GitHub Pages ohne eigenen Server. Zuerst prüfen, ob die MediaWiki-API von CPDL / ChoralWiki mit `origin=*` Anfragen aus dem Browser per CORS zulässt und geeignete Treffer liefert. Bei Bedarf weitere offene Notenindizes mit CORS-Unterstützung prüfen.
- **Reihenfolge der Treffer.** Oben stehen kostenlose Direktlinks zu `.mxl`- und `.musicxml`-Dateien. Darunter folgen kostenlose Werkseiten.
- **Externe Suche.** Unter der Trefferliste bleiben auch bei fehlenden API-Treffern die folgenden Links in dieser Reihenfolge erreichbar.
  1. CPDL / ChoralWiki
  2. Gezielte Websuche nach kostenlosen MXL- und MusicXML-Dateien
  3. IMSLP
  4. MuseScore mit dem Hinweis „Konto / oft kostenpflichtig“

### Optionaler Backlog zu Gate 10 – Scan-Dienst
- Den vorhandenen HSV-Textmarker-Filter im `omr-service` für stark markierte Handyfotos verfeinern. Vor Audiveris helle orange, gelbe und grüne Markierungen über Farbton und Sättigung herausfiltern. Dünne Notenlinien, Notenköpfe und Liedtext erhalten.
- Bei Bedarf das Tesseract-Sprachpaket Latein (`lat`) ergänzen.

### Gate 11 – Einheitlicher Noten- & Text-Editor
- **Ziel.** Anfänger können am Smartphone eigene einstimmige Notenblätter offline und ohne Docker erstellen. Derselbe Editor korrigiert importierte und gescannte Blätter und ersetzt das Korrektur-Overlay aus Gate 7 vollständig. Die Texteingabe baut auf der `<lyric>`-Verarbeitung und Anzeige aus Gate 10 auf.
- **Toneingabe.** Im großen interaktiven SVG-Fokus-Takt direkt auf Linie oder Zwischenraum tippen. ↓ und ↑ verschieben um einen Linienschritt. Der Ton klingt sofort, die Anzeige verwendet deutsche Tonnamen (H/B) und berücksichtigt die Tonart.
- **Durchstich 1** umfasst Start-Assistent, Noten und Notizen und ersetzt das Gate-7-Overlay. Vorhandene Liedtexte bleiben erhalten. **Durchstich 2** ergänzt den Reiter Text für die Silbeneingabe und OCR-Korrektur.

#### Start-Assistent für neue Blätter
1. **Titel** eingeben.
2. **Schlüssel** wählen. Bass- und Violinschlüssel stehen zur Wahl. Die App merkt sich die letzte Auswahl.
3. **Tonart** mit kleiner Notenvorschau wählen. Jede Option zeigt Vorzeichenzahl, Zeichen und Namen, etwa `0` · C-Dur, `1 ♯` · G-Dur, `1 ♭` · F-Dur oder `2 ♭` · B-Dur.
4. **Taktart** wählen aus `4/4`, `3/4`, `2/4` und `6/8`.

#### Bedienung am Smartphone
Nach dem ausdrücklichen Wechsel in den Bearbeitungsmodus bleibt oben der aktuelle Takt groß und scharf sichtbar. Die aktive Note ist farblich markiert. Unten sitzt ein klar vom Hintergrund abgegrenztes Bedienfeld mit drei Reitern. Es verdeckt den Takt auch bei geöffneter Bildschirmtastatur nicht. Touch-Ziele, Kontrast und sichere Bildschirmränder folgen `DESIGN_SYSTEM.md`.

1. **Noten**
   - Die Länge vor dem Tippen wählen oder an der markierten Note ändern. Große Tasten kombinieren Symbol und deutsches Wort für Ganze, Halbe, Viertel und Achtel. Pause, Punktierung und Vorzeichen (`♯`, `♭`, `♮`) sind einzeln schaltbar.
   - Noten und Pausen an der gewählten Stelle einfügen, ändern oder löschen. „Zurück“ macht den letzten Schritt rückgängig. Bei bestehenden Partituren bleibt die Korrektur der Stimmenzuordnung möglich.
   - Die Takthilfe zeigt belegte und mögliche Schläge, graut zu lange Werte aus und bietet bei vollem Takt den nächsten Takt per Pfeil an.
2. **Text**
   - Ab der ausgewählten Note tippen und zur nächsten Note springen. Die Tastatur bleibt während der Texteingabe geöffnet. Pausen werden automatisch übersprungen. Auf dieselbe Weise lassen sich fehlerhafte OCR-Silben korrigieren.
   - Die Leertaste beendet ein Wort. Ein Bindestrich (`-`) trennt Silben. Unterstrich (`_`) oder „Halten“ setzt ein Melisma (`<extend/>`). Die Eingabe springt zur nächsten klingenden Note, auch über Pausen und Taktgrenzen. Beim Korrigieren und Löschen werden die Wortgrenzen (`single`, `begin`, `middle`, `end`) der betroffenen Silben angepasst.
   - Der Fokus-Takt zeigt die Silben der gewählten Strophe unter den Noten. Strophe 1 (`number="1"`) ist voreingestellt. Alle vorhandenen Strophen sind wählbar, weitere lassen sich mit + anlegen. Korrekturen und Löschen betreffen nur die gewählte Strophe. „Text anzeigen“ bleibt eine unabhängige Leseeinstellung.
3. **Notizen**
   - Atemzeichen, Lesezeichen und Taktnotiz erhalten getrennte, gut lesbare Bedienelemente. Die App speichert diese Markierungen weiterhin getrennt vom MusicXML mit Takt- und gegebenenfalls Notenbezug.

#### Korrekturen aus dem Praxistest von Gate 7
- Fehlendes Vorzeichen und ausdrücklich gesetztes Auflösungszeichen unterscheiden. „♮ Auflösen“ nur bei einer tatsächlichen Auflösung anzeigen.
- Die Taktlängenprüfung anhand des gemeldeten 4/4-Takts prüfen und korrigieren. Eine punktierte Viertel, zwei Viertel und eine Achtelpause ergeben `1,5 + 1 + 1 + 0,5 = 4` Schläge. Die Meldung „3,5 statt 4 Schläge“ darf hier nicht erscheinen.
- „Taktnotiz setzen“ in beiden Farbmodi kontrastreich und in Hoch- und Querformat vollständig sichtbar darstellen.

#### Speicherung und Umfang der ersten Version
- **Speicherung.** Reguläres MusicXML in IndexedDB nutzt die bestehenden Funktionen für Abspielen, Mitsingen, Intonationskurve, Export, Teilen und Sicherung.
- **Abgrenzung.** Neue Blätter bleiben einstimmig. Mehrstimmige Eingabe, Akkorde, komplette SATB-Sätze, Sechzehntel, Triolen, Verzierungen, Bindebögen, Dynamikzeichen (`p`/`f`), Wiederholungszeichen und direktes Drag-and-Drop auf Notenlinien sind nicht Teil der ersten Version.

## 7. Ausbau für den Choralltag (Gate 12 bis Gate 15)

Alle vier Ausbaustufen laufen vollständig im Browser auf GitHub Pages und benötigen keinen eigenen Server. Sie gelten für selbst erstellte und bereits vorhandene Chorblätter.

### Gate 12 – Druck & PDF-Export (geplant, klein)
- **Druckansicht.** `@media print` zeigt die OSMD-Partitur immer im hellen Modus mit Titel und Strophen. Navigation und Bedienelemente des Editors entfallen. Proben-Notizen lassen sich für den Ausdruck ein- oder ausblenden.
- **Seitenumbrüche.** Seiten nur zwischen vollständigen Systemen umbrechen. Zusammengehörige Notenzeilen und ihre Strophen bleiben auf derselben Seite.
- **Ausgabe.** Die native Druckfunktion des Browsers für Papier und PDF nutzen. Die SVG-Noten bleiben als scharfe Vektorgrafik erhalten. Auf iOS führt der Weg über „Teilen → Drucken → PDF“.

### Gate 13 – Notenständer-Modus (geplant, klein–mittel)
- **Ansicht.** In Probe und Auftritt füllt die Partitur den Bildschirm. Ganze Seiten passen in die sichtbare Fläche und lassen sich ohne Nachscrollen lesen.
- **Umblättern.** Ein Tipp am linken Rand blättert eine Seite zurück, am rechten Rand eine Seite vor. Wischgesten, Tastatur und Bluetooth-Pedal lösen dieselben Aktionen aus. `ArrowLeft` und `PageUp` blättern zurück, `ArrowRight` und `PageDown` vor.
- **Bildschirm wachhalten.** Screen Wake Lock lässt sich im Notenständer-Modus optional einschalten, sofern der Browser die Funktion unterstützt.

### Gate 14 – Vortragszeichen & Rhythmus (geplant, mittel)
- **Durchstich 1.** Im Editor Halte- und Bindebögen, Wiederholungszeichen, Fermaten und Sechzehntel ergänzen. Für die Dynamik stehen `pp` bis `ff` sowie Crescendo (`<`) und Decrescendo (`>`) zur Verfügung.
- **Wiedergabe ab Durchstich 1.** Der Player lässt mit Haltebogen verbundene Töne gleicher Höhe über ihre gesamte Dauer durchklingen, auch über Taktgrenzen. Unter einem Bindebogen bleiben die einzelnen Tonhöhen hörbar. Wiederholungen führen zum zugehörigen Anfang zurück. Nach dem letzten Durchlauf setzt die Wiedergabe hinter dem Wiederholungszeichen fort.
- **Durchstich 2.** Triolen separat ergänzen, damit Taktsumme und Wiedergabe dieselbe exakte Dauer verwenden. Drei Achtel einer Achteltriole belegen zusammen genau einen Viertelschlag.

### Gate 15 – Mehrstimmige Blätter / SATB im Editor (geplant, groß)
- **Start-Assistent.** Beim Anlegen eines Blatts zwischen „Einstimmig“, „SATB“ und einer eigenen Auswahl der Chorstimmen wählen.
- **Fokus-Takt.** Über `S | A | T | B` die aktive Stimme wechseln. Nur diese Stimme wird bearbeitet. Zur Orientierung bei Einsätzen lässt sich eine zweite Stimme dezent im Hintergrund einblenden.
- **Offene UX-Entscheidung vor dem Start.** Vor der Implementierung mit dem Nutzer klären, ob alle vier Stimmen standardmäßig denselben Liedtext teilen oder jede Stimme einen eigenen Text erhält.
- **Abgrenzung.** Der Editor bleibt ein einfacher Chor-Baukasten. Vollständiger Notensatz für komplexe Partituren wie in MuseScore liegt außerhalb des Umfangs.
