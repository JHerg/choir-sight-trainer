# Chorraum – Das Handbuch

Dieses Handbuch erklärt alle Funktionen von **Chorraum** nach typischen Situationen in Probe, Auftritt und zu Hause. Für den schnellen Einstieg genügt oft der [Schnelleinstieg](./schnelleinstieg.md).

---

## 1. Probenraum & Werkzeuge

Der **Probenraum** ist deine Startseite. Oben wählst du deine **Stimmlage** (`Bass`, `Tenor`, `Alt`, `Sopran`), darunter findest du **Weiterüben** (dein zuletzt geöffnetes Stück bzw. das Beispielstück *Abend am Fluss*) und drei gleichberechtigte **Werkzeuge**:

### Anstimmen (Stimmpfeife & Klaviatur)

- **Ton wählen:** Tippe auf eine Taste der Mini-Klaviatur, direkt auf eine Linie oder einen Zwischenraum im Notensystem oder nutze `− Oktave / + Oktave` sowie den Schlüssel-Umschalter (`Violin`, `Tenor 8vb`, `Bass`).
- **Einzelton, Dur oder Moll:** Über den Umschalter wählst du zwischen einem einzelnen Ton oder einem gebrochenen Dreiklang (Grundton → Terz → Quinte).
- **Klang:** Wechsle zwischen **Klavier** und weicher **Stimmpfeife** (100 % offline, ganz ohne Mikrofon).
- **Nachsingen prüfen (optional):** Erst wenn du **Nachsingen prüfen** antippst, schaltet sich kurz das Mikrofon ein und zeigt dir mit ruhiger Rückmeldung (*sauber*, *leicht zu tief/hoch*), ob du den Ton getroffen hast.

### Einsingen (2 Minuten)

- Wählt automatisch deine Stimmlage und führt dich in zwei Minuten durch eine sanfte Aufwärm-Sequenz mit Klavier.
- Über das Reglersymbol neben **Starten** änderst du Übungsart (**Einsingen**, **Mehrspurtest**, **Metronom**), Start-Tonart, Tempo (`60–120 BPM`), Kadenz-Vorspiel und Klick.

### Ton prüfen & Klatsch-Kalibrierung

- **Ton prüfen:** Öffnet das Mikrofon und zeigt deinen gesungenen Ton in Echtzeit im Notensystem und als Notennamen an.
- **Klatsch-Kalibrierung:** Tippe im Stimmlagen-Menü (oben rechts neben *Dein Probenraum*) auf **Kalibrieren · 3 Sekunden**, setze Kopfhörer auf und klatsche zu den vier Klicks mit. So gleicht Chorraum die individuelle Mikrofon-Verzögerung deines Geräts für rhythmische Bewertungen aus.

---

## 2. Bibliothek & Auftrittsmappen

In der **Bibliothek** wechselst du oben zwischen **Alle Stücke** und **Mappen**.

### Eigene Stücke, Demo & Übungen

