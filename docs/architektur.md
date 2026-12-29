# Architektur & Entwicklung (`v1.25.0`)

Technische Referenz für Entwicklung, Wartung, Tests und Deployment von **Chorraum**. Die gestalterischen Regeln stehen in [DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md), die verbindlichen Agenten-Leitplanken in [AGENTS.md](../AGENTS.md). [MASTERPLAN.md](../MASTERPLAN.md) und [GATES_STATUS.md](../GATES_STATUS.md) dokumentieren die historische Projektentstehung.

---

## 1. Architektur-Grundsätze

1. **100 % lokal im Live-Betrieb:** Keine Cloud- oder KI-API während des Singens, Übens, Mischens, Ausrollens oder Exportierens.
2. **Strikte Core-Reinheit (`frontend/src/core/`):** Keine Imports oder Aufrufe aus `react`, `window`, `document`, `AudioContext`, `opensheetmusicdisplay` oder `crypto.subtle`. Alle Core-Module sind reines TypeScript und direkt per Vitest testbar.
3. **Eine Zeit-Wahrheit:** Sämtliche musikalischen Zeitpunkte (Metronom, `smplr`, OSMD-Cursor, Pitch-Frames, Eigenaufnahme) nutzen ausschließlich `AudioContext.currentTime`.
4. **iOS-Safari- & Bass-Regeln:**
   - `getUserMedia` immer mit `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`.
   - Reale `audioContext.sampleRate` dynamisch an das `AudioWorklet` (`src/audio/pitch-processor.ts`) übergeben.
   - `AudioContext` erst nach expliziter Nutzer-Geste entsperren und nach Standby per `visibilitychange`/`pageshow` wieder aufnehmen.
   - Bass-Profil nutzt einen 4096-Sample-Ringpuffer (sichere Erkennung ab `E2` / `G2–C3`).
5. **Non-destruktive Overlays & Darstellungs-Kopien:** Markierungen, Einstellungen, Mappen, Strophen-Filter und ausgerollte Noten verändern niemals die gespeicherte Original-MusicXML-Datei.
6. **Single Source of Truth für Nutzer-Doku & Bilder:** `docs/notenstaender.md`, `docs/schnelleinstieg.md`, `docs/handbuch.md` und alle Hilfebilder in `docs/bilder/` (16 WebP-Screenshots + 3 SVGs, streng `< 450 kB`) werden gemeinsam für GitHub und die Offline-In-App-Hilfe gepflegt. `HelpDialog.tsx` zeigt die drei Reiter **Notenständer** (erster, einfachster Einstieg), **Schnelleinstieg** und **Handbuch**, lädt Markdown (`?raw`) und den Bild-Resolver (`helpImages.ts` via `import.meta.glob`) erst beim Öffnen lazy nach; `helpMarkdown.ts` prüft alle Bildpfade strikt gegen `./bilder/<datei>.(webp|png|svg)` ohne `dangerouslySetInnerHTML`, `vite.config.ts` erlaubt `../docs` für den Dev-Server und Workbox precached `webp`/`svg`/`png` sowie die Lazy-Chunks für 100 % Offline-Betrieb. Der Hilfe-PDF-Export nutzt den gemeinsamen iOS-festen `openPrintDialog`-Helper (`printScore.ts`) mit sauberer Trennung vom Notendruck über `html[data-print-mode="help"]`.

---

## 2. Modulstruktur (`frontend/src/`)

### Reiner Core (`frontend/src/core/`)

| Bereich | Module |
| :--- | :--- |
| **MusicXML, Parser & Editor** | `musicXmlParser.ts`, `editor.ts`, `choirEditor.ts`, `lyricEditor.ts`, `expression.ts`, `beaming.ts`, `scoreSignature.ts`, `scoreAccess.ts`, `annotations.ts`, `scan.ts` |
| **Strophen, Ausrollen & Mappen** | `verseFilter.ts`, `scoreUnroll.ts`, `setlists.ts`, `setlistTransfer.ts`, `libraryIndex.ts`, `zipExport.ts`, `batchExportPlan.ts` |
| **Wiedergabe, Audio-Plan & Theorie** | `performance.ts`, `audioExportPlan.ts`, `counting.ts`, `reading.ts`, `loopController.ts`, `practiceClock.ts`, `drillGenerator.ts`, `theoryHelpers.ts`, `pitchPipe.ts`, `staffPosition.ts`, `conductorTools.ts` |
| **Pitch & Bewertung** | `pitchSmoothing.ts`, `calibration.ts`, `scoringEngine.ts`, `legato.ts`, `vocalTake.ts` |
| **Hilfe & Typen** | `helpMarkdown.ts`, `types.ts` |

