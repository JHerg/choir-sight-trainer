# Chorraum

Im Probenraum zeigt die App den gesungenen Ton an. Das Mikrofon startet nach einer ausdrücklichen Aktion. Die Analyse läuft lokal. Die optionale Eigenaufnahme im Lesetraining bleibt im Arbeitsspeicher.

## Stück-Menü und Korrekturen

Tippe bei gestoppter Probe oben auf den Stücktitel. **Korrektur & Bleistift** aktiviert die Bearbeitung für eigene Stücke. Die Leiste unter den Noten zeigt den Modus an. **Fertig** führt zurück zur Probe. Beim Bearbeiten siehst du die Originaltonhöhe und die ungekürzten Notenwerte.

- Ein Tipp auf eine ocker markierte Stelle zeigt den Prüfgrund auch im Lesemodus. Tippe auf **Korrektur aktivieren**, wähle den fraglichen Einsatz und höre die Änderung über das Lautsprechersymbol vor. Die Halbtontasten spielen den neuen Ton direkt ab.
- Die Auswahl im Editor enthält auch überzählige Einsätze. Ändere Tonhöhe, Vorzeichen oder Notenwert und tippe auf **Geprüft speichern**. Über **Stimme** tauschst du Ton oder Pause mit einer anderen Stimme am gleichen Einsatz. Die rhythmischen Plätze bleiben erhalten. **In Pause ändern** behält die Dauer bei. **Löschen** entfernt den gewählten Einsatz direkt. Eine abweichende Taktsumme bleibt markiert.
- Setze im Bearbeitungsmodus ein **Atemzeichen** am gewählten Ton. Für ein benanntes **Lesezeichen** oder eine **Taktnotiz** gib zuerst den Text ein. Öffne eine Markierung im Stück-Menü, um die Probe an diesem Takt zu beginnen. **Zum Anfang** setzt den Einstieg zurück. Die Markierungen liegen separat auf diesem Gerät und sind im MusicXML-Export nicht enthalten.
- **Seiten ergänzen** übernimmt die bisherige Fassung und schickt sie mit den neuen Seiten an den lokalen OMR-Dienst. Verwende dieselbe Stimmenzahl und Reihenfolge. Das Stück wird erst nach erfolgreicher Prüfung ersetzt. Prüfe den Übergang und die neuen Takte.
- **MusicXML exportieren** lädt die korrigierte Partitur herunter. Zurück aus MuseScore öffnest du die XML- oder MXL-Datei in der Bibliothek über **Importieren**. Eine geänderte Datei erhält einen eigenen Eintrag.
- Der Papierkorb neben einem eigenen Stück entfernt es nach Bestätigung dauerhaft mit seinen Markierungen und stückbezogenen Einstellungen. Eingebaute Stücke sind geschützt.

## Noten scannen

