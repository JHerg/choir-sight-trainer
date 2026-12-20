# Chorraum · Gate 2

Im Probenraum zeigt die App den gesungenen Ton an. Das Mikrofon startet nach einer ausdrücklichen Aktion. Die Analyse läuft lokal, ohne Aufnahme oder Übertragung. Die Bibliothek ist noch leer.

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

## Prüfen

- `npm run test` startet Vitest einmalig.
- `npm run build` prüft TypeScript im Strict-Modus und erzeugt die PWA in `dist/`.
- `npm run preview` zeigt den letzten Build mit Manifest und Service Worker. Im normalen Entwicklungsmodus ist der Service Worker deaktiviert.