### Audio-Schicht (`frontend/src/audio/`)

- `audioEngine.ts`, `pitch-processor.ts` (AudioWorklet mit `pitchy`), `pitchAnalysis.ts`, `latencyCalibrator.ts`
- `multiTrackMixer.ts` (`BaseAudioContext` + `smplr`), `scoreSession.ts`, `practicePlayer.ts`, `takeRecorder.ts`
- `audioExporter.ts` (Offline-WAV via `OfflineAudioContext` + `Scheduler({ lookaheadMs: Infinity })`), `batchExporter.ts` (sequenzieller, abbrechbarer ZIP-Stapel-Export), `barPreview.ts`, `notePreview.ts`, `pitchPipeAudio.ts`

### UI & Storage (`frontend/src/ui/`, `frontend/src/storage/`)

- **UI:** `VoiceCheck.tsx` (Startseite / Werkbank), `Library.tsx` & `SetlistsView.tsx`, `Reader.tsx` & `ScoreView.tsx` & `NoteMarkPopover.tsx`, `MusicStand.tsx` & `scorePages.ts`, `ConductorControls.tsx` & `BatchExportSheet.tsx` & `useConductorTools.ts`, `PrintOptions.tsx` & `printScore.ts`, `BarEditor.tsx` & `BarClefSheet.tsx` & `BarRangeSheet.tsx` & `FocusBar.tsx` & `LyricPanel.tsx`, `NewSheet.tsx`, `PitchPipe.tsx`, `Practice.tsx`, `HelpDialog.tsx` & `helpImages.ts`, `BottomSheet.tsx`, `UpdateBanner.tsx`, `whatsNew.ts`.
- **Storage:** `pieces.ts`, `preferences.ts`, `setlists.ts`, `libraryBackup.ts`, `voiceProfile.ts`, `scoringSettings.ts`.

---

## 3. Persistenz: Alle Speicher-Schlüssel

Alle persistierten Daten liegen lokal in IndexedDB (`idb-keyval`, Datenbank `keyval-store`, Object Store `keyval`), ergänzt um zwei leichte `localStorage`-Einträge für flackerfreien Erststart:

| Speicher | Schlüssel | Zweck |
| :--- | :--- | :--- |
| IndexedDB | `sheet:<uuid>` | Eigene Partitur (`Piece`: `id`, `title`, `xml`, `builtIn: false`, optional `readOnly`, `report`, `scanVoice`, `scanScope`) |
| IndexedDB | `marks:<id>` | Nicht-destruktive Markierungen (`ScoreAnnotation[]`: `bookmark`, `breath_mark`, `pencil_note`, `note_stamp`, optional `layer?: 'personal' \| 'director'`) |
| IndexedDB | `choir-piece-v1:<id>` | Stück-Einstellungen (`trackId`, `voice`, `custom`-Mix, `from`, `to`, `loop`, `verses`, `transpose`, `record`) |
| IndexedDB | `choir-setlists-v1` | Auftrittsmappen (`Setlist[]`, verknüpft über `pieceId` + `verses?: number[] \| null`, optionales ISO-Datum `date?: YYYY-MM-DD`) |
| IndexedDB | `choir-reader-v1` | Globale Lese-/Übe-Einstellungen (`mode`, `zoom`, `bpm`, `all`, `showLyrics`, `hint`, `countMode`, `click`, `ribbon`, `live` …) |
| IndexedDB | `choir-stand-v1` | Notenständer-Einstellungen (`scale: 70–160`, `hintSeen`, `unrollVerses`, `fillEmptyRepeatLyrics`, `largeLyrics`, `allMeasureNumbers`, `showCounts`, `countGranularity: 'coarse' \| 'all'`) |
| IndexedDB | `choir-print-v1` | Druck-Einstellungen (`size`, `orientation`, `unrollVerses`) |
| IndexedDB | `choir-pitch-pipe-v1` | Anstimmen-Einstellungen (`clef`, `midi`, `mode`, `sound`) |
| IndexedDB | `choir-practice-v1` | Einsingen-Einstellungen (`mode`, `key`, `bpm`, `prelude`, `click`, `subdivision`) |
| IndexedDB | `choir-library-v1` | Gewählte Übungs-Tonart in der Bibliothek (`C` / `G` / `F`) |
| IndexedDB | `choir-sheet-clef-v1` | Zuletzt gewählter Schlüssel beim Neuanlegen (`bass` / `treble` / `treble_8vb`) |
| IndexedDB | `choir-voice-v1` | Stimmprofil & Latenz-Kalibrierung (`voice`, `offset`) |
| IndexedDB | `choir-scoring-strictness-v1` | Bewertungsstrenge (`relaxed` / `choir` / `precise`) |
| IndexedDB | `choir-theme-v1` | Farbschema (`light` / `dark`) |
| IndexedDB | `choir-keep-awake-v1` | Wachhalten im Probenraum (`boolean`) |
| IndexedDB | `choir-conductor-tools-v1` | Opt-in-Schalter „Chorleitungs-Werkzeuge“ (`boolean`, Standard `false`) |
| IndexedDB | `choir-director-marks-v1` | Anzeige-Schalter für empfangene Chorleitungs-Hinweise (`boolean`, Standard `true`) |
| `localStorage` | `theme` | Synchroner Cache gegen hellen/dunklen Start-Blitzer |
| `localStorage` | `choir-last-piece-v1` | Zuletzt geöffnetes Stück für „Weiterüben“ im Probenraum |
| `localStorage` | `choir-last-setlist-v1` | Zuletzt geöffnete Auftrittsmappe (Fallback für die Startseiten-Auftrittskarte) |
| `sessionStorage` | `choir-headphones` | Einmaliger Kopfhörer-Hinweis pro Sitzung |

---

## 4. Dateiformate & Kompatibilität

- **MusicXML (`.xml` / `.musicxml` / `.mxl`, bis 5 MB):** `score-partwise` (MusicXML 4.0).
  - **Soft-Lock (Schreibschutz):** `<identification><miscellaneous><miscellaneous-field name="chorraum-access">readonly</miscellaneous-field></miscellaneous></identification>` (`scoreAccess.ts`).
  - **Schlüsselwechsel & Bereichskopie (`scoreSignature.ts`, `choirEditor.ts`, `musicXmlParser.ts`):** `setClefFromMeasure` schreibt `<attributes><clef>` ab Takt X ohne `<pitch>`-Änderung und bereinigt redundante Folge-Clefs; `readMusicXml` schaltet bei einstimmigen Stücken mit Mid-Score-Schlüsselwechsel automatisch `adapt_to_voice` auf `'strict'`. `copyBarRange`/`pasteBarRange` kopieren ganze Bereiche (optional ohne `<lyric>`) als unveränderlichen Snapshot mit internen Bögen/Gabeln, Schlüssel-Wiederherstellung und SATB-Synchronität; `barPreviewPlan` im `BarEditor` wird erst bei Klick auf `▶ Takt` lazy berechnet.
  - **Wiederholungsklammern / Volta (`counting.ts`, `musicXmlParser.ts`, `expression.ts`, `performance.ts`, `scoreUnroll.ts`):** `Bar.ending` liest einfache `<ending number="1|2" type="start|stop|discontinue">` (inkl. `"1."`/`"2."`), komplexe Mehrfach- oder `≥ 3`-Nummern werden als `complexEnding` markiert. `expression.ts` (`normalizePartEndings`) pflegt ein- und mehrtaktige Spannen synchron über alle `<part>` (auch bei `insertBar`, `removeBar`, `pasteBarRange`). `performance.ts` (`route()`) überspringt im 2. Durchlauf das 1. Haus und springt direkt ins 2. Haus (linear bei `ignoreRepeats`, sicherer Fallback bei unvollständiger Volta).
  - **Ausrollen (`scoreUnroll.ts`):** Läuft ausschließlich auf der unveränderten Original-`piece.xml` **vor** `readEnsemble(...)`, maximal `MAX_UNROLLED_MEASURES = 240`, mit `<rehearsal>`-Überschriften (`X. Strophe` bzw. `1./2. Durchlauf`, bei `all: true` nur auf `parts[0]`). Unterstützt einfache `|: ... :|`-Blöcke, mehrstrophige Blätter ohne Wiederholungszeichen, einfache 2-Durchlauf-Volta-Blöcke `|: body [1. ending1 :|] [2. ending2]` (inkl. ungleicher Haus-Längen, Schlüssel-Wiederherstellung, Sprunggrenzen-Bereinigung und `cleanBarlines` für `<ending>`) sowie optional `fillEmptyRepeatLyrics` (Standard `false`, übernimmt fehlenden Text aus Strophe 1 ohne bestehende 2./3. Strophen oder `<extend/>` zu überschreiben); komplexe Sprünge (`D.C.`, `D.S.`, `Coda`, `Fine`, verschachtelte Repeats, `≥ 3` Häuser) bleiben abgelehnt.
