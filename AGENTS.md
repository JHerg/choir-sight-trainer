# AGENTS.md – Verbindliche Betriebs- & Stopp-Regeln für den Coding-Agenten

Lies vor jeder Sitzung zwingend `MASTERPLAN.md`, `DESIGN_SYSTEM.md` und `GATES_STATUS.md`.

## 1. Harte Gate-Disziplin & Zwangsstopp-Protokoll
1. **Strikt ein Gate pro Auftrag:** Implementiere ausschließlich das nächste offene Gate aus `GATES_STATUS.md`. Beginne NIEMALS eigenmächtig mit dem darauffolgenden Gate oder greife späteren Gates vor.
2. **Test- und Build-Pflicht vor Meldung:**
   - Jede neue Fachlogik in `frontend/src/core/` muss zuerst durch synthetische **Vitest-Unit-Tests** abgesichert werden.
   - Jeder Testlauf in Gate 1–5 muss mindestens einen tiefen **Bass-Testfall (`G2–C3`)** und einen **Sopran-Testfall (`C5–G5`)** abdecken.
   - Führe vor deiner Rückmeldung immer `npm run test` und `npm run build` (TypeScript strict) aus und behebe alle Fehler selbstständig.
3. **HARTER ZWANGSSTOPP:** Sobald alle Tests und der Build für das aktuelle Gate grün sind:
   - Aktualisiere `GATES_STATUS.md` für dieses Gate auf `BEREIT ZUR ABNAHME`.
   - **STOPPE SOFORT.**
   - Gib mir eine kurze, konkrete **3-bis-5-Punkte-Abnahme-Checkliste**, was ich jetzt live am Gerät (PC/Smartphone, Mikrofon/Kopfhörer) testen soll, und fordere mich auf, dir **2 Smartphone-Screenshots (Hoch- & Querformat)** für das Design-Review zu schicken.
4. **Commit- & Weiter-Freigabe:** Erst wenn ich explizit schreibe *„Gate X abgenommen – Commit & weiter mit Gate X+1“*, erstellst du einen sauberen Git-Commit (`gate-X-<kurzname>`), markierst Gate X als `ABGENOMMEN` und beginnst Gate X+1.

## 2. Die 6 verbindlichen Architektur-Leitplanken
1. **Keine KI-API im Live-Betrieb:** Alles während des Singens läuft 100 % lokal im Browser.
2. **Core-Reinheit:** Dateien in `frontend/src/core/` dürfen KEINE Imports aus `react`, `window`, `document`, `AudioContext` oder `opensheetmusicdisplay` enthalten.
3. **Eine einzige Zeit-Wahrheit:** Sämtliche musikalischen Zeitpunkte (Metronom, `smplr`, OSMD-Cursor, Pitch-Frames, Eigenaufnahme) nutzen ausschließlich `AudioContext.currentTime` – niemals `Date.now()` oder `setInterval` für Takt-Timing.
4. **iOS-Safari- & Bass-Audio-Pflichtregeln:**
   - `getUserMedia` IMMER mit `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`.
   - Niemals `48000` als Sample-Rate hartkodieren – immer die reale `audioContext.sampleRate` an das `AudioWorklet` übergeben.
   - `AudioContext` erst nach expliziter Nutzer-Geste starten/entsperren und nach Display-Standby automatisch `resume()` ausführen.
   - Im Bass-Profil 4096-Sample-Ringpuffer im Worklet nutzen (überlappend ausgewertet).
5. **Kopfhörer-Schutz:** Sobald beim bewerteten Singen eine Begleitstimme oder ein Metronom aktiv ist, zeigt die App einen nicht-nervigen, einmaligen Kopfhörer-Hinweis pro Sitzung an.
6. **Non-destruktive Overlays:** Lesezeichen, Atemzeichen, Bleistift-Notizen und Score-Verläufe werden immer getrennt von der MusicXML-Datei über `measure` / `noteId` gespeichert.

## 3. Das 2-Rollen-Screenshot-Review (nach jedem UI-Gate)
Wenn ich dir nach einem Gate Screenshots schicke und um das **Design-Review** bitte:
- Schalte vom Entwickler- in den **Senior-UI-Designer-Modus**.
- Prüfe die Screenshots streng gegen `DESIGN_SYSTEM.md` (Sichtbarkeits-Budget, Weißraum, 44-px-Touch-Ziele, Verbot von Technik-Werten, Hoch-/Querformat-Ruhe).
- Nenne genau die **3 größten optischen oder ergonomischen Schwachstellen** und behebe ausschließlich diese 3 Punkte in `frontend/src/ui/`, ohne `src/core/` zu verändern.