export interface ReleaseNote {
  version: string
  date: string
  title: string
  items: readonly string[]
}

export const RELEASES: readonly ReleaseNote[] = [
  {
    version: '1.25.0',
    date: 'Dezember 2026',
    title: 'Mappen-Transposition, Chorleitungs-Hinweise & Übe-Paket (optional)',
    items: [
      'Alle neuen Werkzeuge bleiben hinter dem optionalen Schalter „Chorleitungs-Werkzeuge“ verborgen – für normale Chormitglieder bleibt alles so ruhig wie gewohnt.',
      'Mappen-Transposition: In einer Auftrittsmappe lassen sich einzelne oder alle Lieder für einen Auftritt hoch- oder tiefsetzen (mit Tonart-Vorschau), ohne die Originale in der Bibliothek zu verändern.',
      'Chorleitungs-Hinweise: Notizen und Atemzeichen können in einer eigenen Ebene „Chorleitung“ eingetragen und beim Teilen einer Mappe auf Wunsch mitgegeben werden – persönliche Notizen der Chormitglieder bleiben immer geschützt.',
      'Übe-Dateien als Paket (ZIP): Erzeugt Übe-Audio und Notendateien für gewählte Stimmen einer Mappe oder eines Stücks gebündelt in einem Paket direkt auf deinem Gerät.',
    ],
  },
  {
    version: '1.24.0',
    date: 'Dezember 2026',
    title: 'Optionale Chorleitungs-Werkzeuge (auf Wunsch einschaltbar)',
    items: [
      'Neu und optional einschaltbar für die Probenleitung – für normale Chormitglieder ändert sich nichts: In den Einstellungen (oben rechts) lässt sich jetzt der Schalter „Chorleitungs-Werkzeuge“ aktivieren (standardmäßig aus).',
      'Stimmumfang prüfen (im Stück-Menü „Mehr“): Zeigt je Stimme den tiefsten und höchsten klingenden Ton, die Spannweite, einen unverbindlichen Chor-Richtwert sowie große oder heikle Intervallsprünge mit direktem Sprung zum Takt.',
      'Anfangsakkord & Tempo tippen (im Stück-Menü „Mehr“, im Mixer und im Notenständer-Menü „Ansicht“): Spielt auf Tipp den ersten klingenden Akkord oder den Akkord des aktuellen Takts zusammen, nacheinander oder stimmweise an und ermittelt das Tempo einfach durch Mit-Tippen.',
    ],
  },
  {
    version: '1.23.1',
    date: 'Dezember 2026',
    title: 'Einfache Notenständer-Anleitung direkt in der App',
    items: [
      'In der Hilfe wartet ganz vorne der neue Reiter „Notenständer“ mit einer ruhigen, leicht verständlichen Schritt-für-Schritt-Anleitung für Probe und Auftritt – ohne Fachbegriffe, komplett ohne Internet verfügbar und über das Drucken-Symbol übersichtlich zum Ausdrucken.',
      'Alle Bilder sowie Schnelleinstieg und Handbuch in der Hilfe wurden auf den neuesten Stand gebracht.',
    ],
  },
  {
    version: '1.23.0',
    date: 'Dezember 2026',
    title: 'Mehr Proben-Komfort am Notenpult & klare Mappen-Vorschau',
    items: [
      'Im Notenständer blätterst du jetzt noch verlässlicher per Tastatur und Bluetooth-Fußpedal (Pfeile, Bild-Tasten, Leertaste und Umschalt+Leertaste – ohne versehentlichen Liedwechsel am Stückende und sicher geschützt bei offenen Feldern oder Schaltern).',
      'Beim Öffnen einer geteilten Auftrittsmappe erscheint vor dem Speichern eine ruhige Vorschau mit Titel, Auftrittsdatum, Liedanzahl und kompletter Liedliste; in jeder geöffneten Mappe führt ein eigener „Notenständer“-Knopf direkt ins erste Lied.',
      'Im „Ansicht“-Menü des Notenständers kannst du jetzt direkt zu einer Taktnummer oder einem Lesezeichen springen und beim Strophen-Ausrollen auf Wunsch fehlenden Text aus Strophe 1 für den zweiten Durchlauf übernehmen.',
      'Die Zählzeiten-Auswahl im Übungsmodus heißt jetzt einheitlich „Grob“ und „Alle“ (im 6/8-Takt mit Hinweis „6/8: 2er-Puls / 1–6“).',
    ],
  },
  {
    version: '1.22.0',
    date: 'Dezember 2026',
    title: 'Optionale Zählhilfe am Notenpult & klarerer Editor',
    items: [
      'Im Notenständer kannst du unter „Ansicht“ jetzt auf Wunsch alle Taktnummern und ruhige Zählzeiten (wahlweise „Grob“ oder „Alle“) einblenden – beide sind standardmäßig aus, bleiben auf deinem Gerät gespeichert und zählen auch im 6/8-Takt musikalisch richtig (2er-Puls oder 1–6).',
      'Beim Kopieren ganzer Taktbereiche im Editor erkennt Chorraum leere Zieltakte automatisch als „Überschreiben“, respektiert deine manuelle Moduswahl und zeigt vor dem Einfügen eine eindeutige Vorschau samt Hinweis, falls ein Zieltakt schon Noten enthält.',
      'Rückgängig sitzt im Fokus-Editor jetzt direkt gut erreichbar oben in der Kopfzeile neben der Taktanzeige statt versteckt ganz unten.',
    ],
  },
  {
    version: '1.21.1',
    date: 'Dezember 2026',
    title: 'Aufgeräumte Bibliothek in drei klaren Reitern',
    items: [
      'Die Bibliothek gliedert sich jetzt klar in drei Reiter: „Lieder“ (nur deine eigenen Stücke mit Suche und A–Z-Filter), „Auftritte“ (deine Auftrittsmappen) und „Übungen“ (Vom-Blatt-Übungen nach Tonart sowie das vierstimmige Beispielstück „Abend am Fluss“).',
      'Unter „Lieder“ bündelt ein einziger Button „+ Lied hinzufügen“ alle vier Wege für neue Stücke (Neues Blatt, Noten scannen, Noten im Netz suchen und Datei importieren) – bei einer noch leeren Bibliothek erscheinen diese Start-Optionen direkt übersichtlich auf der Seite.',
      'Der Knopf „Sicherung“ für die Gesamtsicherung deiner Lieder und Auftrittsmappen sitzt jetzt ruhig oben rechts in der Kopfzeile und ist aus allen drei Reitern einheitlich erreichbar.',
    ],
  },
  {
    version: '1.21.0',
    date: 'Dezember 2026',
    title: 'Schneller zum Auftritt & besser lesbar am Notenpult',
    items: [
      'Direkt-Start auf der Startseite: Sobald eine Auftrittsmappe angelegt ist, führt ein großer Button „Direkt zum Notenständer“ mit einem einzigen Tipp direkt zum ersten Lied deines nächsten Auftritts.',
      'Im Notenständer stehen Titel und Seite (z. B. „Seite 1 von 2“) jetzt dauerhaft gut lesbar ganz oben; über „Ansicht“ wählst du für jedes Stück bequem zwischen Normal, Groß und Sehr groß (sowie größerem Liedtext) – dauerhaft auf deinem Gerät gespeichert.',
      'Die Bibliothek ist klar in „Lieder“ (alphabetisch mit Suchfeld und A–Z-Filter) und „Auftritte“ (nach optionalem Auftrittsdatum geordnet: kommende Termine zuerst) unterteilt.',
    ],
  },
  {
    version: '1.20.1',
    date: 'Dezember 2026',
    title: 'Hilfe drucken & als PDF sichern',
    items: [
      'Oben rechts in „Hilfe & Handbuch“ öffnet das neue Drucken-Symbol direkt den System-Druckdialog für Schnelleinstieg oder Handbuch – ideal, um den Schnelleinstieg als farbiges PDF (inkl. aller Bilder und Schemagrafiken) in der Chorgruppe zu teilen.',
      'Alle Bilder werden vor dem Drucken automatisch vorgeladen, und auch aus dem Dunkelmodus heraus erscheint das PDF sauber auf weißem Papier mit dunkler Schrift und klaren Seitenumbrüchen.',
    ],
  },
  {
    version: '1.20.0',
    date: 'Dezember 2026',
    title: 'Bebilderte Hilfe & Schritt-für-Schritt-Rezept',
    items: [
      'Schnelleinstieg und Handbuch in der Offline-Hilfe sind jetzt einsteigerfreundlicher aufgebaut – mit ruhigen Screenshots, drei anschaulichen Schemagrafiken (Tipp-Zonen im Notenständer, 1./2.-Haus-Ablauf sowie Schlüsselwechsel & Ausrollen) und einem kleinen „Kurz erklärt“-Glossar.',
      'Ein neues Praxis-Rezept im Handbuch (Kapitel 9) zeigt Schritt für Schritt an einem neutralen Beispiel, wie du ein mehrseitiges Chorstück mit Schlüsselwechseln, 1./2. Haus und Takt-Kopieren direkt in Chorraum anlegst – samt typischen Stolperfallen.',
      'Alle Hilfebilder werden automatisch für den Offline-Betrieb mitgespeichert und passen sich im Dunkelmodus angenehm ruhig an das Notenpapier an.',
    ],
  },
  {
    version: '1.19.0',
    date: 'Dezember 2026',
    title: '1. und 2. Haus (Wiederholungsklammern)',
    items: [
      'Im Noten-Editor unter „Vortrag“ lassen sich jetzt einfache Wiederholungsklammern (1. Haus und 2. Haus) auch über mehrere Takte synchron für alle Chorstimmen setzen – inklusive Klammeranzeige im Fokus-Takt und Hinweis, falls am Ende des 1. Hauses noch „Ende :|“ fehlt.',
      'Beim Anhören, Üben und Audio-Export spielt Chorraum automatisch erst das 1. Haus, springt zurück und nimmt im zweiten Durchlauf direkt das 2. Haus (auch bei ungleich langen Häusern und anschließenden Folgetakten).',
      'Im Notenständer und beim Drucken lassen sich einfache 1./2.-Haus-Wiederholungen jetzt sauber ausrollen – auch bei einstrophigen oder instrumentalen Stücken sowie bei Schlüsselwechseln mitten im Block; komplexe Sprünge wie D.C., D.S., Coda, Fine oder 3+ Häuser bleiben sicher geschützt.',
    ],
  },
  {
    version: '1.18.0',
    date: 'Dezember 2026',
    title: 'Schlüsselwechsel & ganze Abschnitte kopieren',
    items: [
      'Beim Anlegen eines neuen Blatts lässt sich jetzt direkt die Start-Taktzahl (Standard 4, Schnellwahl 1 · 4 · 8 · 16 oder frei 1–128) sowie für Einzelstimmen auch der oktavierende Violinschlüssel (8↓, klingt 1 Oktave tiefer) wählen.',
      'Im Noten-Editor kannst du den Schlüssel jetzt gezielt ab jedem beliebigen Takt wechseln (Violin, Violin 8↓, Bass) – klingende Töne, Anzeige, Wiedergabe und Ausrollen bleiben dabei ohne Oktavsprung sauber erhalten.',
      'Ganze Takt-Bereiche (z. B. Takt 5–20) lassen sich jetzt kopieren und wahlweise ab einem Takt überschreiben oder hinter einem Takt neu einfügen – auf Wunsch ohne Liedtext, mit synchronen Pausen für alle Chorstimmen und spürbar schnellerem Editor auch bei langen Stücken.',
    ],
  },
  {
    version: '1.17.0',
    date: 'Dezember 2026',
    title: 'Stempel & Notizen direkt an der Note',
    items: [
      'Neuer schneller Bleistift-Modus direkt in der Partitur („Mehr → Bleistift & Stempel“ bzw. „Bleistift & Lesezeichen“): einfach auf eine Note tippen und mit einem Tipp klare Chor-Stempel (↑, ↓, V, —, //, !, *, ◎) oder eine kurze Notiz (bis 20 Zeichen) setzen.',
      'Alle Stempel, Atemzeichen und Kurz-Notizen erscheinen kollisionsfrei direkt über den Noten – in der Partitur, im Notenständer (auch bei ausgerollten Strophen) und beim Drucken.',
      'Bei aktiviertem „Proben-Notizen drucken“ werden Stempel, Atemzeichen und Kurz-Notizen direkt in klarem Schwarz auf dem Notenblatt mitgedruckt; der Textanhang bleibt übersichtlich für Takt-Notizen, Lesezeichen und Kurz-Notizen.',
    ],
  },
  {
    version: '1.16.0',
    date: 'Dezember 2026',
    title: 'Schnelleinstieg & Handbuch in der App',
    items: [
      'Neuer Bereich „Hilfe“ direkt auf der Startseite und im Einstellungen-Menü – mit kurzem Schnelleinstieg für die erste Probe und ausführlichem Handbuch zum Nachschlagen.',
      'Funktioniert zu 100 % offline, mit ruhiger Papier-Lesefläche (Hell & Dunkel), aufklappbarem Kapitelverzeichnis und kompaktem Spickzettel für Gesten, Blätterpedale und Symbole.',
      'Alle Anleitungen sind auf dem aktuellen Stand inklusive Auftrittsmappen, Strophen-Filter, hintereinander gelesenen Strophen, Drucken und Gesamtsicherung.',
    ],
  },
  {
    version: '1.15.1',
    date: 'Dezember 2026',
    title: 'Fehlerbehebungen & Feinschliff',
    items: [
      'Wiederhergestellte Auftrittsmappen aus einer Bibliothekssicherung erscheinen jetzt sofort im Bereich „Mappen“, ohne die App neu laden zu müssen.',
      'Ruhigerer, sauberer Stückwechsel per Pfeilen innerhalb einer Mappe – Einstellungen und Strophenwahl des vorherigen Stücks blitzen nicht mehr kurz auf.',
      'Im ausgedruckten Proben-Notizen-Anhang passen die Taktnummern jetzt auch bei hintereinander ausgerollten Strophen direkt zur abgedruckten Reihenfolge.',
    ],
  },
  {
    version: '1.15.0',
    date: 'Dezember 2026',
    title: 'Strophen hintereinander lesen',
    items: [
      'Im Notenständer und beim Drucken lassen sich gewählte Strophen jetzt auf Wunsch hintereinander ausschreiben – erst die erste, dann direkt dahinter die nächste Strophe mit klarer Überschrift, damit man einfach weiterblättert und nicht mehr zwischen Textzeilen verrutscht.',
      'Funktioniert für Lieder mit Wiederholungszeichen ebenso wie für mehrstrophige Blätter ohne Wiederholungszeichen; gemeinsame Refrains, Vorspiele, Nachspiele, Stufenhilfen und eigene Proben-Notizen bleiben sauber erhalten.',
      'Notenständer und Drucken merken sich die Einstellung unabhängig voneinander, sodass man am Tablet entspannt hintereinander lesen kann, ohne beim Drucken unerwartet mehr Seiten zu verbrauchen.',
    ],
  },
  {
    version: '1.14.0',
    date: 'Dezember 2026',
    title: 'Auftrittsmappen & Teilen im Chor',
    items: [
      'Neuer Bereich „Mappen“ in der Bibliothek: Stücke in beliebiger Reihenfolge für Konzerte oder Gottesdienste zusammenstellen – inklusive Strophenwahl je Stück.',
      'Ganze Auftrittsmappen lassen sich als einzelne Datei über Messenger, Mail oder AirDrop mit dem Chor teilen und mit klarer Vorschau ohne Duplikate importieren (persönliche Notizen und Einstellungen bleiben privat).',
      'Beim Üben und im Notenständer direkt per Pfeilen zum vorherigen oder nächsten Stück der Mappe wechseln.',
    ],
  },
  {
    version: '1.13.0',
    date: 'Dezember 2026',
    title: 'Strophen filtern & Takte wiederholen',
    items: [
      'Bei Liedern mit mehreren Strophen lassen sich einzelne oder mehrere Strophen gezielt ein- und ausblenden – im Notenständer, in der Partitur und beim Drucken (gemeinsame Refrains bleiben dabei automatisch sichtbar).',
      'Jeder Takt-Bereich (von Takt bis Takt) lässt sich jetzt in allen Übe- und Anhörmodi gezielt abspielen und auf Wunsch als Endlos-Schleife wiederholen.',
      'Aktive Takt-Bereiche und Wiederholungen bleiben pro Stück gespeichert und lassen sich direkt über die kleine Pille mit einem Tipp zurücksetzen.',
    ],
  },
  {
    version: '1.12.0',
    date: 'Dezember 2026',
    title: 'Feinschliff & Glas-Optik',
    items: [
      'Schwebende Glas-Leisten für Navigation, Partitur, Notenständer und Menüs in warmem Notenpapier-Ton und blendfreiem Abend-Dunkel – das Notenblatt selbst bleibt dabei immer matt und maximal kontrastreich.',
      'Ruhige Übergänge, gleitende Auswahl-Pillen und gleichmäßig stehende Ziffern bei Timer, Tempo und Zoom.',
      'Greifbarere Klaviaturtasten beim Anstimmen mit feiner Schattierung und spürbarem Druckgefühl.',
    ],
  },
  {
    version: '1.11.0',
    date: 'Dezember 2026',
    title: 'Notengröße für Pult & Druck',
    items: [
      'Im Notenständer lässt sich die Notengröße jetzt in glatten 10-%-Schritten (70 % bis 150 %) anpassen – mit echtem Zeilenumbruch, festem Takt-Anker und optionalem Vollbild.',
      'Beim Drucken / PDF stehen vier Größenstufen (Kompakt bis Sehr groß) sowie Hoch- und Querformat (A4) zur Wahl – inklusive direkter Seitenzahl-Anzeige vor dem Druckdialog.',
      'Die gewählten Größen für Notenständer und Drucken werden jeweils getrennt gespeichert.',
    ],
  },
  {
    version: '1.10.0',
    date: 'Dezember 2026',
    title: 'Aufgeräumter Probenraum',
    items: [
      'Startseite klar in Stimmlage, Weiterüben (inkl. schnellem Weg zu allen Stücken) und drei gleichberechtigte Werkzeug-Karten gegliedert: Anstimmen, Einsingen und Ton prüfen.',
      'Einheitliche Kopfzeilen mit Zurück-Pfeil in allen Werkzeugen, klare Icons und kurze Erklärung direkt in „Einsingen“.',
      'Ruhigere Kopfzeile und 3-spaltige Werkzeug-Ansicht auf größeren Bildschirmen.',
    ],
  },
  {
    version: '1.9.0',
    date: 'Dezember 2026',
    title: 'Töne anstimmen im Probenraum',
    items: [
      'Neue Taste „Anstimmen“ direkt im Probenraum: digitale Stimmpfeife mit gekoppeltem Notensystem (Violin-, Tenor-8↓- und Bassschlüssel) und kompakter Klaviatur.',
      'Wahlweise Einzelton, Dur- oder Moll-Dreiklang mit Klavier- oder Stimmpfeifen-Klang – standardmäßig komplett ohne Mikrofon.',
      'Auf Wunsch lässt sich „Nachsingen prüfen“ zuschalten, um den eigenen Ton direkt mit dem Referenzton zu vergleichen.',
    ],
  },
  {
    version: '1.8.0',
    date: 'Dezember 2026',
    title: 'Klarere Noten & ruhigeres Anhören',
    items: [
      'Reines Anhören im Modus „Im Takt“ startet jetzt ohne Mikrofon – für klaren Klang und ruhige Proben auf Smartphone und Tablet.',
      'Achtel-, Sechzehntelnoten und Triolen werden in Partitur, Editor, Druck und Export automatisch sauber mit Balken verbunden.',
      'Haltebogen und Bindebogen sind im Editor klarer erklärt; Bindebögen klingen jetzt weich gebunden und können über mehrere Töne gespannt werden.',
    ],
  },
  {
    version: '1.7.0',
    date: 'Dezember 2026',
    title: 'Audio zum Üben exportieren',
    items: [
      'Übe-Audiodateien (WAV) direkt über „Mehr“ → „Audio exportieren“ erstellen – genau mit deinem aktuellen Stimmen-Mix, Tempo und Transposition.',
      'Wahlweise kompakt für Messenger (Mono) oder in voller Stereo-Qualität, für das ganze Stück oder den eingestellten Übe-Abschnitt.',
    ],
  },
  {
    version: '1.6.0',
    date: 'Dezember 2026',
    title: 'Tonart, Taktart & Schlüssel anpassen',
    items: [
      'Tonart, Taktart und Schlüssel (Violin-, Tenor-8↓- und Bassschlüssel) nachträglich über „Mehr“ oder im Noten-Editor anpassen – inklusive Live-Vorschau.',
      'Klingende Töne bleiben erhalten und Vorzeichen werden automatisch abgeglichen; bei kürzerer Taktart schützt eine Prüfung davor, dass Noten abgeschnitten werden.',
    ],
  },
  {
    version: '1.5.0',
    date: 'Dezember 2026',
    title: 'Takte kopieren & einfügen',
    items: [
      'Im Noten-Editor über das Menü „···“ einzelne Takte kopieren und in einen anderen Takt derselben Taktart einfügen – inklusive Liedtext, Vortragszeichen, Triolen und doppelter Punktierung.',
      'Schlüssel, Vorzeichen, Taktart sowie eigene Taktnotizen und Lesezeichen bleiben dabei erhalten; über „Rückgängig“ lässt sich das Einfügen jederzeit zurücknehmen.',
    ],
  },
  {
    version: '1.4.0',
    date: 'Dezember 2026',
    title: 'Export mit Schreibschutz & neue Fassungen',
    items: [
      'Partituren beim Teilen oder Exportieren wahlweise als „Bearbeitbar“ oder als „Schreibgeschützt“ (Übe-Fassung für den Chor) weitergeben.',
      'Beim Import einer neuen Fassung lässt sich das bestehende Stück direkt ersetzen – eigene Markierungen, Lesezeichen und Einstellungen bleiben dabei erhalten.',
      'Schreibgeschützte Stücke lassen sich bei Bedarf jederzeit als bearbeitbare Kopie duplizieren.',
    ],
  },
  {
    version: '1.3.0',
    date: 'Dezember 2026',
    title: 'Bibliothek & Vorhören im Editor',
    items: [
      'Eigene Partituren direkt in der Bibliothek über das Menü „···“ umbenennen und duplizieren.',
      'Den aktuellen Takt im Noten-Editor per „▶ Takt“ direkt vorhören – bei mehrstimmigen Chorsätzen mit hervorgehobener eigener Stimme.',
    ],
  },
  {
    version: '1.2.0',
    date: 'Dezember 2026',
    title: 'Editor-Komfort & Update-Hinweis',
    items: [
      'Taktnotizen lassen sich im Reiter „Notizen“ direkt löschen und bei Bedarf wieder rückgängig machen.',
      'Bei der Texteingabe springst du per Tab-Taste und Umschalt+Tab bequem zur nächsten oder vorherigen Note – auch über Taktgrenzen hinweg.',
      'Ein ruhiger Hinweis meldet neue App-Versionen, sodass laufende Proben oder Eingaben niemals überraschend unterbrochen werden.',
    ],
  },
  {
    version: '1.1.0',
    date: 'Dezember 2026',
    title: 'Mehr Möglichkeiten beim Notenschreiben',
    items: [
      'Leere Takte vor, zwischen oder nach dem aktuellen Takt einfügen und löschen – auch synchron über alle Chorstimmen hinweg.',
      'Doppelte Punktierung für Halbe und Viertel direkt im Noten-Editor verfügbar.',
    ],
  },
] as const

export const APP_VERSION = RELEASES[0]!.version