- **Auftrittsmappe (`.chorraum-mappe.json`):** `format: 'chorraum-setlist'`, `formatVersion: 1`. Enthält `setlist` (`id`, `name`, `date?`, `items` mit `pieceId`, `verses?`, `transposeSemitones?: -6..6`) und `pieces` (`id`, `title`, `xml`, `readOnly?`, 64-Bit-FNV-1a-`contentHash`, optional `directorMarks?` ausschließlich für `layer: 'director'`) — **niemals persönliche Notizen**. Beim Import werden ausschließlich `director`-Markierungen aktualisiert; persönliche Notizen bleiben unangetastet. Import nutzt iOS-sicheres `accept=".json,application/json"`.
- **Übe-Paket (`.zip`):** Reines PKZIP-2.0-STORE-Archiv (`zipExport.ts`, CRC-32, UTF-8-Flag `0x0800`, 0 externe Pakete) mit kollisionsfreien Dateinamen für die realen Exporter (`renderPracticeWav` & `buildBatchMusicXml`).
- **Bibliothekssicherung (`chorraum-bibliothek-YYYY-MM-DD.json`):** `schemaVersion: 1`. Enthält `pieces` (`piece`, `annotations` inkl. `note_stamp`, `settings`) sowie optional `setlists` (100 % abwärtskompatibel zu älteren Sicherungen).

---

## 5. Audio-Samples & Lizenzen

Alle Samples liegen lokal in `frontend/public/sounds/` und werden vom Service Worker offline gecached. Die weiche Klangfläche entsteht lokal per Web Audio API aus leicht gegeneinander verstimmten Sinustönen.