- **Chorprobe:** Das vierstimmige Beispielstück *Abend am Fluss · SATB* steht jederzeit zum Ausprobieren bereit.
- **Importieren:** Über **Importieren** oben rechts lädst du eigene MusicXML-Dateien (`.xml`, `.musicxml` oder komprimierte `.mxl` bis 5 MB).
- **Neue Fassung erkennen:** Importierst du eine überarbeitete Datei mit demselben Stücktitel, fragt Chorraum, ob du das bestehende Stück **ersetzen** möchtest (deine Bleistift-Stempel, Kurz-Notizen, Lesezeichen und Mixer-Einstellungen bleiben dabei erhalten – fällt eine markierte Note weg, wird ihre Kurz-Notiz sicher als Taktnotiz bewahrt) oder **als neues Stück anlegen** willst.
- **Noten im Netz suchen:** Durchsucht den Bach-Choral-Katalog direkt und findet über Wikidata kostenlose Werkseiten (CPDL, IMSLP).
- **Stück verwalten (`···`):** Rechts neben jedem eigenen Stück öffnet `···` die Aktionen **Umbenennen**, **Duplizieren** (erzeugt eine unabhängige, bearbeitbare Kopie) und **Löschen** (warnt vorab, falls das Stück in einer Mappe liegt).
- **Schreibschutz (Übe-Fassung für den Chor):** Beim **Teilen** oder **MusicXML exportieren** einer eigenen bearbeitbaren Partitur wählst du zwischen **Bearbeitbar** (Standard) und **Schreibgeschützt**. In einer schreibgeschützten Datei (`🔒`) sind Noten und Text vor versehentlichem Ändern geschützt; eigene Bleistift-Notizen, Lesezeichen, Mixer-Einstellungen, Strophenwahl, Notenständer und Druck bleiben vollständig nutzbar. Über **Duplizieren** entsteht bei Bedarf wieder eine bearbeitbare Kopie.
- **Übungen:** 18 aufbauende Vom-Blatt-Übungen in C-, G- und F-Dur (Stufen 01–06).

### Auftrittsmappen (Setlists)

Auftrittsmappen verknüpfen Stücke aus deiner Bibliothek in fester Reihenfolge für Proben, Gottesdienste oder Konzerte – ohne doppelte Kopien anzulegen.

1. Tippe im Reiter **Mappen** auf **Neue Mappe** und vergib einen Namen (z. B. *Weihnachtskonzert*).
2. Tippe auf **+ Stück**, um Lieder aus deiner Bibliothek (auch *Abend am Fluss*) hinzuzufügen. Bereits enthaltene Stücke sind markiert.
3. Sortiere die Reihenfolge mit `↑` und `↓`. Entfernen über `×` nimmt ein Stück nur aus der Mappe – in deiner Bibliothek bleibt es erhalten.
4. **Strophen je Stück festlegen:** Bei Liedern mit 2 oder mehr Strophen erscheinen direkt an der Karte die Strophen-Tasten (`Alle`, `1`, `2`, `3` …). Du kannst eine oder mehrere Strophen auswählen (z. B. `1` und `3`). Öffnest du das Stück aus der Mappe, gelten genau diese Strophen – spontane Änderungen während einer Probe überschreiben weder deine gespeicherte Mappe noch deine eigenen Stück-Einstellungen.

### Mappen im Chor teilen & importieren

- **Teilen:** Tippe in der Mappe auf **Teilen**. Chorraum erstellt eine einzelne `.chorraum-mappe.json`-Datei mit allen enthaltenen Noten, der Reihenfolge und der Strophenwahl. **Deine persönlichen Bleistift-Notizen, Lesezeichen, Zoom-, Stimm- und Mixer-Einstellungen werden niemals mitgeteilt.**
- **Importieren:** Unter **Mappen → Mappe importieren** öffnest du eine geteilte `.chorraum-mappe.json`-Datei. Vor dem Übernehmen zeigt die Vorschau exakt, welche Stücke neu sind, welche unverändert verknüpft werden und wo es Abweichungen gibt:
  - Bei **gleicher Mappe** wählst du zwischen **Bestehende aktualisieren** und **Als neue Mappe**.
  - Bei **geänderten Stücken** entscheidest du je Stück zwischen **Bestehendes behalten** (Standard), **Aktualisieren** (ersetzt die Noten und behält deine Markierungen) oder **Als Kopie**.

---

## 3. Partitur & Üben

Tippe in der Bibliothek oder in einer Mappe auf ein Stück, um die **Partituransicht** zu öffnen.

### Übungsmodi