Starte Docker Desktop im Linux-Container-Modus. Führe im Projektstamm `docker compose up -d --build --wait omr-service` aus. Der erste Build lädt [Audiveris 5.11.0](https://github.com/Audiveris/audiveris/releases/tag/5.11.0) und die Python-Pakete. Starte anschließend im Ordner `frontend` die App wie unten beschrieben. Zum Beenden des Dienstes dient `docker compose stop omr-service` im Projektstamm.

1. Öffne **Bibliothek → Eigene Partituren → Noten scannen**. Fotografiere je eine Seite mit allen Stimmen oder wähle mehrere Bilder und PDFs. Der Browser bereitet die Seiten einzeln auf. Ein Stapel darf bis zu zwölf Seiten und nach der Aufbereitung bis zu 48 MB umfassen.
2. Tippe auf das Vorschaubild und ziehe die vier Punkte an die Blattecken. Die Vorschau zeigt den farbigen Ausschnitt. Die Kontrastoption wirkt erst bei der Erkennung. **Übernehmen** entzerrt die Seite. Die Pfeile verschieben sie. Die weiteren Symbole drehen, ersetzen per Kamera oder entfernen eine Seite.
3. **Ziel-Stimme** übernimmt dein Profil. **Alle Stimmen (SATB für Mixer)** öffnet die gewählte Stimme und behält die übrigen Stimmen im Mixer. **Nur Ziel-Stimme extrahieren** speichert eine Einzelstimme. Beim Anhängen von Seiten gelten die ursprünglichen Einstellungen.
4. Vergib einen Titel und tippe auf **Partitur erkennen**. Lass die Bibliothek während der Erkennung geöffnet. Die App speichert das Ergebnis mit dem Prüfbericht in IndexedDB. Über **Abspielen** hörst du den Scan. Im Reglermenü unter **Scan prüfen** findest du die Seitenbereiche und Hinweise zu gelben Takten. Die Nummern laufen über alle Seiten hinweg. Ein verkürzter erster Takt kann ein gewollter Auftakt sein. Der Prüfbericht kann musikalisch plausible Lesefehler übersehen.

Bei mehrstimmigen Chorsätzen müssen die Klammer links und die Taktstriche rechts vollständig im Bild sein. Der Dienst verfolgt die Linien und richtet zusammengehörige Systeme gemeinsam aus. Wenn Zeilenzahl und Umbrüche der erkannten Partitur der ermittelten Seitenstruktur widersprechen, fordert die App eine neue Aufnahme an. Bereits gespeicherte Scans bleiben unverändert.

Bei zwei gemeinsam genutzten Notenzeilen erhältst du unter **Meine Stimme** Sopran und Alt im Violinschlüssel sowie Tenor und Bass im Bassschlüssel. Bei fehlenden Takten in einer der Zeilen markiert der Dienst ergänzte Platzhalterpausen im Prüfbericht. Prüfe den Übergang am Zeilenende. Verwende für die Erkennung möglichst das Originalfoto in voller Auflösung. Der Dienst filtert helle Textmarker vor der Umwandlung in Graustufen. Die Einzelansicht zeigt die gelben Hinweise der betreffenden Stimme. **Scan prüfen** enthält weiterhin den vollständigen Bericht. Wenn die Mehrheit der Stimmen die angegebene Taktlänge exakt bestätigt, begrenzt die App überlange Ereignisse anderer Stimmen für die Vorschau und Wiedergabe auf die Taktgrenze. Das gespeicherte MusicXML bleibt erhalten.

### Lokaler Scan-Dienst

Bei `npm run dev:lan` leitet Vite `POST /api/omr/scan` an `http://127.0.0.1:8000/scan` weiter. Das Smartphone braucht Zugriff auf den Vite-Server im privaten WLAN. Der Dienst hat keine Benutzeranmeldung und bleibt lokal. In der Produktionsversion erklären „Noten scannen“ und „Seiten ergänzen“, wie du die lokale App nutzt. Dort kannst du Stücke als MusicXML exportieren und anschließend in der Pages-Version importieren. Die beiden Adressen haben getrennte Browser-Speicher.

Die Schnittstelle erhält in der Reihenfolge des Stapels je ein Multipart-Feld `pages` (JPEG, PNG, WebP oder PDF). Die optionalen Felder `target` (`soprano`, `alto`, `tenor`, `bass`), `scope` (`all`, `target`) und `contrast` (ein Wahrheitswert je Datei) steuern die Erkennung. Die [Audiveris-Kommandozeile](https://audiveris.github.io/audiveris/_pages/guides/advanced/cli/) verarbeitet die Seiten in einem Stapellauf. Der Dienst führt die Stimmen in Systemreihenfolge zusammen. Die Seiten müssen dieselbe Stimmenzahl und Reihenfolge haben und an Taktgrenzen wechseln. music21 prüft Taktdauern, Schlüssel und Vorzeichen. Die Antwort enthält `musicXml` und `report` mit Seitenbereichen, Gesamt- und Seitentaktnummern. Die temporären Bild- und Exportdateien werden nach dem Auftrag gelöscht. Bei einem Fehler bleibt die Vorschau zum erneuten Versuch geöffnet.

Der Dienst berücksichtigt die EXIF-Drehung und begrenzt die lange Bildkante vor Audiveris auf 2400 Pixel. Er filtert helle Markierungen vor der Graustufenumwandlung. Erkennt Audiveris auf einer gefilterten oder kontrastverstärkten Seite keine oder mehrere Partituren, wiederholt der Dienst den Stapel einmal ohne diese beiden Filter. Für eine Seite gilt pro Versuch ein Zeitlimit von 120 Sekunden. Jede weitere Seite erhöht das Limit um 35 Sekunden.

Mit `docker compose logs --tail 100 omr-service` findest du im Projektstamm die Scan-Diagnose. Die `scan_id` verbindet Uploadgröße, Bildmaße, Vorbereitungszeit, Audiveris-Laufzeit, Exit-Code und Exporte mit der Antwort. Bei Fehlern stehen der Code und die Meldung in der Antwort und im Log. `NO_EXPORT` bedeutet, dass Audiveris keine Partitur geliefert hat. `MULTIPLE_EXPORTS` weist auf mehrere getrennte Partituren für eine Seite hin. Ein Prozess-Timeout ergibt HTTP 504 mit `AUDIVERIS_TIMEOUT`.

Die Diensttests laufen im Projektstamm mit `docker build --target tests -t chorraum-omr-tests omr-service` und `docker run --rm chorraum-omr-tests`.

## Gespeicherte Einstellungen

Auf demselben Gerät und unter derselben Browseradresse merkt sich Chorraum die zuletzt gewählte Tonart der Bibliothek, den Notenzoom, den Trainingsmodus, die Lernhilfen, die Bewertungsstrenge und die Tempoeinstellungen. Solange du keinen Schlüssel gewählt hast, beginnen die einstimmigen Übungen für Bass und Tenor im Bassschlüssel, für Alt und Sopran im Violinschlüssel. Deine eigene Schlüsselwahl hat Vorrang. Importierte Partituren behalten ihre notierten Schlüssel.

Stimme und Mischung im Chor, Taktbereich, Transposition und der Schalter für die Eigenaufnahme gelten je Stück. Das Öffnen eines Stücks startet weder das Mikrofon noch eine Aufnahme. Die Audiodaten bleiben ausschließlich im Arbeitsspeicher.

**Standard wiederherstellen** unten im Notenmenü setzt den Bibliotheksfilter, die allgemeinen Lesetrainingseinstellungen und die Auswahl für das aktuelle Stück zurück. Andere Stücke behalten ihre eigenen Einstellungen. Im Einsingmenü setzt die Schaltfläche nur die dortigen Übungseinstellungen zurück. Dein Stimmprofil, die Kalibrierung und deine Partituren bleiben erhalten.

## Vierstimmige Chorprobe

Öffne **Bibliothek → Chorprobe → Abend am Fluss · SATB** und setze Kopfhörer auf. Wähle **Im Takt** und öffne das Reglermenü. Unter **Meine Stimme** wählst du die Linie, die du singen willst. Die App zeigt zunächst nur deine Stimme. **Alle Stimmen zeigen** blendet die übrigen Stimmen mit 30 % Deckkraft ein. Über **Transposition** verschiebst du die gesamte Partitur und alle klingenden Stimmen um bis zu sechs Halbtöne.

**Stimmen mischen** öffnet die Lautstärke für jede Stimme sowie Solo, Stumm und die Klangwahl zwischen Klavier, Cello und Fläche. Lautstärke und Schalter lassen sich auch während der Wiedergabe ändern. Die Werte für deine Stimme und die übrigen Stimmen sind bei **Solo lernen** 100 % / 0 %, bei **Fokus-Probe** 100 % / 25 %, bei **Stütze leise** 35 % / 75 % und bei **Chor-Karaoke** 0 % / 80 %.

- **Phrasen-Loop** spielt die ausgewählten Takte vor, zählt einen Takt ein und bewertet das Nachsingen. Beginne mit Takt 5 bis 8 bei 80 BPM. Aktiviere die **Tempo-Rampe** mit Zieltempo 85 BPM. Ab 85 % der Punkte steigt das Tempo um 5 BPM bis zum Ziel. Ein erfolgreicher Durchlauf im Zieltempo beendet die Schleife. Ohne Rampe wiederholt sich die Phrase bis zum Stoppen.
- **Führung ausblenden** führt durch drei Durchläufe mit 100 %, 35 % und 0 % Führungsstimme. Die anderen Stimmen folgen dem Mixer.
- **Prüfungs-Durchlauf** spielt das ganze Stück ohne Führungsstimme. Tippe in der farbigen Taktübersicht der Auswertung auf einen Takt, um ihn als Phrase nachzuüben.
- **Reibung & Halten** gibt dir den ersten Ton deiner Stimme vor. Halte ihn nach dem Einzählen acht Schläge gegen eine Gegenstimme, die bis auf einen Halbton an deinen Ton heranrückt.

Aktiviere vor dem Singen bei Bedarf **Eigenaufnahme**. Unter **Auswertung** kannst du zwischen **A · Referenz** und **B · Aufnahme** umschalten. Die Begleitung läuft an derselben Stelle weiter. Die Klatsch-Kalibrierung gleicht die Mikrofonlatenz aus. Stoppen im Loop zeigt den letzten vollständigen Durchlauf. Beim nächsten Start, Ändern der Trainingsauswahl oder Verlassen der Partitur wird die Aufnahme verworfen.

## Vom Blatt singen

1. In der **Bibliothek** eine Tonart und eine der sechs Schwierigkeitsstufen wählen. Der Einstieg **Erste Schritte** in C-Dur wechselt taktweise zwischen Violin- und Bassschlüssel.
2. Unter dem Notenblatt **Im Takt** wählen und die Melodie am Klavier anhören. Der Cursor folgt der Audiouhr. Mit **−** und **+** die Notengröße anpassen. Drehen des Geräts setzt die Übung an derselben Stelle fort.
3. Im Modus **Warten** das Mikrofon antippen. Der Cursor geht nach mindestens 300 ms auf dem Zielton weiter. Stille und falsche Töne unterbrechen die Haltezeit. Pausen werden im Warte-Modus übersprungen.
4. Über das Reglersymbol unten rechts den Schlüssel, die Stimmlage, die Oktave und die Stufenhilfe einstellen. Im großen System wandert die Melodie zwischen zwei Notenzeilen. Bei angepasster Oktave singen Bass und Tenor die Violinschlüsselzeile eine Oktave tiefer, Alt und Sopran die Basszeile eine Oktave höher. Die Einstellung **Wie notiert** folgt der Partitur.
5. **1–7 im ersten Durchlauf** blendet die Zahlen nach dem vollständigen Durchlauf aus. Alternativ bleiben Zahlen oder Do–Re–Mi sichtbar. Das kleine Live-Notensystem ist standardmäßig aus. Wenn du es beim Klavierspiel einschaltest, verwende Kopfhörer.

### Singen und Rhythmus auswerten

Öffne **Bibliothek → Punktierter Tanz → Reglersymbol → Training**. Bei einer Bewertung gibt es einen Takt zum Vorzählen. Mit Metronom oder Klavier Kopfhörer verwenden. Die Klatsch-Kalibrierung aus dem Probenraum korrigiert die Einsatzzeit. Der Browser wertet die Übung lokal aus. Die Eigenaufnahme ist standardmäßig ausgeschaltet.

- **Singen mit Bewertung** prüft die Tonhöhe, die Tonruhe, den Einsatz und die Haltedauer. Die optionale Intonationskurve zeigt die letzten drei Sekunden relativ zum Zielton. Die Mitte entspricht der Zielhöhe, senkrechte Striche markieren Notenwechsel. Die Kurve teilt sich den Platz mit dem optionalen Live-Notensystem.
- **Rhythmus · Ta** berücksichtigt Einsatz und Dauer unabhängig von der Tonhöhe. In Takt 2 und 5 von „Punktierter Tanz“ drei Schläge halten und auf der Vier schweigen.
- **Rhythmus · Klatschen** erwartet einen Klatscher pro Note. Die Pausen bleiben frei. Die Tonhöhe und die Dauer des Klatschens spielen keine Rolle.
- **Zählzeiten** schreibt Viertel oder Achtel über die Noten. **Nur im ersten Durchlauf** blendet diese Hilfe nach dem ersten vollständigen Durchlauf aus. Die betonte Eins, das Metronom und der leise Achtelklick lassen sich im selben Menü einstellen.

Nach dem letzten Ton zeigen die Notenköpfe die Ergebnisse. **Auswertung** öffnet die Hinweise je Takt und Ton. Grün zählt voll, Gelb zur Hälfte. Rote und verpasste Noten bringen keine Punkte. Ab 65 % der möglichen Punkte ist der Durchlauf bestanden.

Im Reglermenü erscheint bei bewerteten Übungen direkt unter **Training** die **Bewertungsstrenge**. Deine Wahl bleibt lokal in IndexedDB gespeichert. Beim Klatschen zählt nur der Einsatz, bei „Ta“ zusätzlich die Haltedauer.

| Stufe | Tonhöhe grün / gelb bis | Einsatz grün / gelb bis | Sauber gehalten ab |
| --- | --- | --- | --- |
| Locker | ±50 / ±75 Cent | ±200 / ±320 ms | 55 % |
| Chor (Standard) | ±35 / ±65 Cent | ±150 / ±260 ms | 65 % |
| Präzise | ±20 / ±40 Cent | ±100 / ±180 ms | 80 % |

Beim Legato bewertet die App jeden Ton einzeln. Kurze Atempausen sind erlaubt. Ein Überziehen zählt nur vor einer Pause oder am Stückende. Die Tonhöhe wird anhand der mittleren Abweichung (Median) beurteilt. Die ersten 150 ms und letzten 80 ms bleiben für Tonhöhe und Tonruhe außen vor, bei kurzen Noten höchstens 25 % am Anfang und 20 % am Ende.

### Eigene Noten

Das Importsymbol in der Bibliothek öffnet lokale MusicXML-Dateien im Format `.xml`, `.musicxml` und `.mxl` (bis 5 MB). Exportiere den Chorsatz als `score-partwise`, möglichst mit benannten Stimmen. Die Partitur bleibt in IndexedDB. Die App trennt Partien, Notenzeilen und Stimmen, auch in gemeinsamen Systemen. Bei unbeschrifteten Stimmen wird die Zuordnung aus Reihenfolge, Schlüssel und Stimmlage abgeleitet. Prüfe sie über **Solo lernen**. Wiederholungen werden in geschriebener Reihenfolge gelesen. Die Originaldatei bleibt bei der Transposition und beim Üben unverändert. Die vier Schlüsselvarianten sind für die 18 einstimmigen Übungen verfügbar.

Die Übungsdateien in `public/exercises/` und ihr Katalog lassen sich mit `node scripts/exercises.mjs` aus den enthaltenen Melodien neu erzeugen.

## Stimme und Kalibrierung

1. Über **Bass** die Stimmlage auswählen. Das Menü schließen und **Mikrofon starten** antippen. Einen Ton drei Sekunden lang halten, dann kurz schweigen.
2. Für die Kalibrierung Kopfhörer aufsetzen. Im Stimmlagenmenü **Kalibrieren · 3 Sekunden** wählen und zu jedem der vier Klicks einmal mitklatschen. Das Mikrofon bleibt danach zum Singen aktiv. **Stoppen** oder das Verlassen des Probenraums gibt es frei.
3. Unter **Audio-Diagnose** den Messwert prüfen. Er enthält auch den persönlichen Klatschzeitpunkt. Mindestens drei übereinstimmende Einsätze sind nötig. Ein fehlgeschlagener Versuch behält den letzten gültigen Wert bei, anfangs gelten 60 ms.
4. Stimmlage und Messwert werden im Browser in IndexedDB gespeichert. Nach einem Wechsel der Kopfhörer oder des Mikrofons erneut kalibrieren.

Das Worklet liegt unter `src/audio/pitch-processor.ts`. Vite bündelt es mit `pitchy` als lokale Datei für `audioWorklet.addModule()`.

## Einsingen und Wiedergabe

Im Probenraum bei ausgeschaltetem Mikrofon **Einsingen** öffnen. Über das Reglersymbol neben **Starten** lassen sich Übung und Tempo einstellen. Alle drei Übungen dauern jeweils zwei Minuten. Das Tempo ist in Viererschritten von 60 bis 120 BPM wählbar, damit die letzte Phrase vollständig bleibt. Für Änderungen die Wiedergabe stoppen. Beim Üben bleibt das Mikrofon aus.

- **Einsingen** beginnt auf Wunsch mit der Kadenz I–IV–V–I. Vor dem Start der zwei Minuten hörst du den ersten Einsatzton für zwei Schläge und hast zwei Schläge zum Einatmen. Singe den Dreiklang auf und ab und halte den Grundton bis einschließlich Schlag sechs. Auf Schlag sieben spielt das Klavier den Grundton der nächsten Stufe. Atme auf Schlag acht ein und singe auf der nächsten Eins wieder mit. Die letzten beiden Schläge der Übung bleiben frei. Das Metronom läuft bei Bedarf durch.
- **Mehrspurtest** kombiniert Klavier, Cello und eine weiche Klangfläche. Für den Taktvergleich das Metronom bei 80 BPM eingeschaltet lassen und während der Wiedergabe in den Übungseinstellungen scrollen.
- **Metronom** spielt allein im Viervierteltakt. Die Eins klingt höher.

### Klänge

Die App lädt die Samples lokal aus `public/sounds/`. Der Service Worker nimmt sie in den Offline-Cache auf. Die Klangfläche entsteht im Browser aus leicht gegeneinander verstimmten Sinustönen.

- Klavier aus [Splendid Grand Piano](https://github.com/sfzinstruments/SplendidGrandPiano) (Public Domain), elf Mp-Samples im [M4A-Format für smplr](https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano).
- Cello aus [Versilian Studios Chamber Orchestra 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) (CC0), sechs Aufnahmen aus `Strings/Cello Section/susvib` mit der Endung `_v1_1.wav`. Der Vorlauf wurde gekürzt, die ersten vier Sekunden mit einer Ausblendung am Ende als Mono-MP3 gespeichert.

## Lokal starten

Alle Befehle laufen im Verzeichnis `frontend`. Getestet mit Node.js 24 und npm 11.

```powershell
npm ci
npm run dev
```

Die Abhängigkeiten sind nach der Ersteinrichtung bereits installiert. `npm run dev` startet Vite lokal über HTTPS. Beim ersten Start lädt `vite-plugin-mkcert` das Werkzeug mkcert herunter und kann eine Windows-Bestätigung für die lokale Zertifizierungsstelle anfordern.

## Auf dem Smartphone testen

1. PC und Smartphone mit demselben privaten WLAN verbinden. Im Ordner `frontend` mit `npm run dev:lan` starten. Dieser Befehl macht den Entwicklungsserver im Netzwerk erreichbar.
2. Für eine vertrauenswürdige HTTPS-Verbindung das öffentliche Zertifikat `%USERPROFILE%\.vite-plugin-mkcert\rootCA.pem` vom eigenen PC auf das eigene Testgerät übertragen und dort als vertrauenswürdiges CA-Zertifikat einrichten. Die privaten Schlüssel, insbesondere `rootCA-key.pem`, bleiben auf dem PC. Das Zertifikat nach Ende der Testphase vom Smartphone entfernen.
3. Am Smartphone die von Vite unter `Network` ausgegebene HTTPS-Adresse des WLAN-Adapters öffnen. Bei einer Zertifikatswarnung die Adresse und das Vertrauen zum Zertifikat prüfen. Im Querformat bleiben die Einstellungen unten rechts erreichbar.
4. Zum Beenden im Terminal `Strg+C` drücken.

## GitHub Pages

Zieladresse ist [Chorraum auf GitHub Pages](https://jherg.github.io/choir-sight-trainer/). Vor der Freigabe den Git-Verlauf einschließlich der Autorendaten prüfen. Dateien in `public/` werden mit ausgeliefert. Der Build akzeptiert dort nur die vorgesehenen App-Icons, Übungen und Klänge. Private Scans außerhalb des Projekts aufbewahren.

Nach der Freigabe im Repository unter **Settings → Pages → Build and deployment → Source** die Option **GitHub Actions** wählen. Der Workflow `deploy-pages.yml` läuft bei einem Push auf `main` oder manuell über **Actions**. Er verwendet Node 24, installiert den Stand aus der Lockdatei, prüft TypeScript und Vitest und veröffentlicht ausschließlich `frontend/dist`.

Die Produktionsversion läuft unter `/choir-sight-trainer/`. Der lokale Entwicklungsserver bleibt unter `/`. Die Navigation erfolgt innerhalb der App ohne URL-Wechsel. Für den Offline-Test zuerst online öffnen und die Installation des Service Workers abwarten. Dann offline erneut öffnen und ein Stück abspielen.

## Prüfen

- `npm run test` startet Vitest einmalig.
- `npm run test -- --coverage --coverage.include=src/core/scoringEngine.ts` misst zusätzlich die Testabdeckung der Auswertung.
- `npm run build` prüft TypeScript im Strict-Modus und erzeugt die PWA in `dist/`.
- `npm run preview` zeigt den letzten Build mit Manifest und Service Worker unter `/choir-sight-trainer/`. Im normalen Entwicklungsmodus ist der Service Worker deaktiviert.
- `npm run test:mobile` prüft den letzten Build in einem frischen lokalen Chrome-Profil mit Testmikrofon, einschließlich aller Dateien, Hoch- und Querformat, Scan-Hinweis und Offline-Neustart. Dafür muss Chrome installiert sein.