- **Klavier:** [Splendid Grand Piano](https://github.com/sfzinstruments/SplendidGrandPiano) (Public Domain), elf Mp-Samples im [M4A-Format für smplr](https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano).
- **Cello:** [Versilian Studios Chamber Orchestra 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) (CC0), sechs Aufnahmen aus `Strings/Cello Section/susvib` (`_v1_1.wav`), gekürzt auf vier Sekunden mit Ausblendung als Mono-MP3.
- **Übungsdateien:** Die 18 Übungen in `frontend/public/exercises/` lassen sich mit `node scripts/exercises.mjs` neu generieren.

---

## 6. Lokale Entwicklung & HTTPS-Test im WLAN

Alle Frontend-Befehle laufen im Verzeichnis `frontend/` (getestet mit Node.js 24 und npm 11):

```powershell
cd frontend
npm ci
npm run dev
```

- `npm run dev` startet Vite lokal über HTTPS (`vite-plugin-mkcert`, erforderlich für Mikrofon & `AudioWorklet`).
- **Smartphone/Tablet im lokalen WLAN:** `npm run dev:lan` starten. Für vertrauenswürdiges HTTPS das öffentliche Zertifikat `%USERPROFILE%\.vite-plugin-mkcert\rootCA.pem` temporär auf dem Testgerät installieren (der private Schlüssel `rootCA-key.pem` bleibt immer auf dem PC) und nach dem Test wieder entfernen.

---

## 7. Optionaler lokaler OMR-Scan-Dienst (`omr-service`)

Der Scan-Dienst läuft bewusst nur lokal per Docker (kein Cloud-Upload, keine Benutzeranmeldung):

```powershell
docker compose up -d --build --wait omr-service
```

- Beenden: `docker compose stop omr-service` · Diagnose-Logs: `docker compose logs --tail 100 omr-service`.
- Beim ersten Build lädt Docker [Audiveris 5.11.0](https://github.com/Audiveris/audiveris/releases/tag/5.11.0) und Python-Pakete (`FastAPI`, `music21`).
- Bei `npm run dev:lan` leitet Vite `POST /api/omr/scan` an `http://127.0.0.1:8000/scan` weiter.
- **Schnittstelle:** Multipart-Felder `pages` (bis 12 Seiten, 48 MB; JPEG, PNG, WebP oder PDF) sowie optional `target` (`soprano|alto|tenor|bass`), `scope` (`all|target`) und `contrast` (boolean je Seite). EXIF-Drehung, max. 2400 px lange Kante, HSV-Textmarker-Filter mit einmaligem Wiederholungsversuch ohne Filter bei `NO_EXPORT` / `MULTIPLE_EXPORTS`. Zeitlimit: 120 s für Seite 1, +35 s je weitere Seite (`HTTP 504` mit `AUDIVERIS_TIMEOUT`).
- **Diensttests:**
  ```powershell
  docker build --target tests -t chorraum-omr-tests omr-service
  docker run --rm chorraum-omr-tests
  ```

---

## 8. Tests, Build & Release-Ablauf

Im Ordner `frontend/`:

| Befehl | Zweck |
| :--- | :--- |
| `npm test` | Führt die komplette Vitest-Suite einmalig aus (inkl. Core-Unit-Tests mit Bass `G2–C3` & Sopran `C5–G5` sowie UI- & Doku-Integritätstests). |
| `npm run typecheck` | TypeScript Strict-Check (`tsc --noEmit`). |
| `npm run build` | `tsc --noEmit && vite build` – prüft erlaubte `public/`-Dateien (`checkPublicFiles`), erzeugt Lazy-Chunks und das Workbox-PWA-Precache-Manifest in `frontend/dist/`. |
| `npm run preview` | Vorschau des letzten Builds inkl. Manifest & Service Worker unter `/choir-sight-trainer/`. |
| `npm run test:mobile` | Chrome-Check des letzten Builds mit Testmikrofon, Hoch-/Querformat und Offline-Neustart. |
| `npm run docs:shots` | Erzeugt alle 16 urheberrechtsfreien WebP-Screenshots (`v1.23.1`) in `docs/bilder/` reproduzierbar gegen den letzten `frontend/dist`-Build. |

### GitHub Pages & Release

- **Live-URL:** [https://jherg.github.io/choir-sight-trainer/](https://jherg.github.io/choir-sight-trainer/) (Basis-Pfad `/choir-sight-trainer/`).
- **Workflow:** `.github/workflows/deploy-pages.yml` läuft bei jedem Push auf `main` mit Node 24 (`npm ci`, TypeScript, Vitest, Build) und veröffentlicht ausschließlich `frontend/dist/`.
- **Release-Checkliste:**
  1. `version` in `frontend/package.json` und obersten Eintrag in `frontend/src/ui/whatsNew.ts` synchron halten (wird per `whatsNew.test.tsx` geprüft).
  2. Nutzer- und Entwickler-Doku (`README.md`, `docs/notenstaender.md`, `docs/schnelleinstieg.md`, `docs/handbuch.md`, `docs/architektur.md`) synchron auf den neuen Stand (`v1.25.0`) bringen (fließt direkt in die Offline-In-App-Hilfe ein).
  3. Core-Reinheit (`frontend/src/core/`) und `0` `as any` / `@ts-ignore` / `@ts-expect-error` sicherstellen.
  4. `npm test` und `npm run build` grün, danach sauberer Commit & Push auf `origin/main`.