- **Warten:** Das Mikrofon hört zu und der Marker rückt erst weiter, wenn du jeden Ton mindestens 0,3 Sekunden sauber gehalten hast. Pausen werden automatisch übersprungen.
- **Im Takt:** Das Klavier (bzw. dein Chor-Mixer) spielt das Stück im Tempo vor, während der Marker mitläuft. **In diesem Modus bleibt das Mikrofon vollständig ausgeschaltet** – ideal zum entspannten Anhören ohne störendes Mikrofon-Symbol.
- **Weitere Trainingsmodi (im Mixer unter „Training“):**
  - **Singen mit Bewertung:** Nach einem Takt Vorzählen bewertet Chorraum Tonhöhe, Einsatz, Tonruhe und Haltedauer lokal im Browser (wählbare Strenge: *Locker*, *Chor*, *Präzise*). Optional mit **Intonationskurve** und **Eigenaufnahme** (bleibt nur im Arbeitsspeicher für den direkten A/B-Vergleich).
  - **Rhythmus · Ta / Klatschen:** Trainiert gezielt Einsatz und Tondauer unabhängig von der Tonhöhe.
  - **Phrasen-Loop:** Spielt den gewählten Abschnitt vor, zählt ein und bewertet dein Nachsingen – auf Wunsch mit automatischer **Tempo-Rampe** (+5 BPM ab 85 %).
  - **Führung ausblenden:** Drei Durchläufe mit 100 %, 35 % und 0 % eigener Führungsstimme.
  - **Prüfungs-Durchlauf:** Das ganze Stück ohne Führungsstimme mit farbiger Takt-Auswertung.
  - **Reibung & Halten:** Trainiert das sichere Halten eines Tons gegen eine bewegte Gegenstimme.

> **Kopfhörer-Tipp:** Sobald beim bewerteten Singen eine Begleitung oder das Metronom mitläuft, empfiehlt sich ein Kopfhörer, damit das Mikrofon nur deine Stimme hört.

### Stimmen-Mixer, Takt-Bereich & Loop

Tippe unten rechts auf **Mixer**:

- **SATB-Stimmen mischen:** Wähle unter **Meine Stimme** deine Linie, blende optional **Alle Stimmen zeigen** ein und passe über **Stimmen mischen** Lautstärke, **Solo**, **Stumm** und Klang (*Klavier*, *Cello*, *Fläche*) oder die Presets (*Solo lernen*, *Fokus-Probe*, *Stütze leise*, *Chor-Karaoke*) an – auch live während der Wiedergabe.
- **Takt-Bereich & Wiederholen:** Wähle **Von Takt** und **Bis Takt** sowie auf Wunsch **Abschnitt wiederholen** (`↻`). Ein eingeschränkter Abschnitt läuft geradlinig von Start- bis Endtakt; im ganzen Stück bleiben Wiederholungszeichen aktiv. Oben in der Statuszeile erscheint eine kleine Pille (z. B. `Takte 4–8 · ↻`), über deren `×` du Bereich und Schleife mit einem Tipp zurücksetzt.
- **Transposition, Text & Lernhilfen:** Verschiebe die Partitur um bis zu ±6 Halbtöne, blende **Text anzeigen** oder einzelne **Strophen** ein/aus, aktiviere **Stufen** (`1–7` oder `Do–Re–Mi`), **Zählzeiten** (`Viertel`/`Achtel`) und das **Tempo** (`40–160 BPM`).
- **Audio exportieren (WAV):** Über **Mehr → Audio exportieren** erstellst du direkt aus deinen aktuellen Mixer-, Tempo-, Transpositions- und Bereichs-Einstellungen eine fertige Übe-Audiodatei (*Kompakt* für Messenger oder *Hoch* in Stereo) zum Offline-Hören oder Teilen im Chor.

---

## 4. Notenständer (Probe & Auftritt)

Tippe in der Partitur oben rechts auf **Mehr → Notenständer**. Der Notenständer nutzt die gesamte Bildschirmfläche mit ruhigem, mattem Notenpapier und hält das Display automatisch wach (sofern vom Browser unterstützt).

- **Blättern:** Tippe auf den **rechten Rand** (nächste Seite) oder **linken Rand** (vorherige Seite), wische horizontal oder nutze Pfeiltasten / Bluetooth-Blätterpedale (`Leertaste`, `Pfeil links/rechts`, `Bild auf/ab`).
- **Steuerleiste ein- und ausblenden:** Tippe in die **Mitte** des Bildschirms.
- **Notengröße (`− | 100 % | +`):** Skaliert das Notenbild in glatten 10-%-Schritten (`70 %` bis `150 %`) mit echtem Zeilenumbruch – dein aktueller Takt bleibt dabei verankert. Ein Tipp auf den Prozentwert springt zurück auf `100 %`. Die Einstellung wird getrennt von der Leseansicht gespeichert.
- **Mappen-Wechsler (`‹ 1/2 ›`):** Hast du das Stück aus einer Auftrittsmappe geöffnet, springst du direkt in der Notenständer-Leiste zum vorherigen oder nächsten Stück, ohne den Notenständer zu verlassen.
- **Strophen & Wiederholungen ausrollen:** Tippe bei mehrstrophigen Liedern oder Stücken mit **1./2. Haus** in der Leiste auf **Alle** (bzw. **Str. …** oder **1./2.**):
  - Wähle bei mehreren Strophen beliebige Strophen einzeln oder kombiniert aus (gemeinsame Refrains bleiben automatisch sichtbar).
  - Aktiviere **Strophen hintereinander** (bei einstrophigen oder instrumentalen 1./2.-Haus-Stücken **Wiederholung ausrollen**), um alle Durchläufe ohne Zurückspringen nacheinander auszuschreiben – jeweils mit klarer Überschrift (`1. Strophe` / `2. Strophe` bzw. `1. Durchlauf` / `2. Durchlauf`) über dem System. Der aktive Modus ist am geschlossenen Button an `· ↓` erkennbar; Schlüsselwechsel im wiederholten Block werden automatisch wiederhergestellt und deine Bleistift-Stempel erscheinen jeweils im passenden Durchlauf (1. Haus nur im 1., 2. Haus nur im 2. Durchlauf).

> **Wann ist das Ausrollen nicht verfügbar?**  
> Das Ausrollen funktioniert zuverlässig für Lieder mit mindestens zwei gewählten Strophen (mit einfachen `|: ... :|`-Blöcken oder ohne Wiederholungszeichen) **sowie** für einfache 2-Durchlauf-Wiederholungen mit **1. und 2. Haus** (auch bei ungleich langen Häusern, Vorspiel, Nachspiel und ausgeblendetem Text). Bei komplexen Sprungzeichen (**Da Capo / D.C.**, **Dal Segno / D.S.**, **Coda**, **Fine**, **3+ Häusern** oder Mehrfach-Klammern wie `1., 2.`, verschachtelten Wiederholungen, mehr als 2 Strophen in einem 1./2.-Haus-Block) oder sehr langen Stücken (über **240 ausgerollte Takte**) bleibt der Schalter bewusst deaktiviert, damit niemals fehlerhafte Noten entstehen. Die Einstellung für den Notenständer bleibt dennoch für andere Stücke gespeichert.

---

## 5. Drucken & PDF

Tippe in der Partitur oben rechts auf **Mehr → Drucken / PDF**. Chorraum setzt eine saubere, kontrastreiche Schwarz-Weiß-Druckfassung im Vektorformat (ohne Glas-Effekte oder Schatten):

- **Notengröße:** 4 feste Stufen (**Kompakt**, **Normal**, **Groß**, **Sehr groß**).
- **Format:** **A4 Hochformat** oder **A4 Querformat**. Die geschätzte **Seitenzahl** aktualisiert sich vorab live.
- **Liedtexte, Strophen & Ausrollen:** Wähle **Liedtexte drucken**, filtere bei Bedarf Strophen und schalte optional **Strophen hintereinander** (bzw. bei einstrophigen oder textlosen 1./2.-Haus-Stücken **Wiederholung ausrollen**) ein. Die Druck-Einstellung wird **getrennt** vom Notenständer gespeichert, damit du am Tablet hintereinander lesen kannst, ohne beim Drucken versehentlich mehr Papier zu verbrauchen.
- **Proben-Notizen drucken:** Druckt alle gesetzten Stempel (`↑`, `↓`, `—`, `//`, `!`, `*`, `◎`), Atemzeichen (`V`) und Kurz-Notizen direkt in klarem Schwarz an den passenden Noten im Notenblatt mit – auch bei ausgerollten Strophen. Zusätzlich hängt Chorraum deine Takt-Notizen, Lesezeichen und Noten-Kurztexte übersichtlich sortiert als Textanhang an (ohne die kurzen Einzel-Stempel doppelt aufzulisten). Ist *Strophen hintereinander* aktiv, zeigt der Anhang automatisch die abgedruckten Taktnummern (z. B. `Takt 2, 10 · Leise`) samt kurzem Hinweis.
- **Als PDF speichern:** Am Computer im Druckdialog *„Als PDF sichern“* wählen; auf iPhone und iPad im Druckdialog über das Teilen-Symbol *„PDF“* sichern oder teilen.

---

## 6. Bleistift, Stempel & Noten-Editor

### Schneller Bleistift-Modus direkt in der Partitur (Stempel & Kurz-Notizen)

Für schnelle Eintragungen während der Probe brauchst du den Noten-Editor nicht zu öffnen:

1. Tippe in der Partitur oben rechts auf **Mehr → Bleistift & Stempel** (bei eigenen Stücken direkt neben *Bearbeiten*) bzw. **Bleistift & Lesezeichen** (bei schreibgeschützten oder eingebauten Stücken).
2. Tippe direkt im Notenblatt auf eine beliebige Note (auch auf hohe Sopran- oder tiefe Bass-Noten auf Hilfslinien). Die gewählte Note wird ruhig eingerahmt und das Stempel-Menü öffnet sich.
3. **1-Tipp-Stempel:** Wähle einen der 8 klaren Chor-Stempel (`↑`, `↓`, `V`, `—`, `//`, `!`, `*`, `◎`). Pro Note sind bis zu **1 Stempel + 1 Kurz-Notiz (max. 20 Zeichen) + optional 1 Atemzeichen (`V`)** kombinierbar. Ein anderer Stempel ersetzt den bisherigen direkt mit einem Tipp; erneutes Antippen entfernt ihn.
4. **Kurz-Notiz & Takt-Bereich:** Gib optional eine kurze Notiz direkt über der Note ein (z. B. *leise*, *hell*, *stummes h*). Über den klappbaren Bereich **Takt-Notiz & Lesezeichen** im selben Menü setzt oder löschst du zusätzlich taktweite Hinweise und Lesezeichen (`◆`).
5. Tippe unten rechts auf **Fertig**, um den Bleistift-Modus zu beenden. Alle Markierungen erscheinen automatisch kollisionsfrei in der Partitur, im Notenständer (auch bei ausgerollten Strophen) und beim Drucken.

### Fokus-Editor (Noten, Liedtext & Vortrag)

Über **Bibliothek → Neues Blatt** (einstimmig mit `Violinschlüssel`, `Violinschlüssel 8↓` oder `Bassschlüssel` bzw. 2–4-stimmiger Chorsatz/SATB, Tonart, Taktart und Start-Taktzahl 1–128, Standard 4) oder in der Partitur über **Mehr → Bearbeiten** öffnest du den **Fokus-Editor**:

- **Reiter „Noten“:**
  - Tippe im Fokus-Takt auf eine Note oder Pause, um Tonhöhe (`↑`/`↓` oder direkt aufs Notensystem), Vorzeichen, Grundwert (`Ganze` bis `1/16`), **Punktierung** (3-fach umschaltbar: aus → `• Punktiert` → `·· Doppelt`) oder **Triole** zu ändern.
  - Über **▶ Takt** hörst du den aktuellen Takt direkt vor (bei SATB mit deiner Stimme im Vordergrund).
  - Das runde **`···`-Taktmenü** bietet:
    - **Takt kopieren / In diesen Takt einfügen** für einzelne Takte.
    - **Takte kopieren / einfügen …** für ganze Abschnitte (z. B. Takt 5–20) – wahlweise **ab Takt X überschreiben** oder **nach Takt X neu einfügen** (schiebt Folgetakte, Markierungen, Loop-Grenzen und in SATB alle anderen Stimmen synchron mit Ganztaktpausen weiter) sowie optional **Ohne Liedtext kopieren** (ideal für eine zweite Strophe).
    - **Schlüssel ab Takt X …** für Schlüsselwechsel mitten im Stück (`Violinschlüssel`, `Violinschlüssel 8↓` – klingt 1 Oktave tiefer –, `Bassschlüssel`), ohne die klingenden Tonhöhen zu verändern. Bei einstimmigen Stücken mit Schlüsselwechsel bleibt die Wiedergabe automatisch oktavtreu („Wie notiert“).
    - **Takt davor / danach einfügen**, **Takt löschen** sowie **Tonart, Taktart & Schlüssel** ab Takt 1 (auch direkt aus der Partitur über *Mehr → Tonart, Taktart & Schlüssel*).
- **Reiter „Text“:**
  - Tippe Silben unter jede Note; mit `Tab` und `Shift + Tab` (sowie `Enter`/`Leertaste`) springst du flüssig über Pausen und Taktgrenzen hinweg zur nächsten bzw. vorherigen Note.
  - Über die Strophen-Auswahl ergänzt du weitere Strophen (Strophe 2, 3 …). **Praxis-Tipp:** Schreibe Strophennummern bei Bedarf direkt an den Anfang der ersten Silbe (z. B. `1. Still` / `2. Hell`), dann stehen sie im Notenbild exakt vor jeder Zeile.
- **Reiter „Vortrag“:** Haltebogen, Bindebogen, Wiederholungszeichen (`|: Anfang` / `Ende :|`), **1. Haus** und **2. Haus** (Wiederholungsklammern – für mehrtaktige Häuser einfach alle zugehörigen Takte nacheinander markieren und am letzten Takt des 1. Hauses **Ende :|** setzen; alles wird synchron über alle Chorstimmen geschrieben und beim Abspielen, Audio-Export und Ausrollen automatisch berücksichtigt), Fermate, Dynamik (`pp` bis `ff`) und Gabeln (`<` / `>`).
- **Reiter „Notizen“:** Setze **Atemzeichen** (`V`), benannte **Lesezeichen** (`◆`) oder **Taktnotizen** und lösche vorhandene Taktnotizen per **Notiz löschen** (notengenaue Kurz-Notizen und Stempel bleiben dabei unberührt). Alle Änderungen liegen im **Rückgängig**-Verlauf (bis 80 Schritte) und werden erst mit **Fertig** übernommen (`×` fragt bei ungesicherten Änderungen nach).

---

## 7. Noten scannen (optional am PC)

In der öffentlichen Web-Version (GitHub Pages) ist aus Datenschutzgründen kein Cloud-Scan-Server angebunden. Wenn du gedruckte Chorblätter oder PDFs automatisch in MusicXML umwandeln möchtest, kannst du den beiliegenden Scan-Dienst lokal auf deinem eigenen PC über Docker starten und die erkannte Datei anschließend über **Importieren** in Chorraum übernehmen. Die Schritt-für-Schritt-Befehle findest du direkt in der App unter **Bibliothek → Noten scannen** oder in der Entwickler-Dokumentation.

---

## 8. Datenschutz, Offline-Nutzung & Gesamtsicherung

- **100 % lokal:** Alle Partituren, Mappen, Bleistift-Notizen und Einstellungen liegen ausschließlich im Browser-Speicher deines Geräts. Es gibt kein Konto, kein Tracking und keine Cloud-Übertragung beim Singen.
- **Offline & Updates:** Nach dem ersten Laden funktioniert Chorraum ohne Internetverbindung. Erscheint eine neue Version, zeigt ein dezenter Hinweis oben in Probenraum/Bibliothek **Neue Version verfügbar · Aktualisieren** an – niemals mitten beim Singen oder Bearbeiten.
- **Gesamtsicherung (Gerätewechsel / Backup):** Tippe in der Bibliothek neben *Eigene Partituren* auf **Sicherung**.
  - **Bibliothek sichern** exportiert alle eigenen Partituren, Korrekturen, Markierungen, Stück-Einstellungen **und deine Auftrittsmappen** als eine `.json`-Datei.
  - **Bibliothek wiederherstellen** ergänzt fehlende Stücke und Mappen auf einem neuen Gerät ohne doppelte Einträge; bereits vorhandene Stücke bleiben unverändert.

---

## 9. Spickzettel: Gesten, Tasten und Symbole

### Gesten & Blätterpedale im Notenständer

| Aktion | Bedienung |
| :--- | :--- |
| Nächste Seite | Rechter Rand tippen, nach links wischen, `Leertaste`, `→` oder `Bild ↓` |
| Vorherige Seite | Linker Rand tippen, nach rechts wischen, `←` oder `Bild ↑` |
| Erste / letzte Seite | `Pos1` (`Home`) / `Ende` (`End`) |
| Steuerleiste zeigen / ausblenden | Mitte des Notenblatts tippen (oder `Tab`) |
| Notenständer beenden | `Beenden` (`×`) oder `Escape` |

### Tasten im Text-Editor

| Taste | Wirkung |
| :--- | :--- |
| `Tab` / `Shift + Tab` | Nächste / vorherige singbare Note (auch über Pausen & Taktgrenzen) |
| `Enter` / `Leertaste` | Silbe übernehmen und weiter |
| `Escape` | Eingabefeld sauber verlassen |

### Symbole in der App

| Symbol | Bedeutung |
| :--- | :--- |
| `· ↓` | **Strophen hintereinander** / **Wiederholung ausrollen** ist im Notenständer aktiv |
| `1./2.` | Ausrollbare **1./2.-Haus-Wiederholung** (bei einstrophigen/textlosen Stücken im Notenständer) |
| `↻` | **Abschnitt wiederholen** (Endlos-Schleife) ist aktiv |
| `‹ 1/2 ›` | **Vorheriges / nächstes Stück** innerhalb der geöffneten Auftrittsmappe |
| `×` an der Takt-Pille | Aktiven Takt-Bereich und Loop mit einem Tipp zurücksetzen |
| `🔒` | **Schreibgeschützte** Übe-Fassung (Noten & Text gesperrt, eigene Notizen möglich) |
| `◆` | **Lesezeichen** (Sprungmarke im Stück-Menü unter *Mehr*) |
| `V` | **Atemzeichen** direkt an einer Note |

### Chor-Stempel im Bleistift-Modus

| Stempel | Bedeutung |
| :--- | :--- |
| `↑` | **höher** (Intonation nach oben / heller denken) |
| `↓` | **tiefer** (Intonation setzen / dunkler führen) |
| `V` | **atmen** (Atemzeichen, kombinierbar mit jedem Stempel) |
| `—` | **nicht atmen** (Phrase durchbinden) |
| `//` | **Zäsur** (kurze Unterbrechung / Schnitt) |
| `!` | **Achtung** (heikle Stelle, Sprung oder Vorzeichen) |
| `*` | **Betonung** (Akzent / wichtige Silbe) |
| `◎` | **Dirigat** (Blick zur Chorleitung) |
