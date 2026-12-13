# PDF Bastion: Benutzerhandbuch

[English](../USER_GUIDE.md) · [Français](../fr/USER_GUIDE.md) · [Español](../es/USER_GUIDE.md) ·
**Deutsch** · [Português](../pt/USER_GUIDE.md) · [العربية](../ar/USER_GUIDE.md)

[pdfbastion.com](https://pdfbastion.com/de) bietet kostenlose PDF-Werkzeuge, die in Ihrem Browser
laufen. Dieses Handbuch erklärt, wie Sie jedes Werkzeug verwenden, was es nicht kann und was Sie
tun können, wenn etwas nicht klappt.

## Ihre Dateien bleiben auf Ihrem Gerät

- Ihre Dateien werden **nie hochgeladen**. Die Werkzeuge laufen in Ihrem Browser, auf Ihrem Handy
  oder Computer: Niemand sonst kann Ihre Dokumente sehen, auch wir nicht.
- Nichts wird aufbewahrt: Schließen Sie die Seite, und alles ist weg.
- Kein Konto, keine Werbung, kein Wasserzeichen, kein Tageslimit.
- Die Werkzeuge nutzen [pdfbastion](https://github.com/pdfbastion/pdfbastion), eine
  Open-Source-Bibliothek, die keine Netzwerkanfragen stellt. Sie können es selbst prüfen: Öffnen
  Sie die Entwicklertools Ihres Browsers, wechseln Sie zum Tab Netzwerk und verwenden Sie ein
  Werkzeug. Es wird keine Datei gesendet.

## So funktioniert jedes Werkzeug

1. **Fügen Sie Ihre Dateien hinzu.** Ziehen Sie sie auf die Seite, fügen Sie sie ein (Strg+V oder
   ⌘V) oder wählen Sie sie auf Ihrem Gerät aus. Werkzeuge für mehrere Dateien nehmen auch einen
   ganzen Ordner an.
2. **Wählen Sie die Optionen** des Werkzeugs und prüfen Sie die Vorschau.
3. **Laden Sie das Ergebnis herunter.** Erzeugt ein Werkzeug mehrere Dateien, kommen sie zusammen
   in einer ZIP-Datei.

Ist ein PDF mit einem Passwort geschützt, fragt das Werkzeug danach. Alle Werkzeuge lassen sich
mit Maus, Touch und Tastatur bedienen, und die Website gibt es auf Englisch, Französisch,
Spanisch, Deutsch, Portugiesisch und Arabisch.

## Organisieren

### PDF zusammenfügen

[PDF zusammenfügen](https://pdfbastion.com/de/merge-pdf) fügt mehrere PDFs zu einem zusammen.
Jede Seite erscheint als Vorschaubild: Ziehen Sie Dateien und Seiten in die gewünschte
Reihenfolge, oder verschieben Sie sie mit den Pfeiltasten. Vor dem Zusammenfügen können Sie auch
Seiten drehen oder löschen und leere Seiten einfügen.

- Formularfelder bleiben erhalten. Gleichnamige Felder aus zwei Dateien werden umbenannt, damit
  keines verloren geht.
- Ein geschütztes PDF lässt sich zusammenfügen, wenn Sie sein Passwort kennen; die
  zusammengefügte Datei hat kein Passwort.

### PDF teilen

[PDF teilen](https://pdfbastion.com/de/split-pdf) zerlegt ein PDF in mehrere Dateien:

- **jede Seite** als eigene Datei;
- **alle paar Seiten**, zum Beispiel alle 2 Seiten;
- **eigene Bereiche**, durch Kommas getrennt: `1-3, 5, 8-` ergibt drei Dateien: Seiten 1 bis 3,
  Seite 5 und ab Seite 8 bis zum Ende.

Die Seiten werden unverändert kopiert: Nichts verliert an Qualität.

### PDF organisieren

Mit [PDF organisieren](https://pdfbastion.com/de/organize-pdf) verschieben, drehen und löschen Sie
Seiten oder fügen leere Seiten ein, in einem oder mehreren PDFs. Wählen Sie mehrere Seiten aus,
um sie gemeinsam zu drehen oder zu löschen. Sie erhalten ein neues PDF; Ihre Originaldatei bleibt
unverändert.

### PDF drehen

[PDF drehen](https://pdfbastion.com/de/rotate-pdf) dreht einige oder alle Seiten nach links oder
rechts. Die Drehung wird in der Datei gespeichert, sodass jedes PDF-Programm die Seiten richtig
herum zeigt. Der Seiteninhalt wird nicht neu gezeichnet und behält seine Qualität.

### Seiten löschen

[Seiten löschen](https://pdfbastion.com/de/delete-pdf-pages) entfernt die ausgewählten Seiten. Sie
sind wirklich aus der neuen Datei verschwunden, nicht nur ausgeblendet.

### Seiten extrahieren

[Seiten extrahieren](https://pdfbastion.com/de/extract-pdf-pages) behält nur die Seiten, die Sie
wählen, in einem PDF oder in einem PDF pro Seite. Anders als beim Teilen bleiben die übrigen
Seiten außen vor.

### PDF vergleichen

[PDF vergleichen](https://pdfbastion.com/de/compare-pdf) zeigt Seite für Seite, was sich zwischen
zwei Versionen eines Dokuments geändert hat. Prüfen Sie, welche Datei das Original ist, tauschen Sie
die Dateien bei Bedarf und vergleichen Sie. Entferntes ist rot, Hinzugefügtes blau, und die
entfernten und hinzugefügten Wörter werden aufgelistet. Die markierten Seiten lassen sich
herunterladen.

- Metadaten, Anhänge und Links werden nicht verglichen.
- Zwei Scans derselben Seite unterscheiden sich immer ein wenig, und die Wörter eines Scans werden
  nur aufgelistet, wenn er mit OCR gelesen wurde.

## Konvertieren

### PDF in JPG und PDF in PNG

[PDF in JPG](https://pdfbastion.com/de/pdf-to-jpg) und
[PDF in PNG](https://pdfbastion.com/de/pdf-to-png) machen aus jeder Seite ein Bild. Wählen Sie die
Qualität: **Bildschirm** (72 DPI), **Standard** (150 DPI) zum Lesen am Bildschirm oder **Hoch**
(300 DPI) zum Drucken.

- **JPG** ergibt kleinere Dateien, ideal für Fotos.
- **PNG** hält Text und Linien gestochen scharf, mit größeren Dateien.

### JPG, PNG, Bilder und HEIC in PDF

[JPG in PDF](https://pdfbastion.com/de/jpg-to-pdf), [PNG in PDF](https://pdfbastion.com/de/png-to-pdf),
[Bilder in PDF](https://pdfbastion.com/de/images-to-pdf) und
[HEIC in PDF](https://pdfbastion.com/de/heic-to-pdf) setzen ein Bild auf jede Seite. Ziehen Sie die
Bilder in die gewünschte Reihenfolge und wählen Sie:

- das **Seitenformat**: wie das jeweilige Bild, A4 oder US Letter;
- die **Ausrichtung**: automatisch, Hochformat oder Querformat;
- den **Rand** um das Bild: keiner, klein oder groß.

JPG-Fotos werden unverändert ins PDF übernommen, ohne Qualitätsverlust. PNG-Bilder behalten ihre
transparenten Bereiche. Bilder in PDF nimmt JPG, PNG, WebP und HEIC gemischt an. HEIC ist das
Fotoformat von iPhone und iPad: Fügen Sie die Fotos direkt hinzu, Sie müssen sie nicht vorher
umwandeln.

### PDF in Text

[PDF in Text](https://pdfbastion.com/de/pdf-to-text) zeigt den Text jeder Seite. Kopieren Sie ihn
mit einem Klick oder laden Sie ihn als `.txt`-Datei herunter. Sie erhalten reinen Text in
Lesereihenfolge, ohne Schriften, Layout oder Bilder.

Ein gescanntes Dokument ist ein Foto der Seite: Es enthält keinen Text zum Extrahieren. Mit [OCR
PDF](#ocr-pdf) können Sie es auslesen.

### OCR PDF

[OCR PDF](https://pdfbastion.com/de/ocr-pdf) liest den Text gescannter Seiten (OCR bedeutet
Texterkennung).

1. Wählen Sie die **Sprache des Dokuments**: Deutsch, Englisch, Französisch, Spanisch, Portugiesisch
   oder Arabisch.
2. Wählen Sie das Ergebnis: ein **durchsuchbares PDF**, das gleich aussieht, dessen Text Sie aber
   durchsuchen und kopieren können, oder eine **Textdatei**.
3. Prüfen Sie Namen, Zahlen und Daten: Einzelne Wörter können falsch gelesen sein.

- Saubere, gedruckte Seiten werden gut gelesen. Schlechte Scans, kleine Schrift, Tabellen und Fotos
  führen zu mehr Fehlern, Arabisch ebenfalls. Handschrift wird nicht unterstützt.
- Seiten, die schon Text haben, werden nicht gelesen, außer Sie wählen die Option.
- Die Sprachdatei (höchstens 2 MB) wird beim Start von pdfbastion.com geladen. Ihr Dokument wird
  nicht gesendet.

## Bearbeiten und unterschreiben

### PDF unterschreiben

[PDF unterschreiben](https://pdfbastion.com/de/sign-pdf) setzt Ihre Unterschrift auf eine Seite:

1. **Tippen** Sie Ihren Namen, **zeichnen** Sie Ihre Unterschrift mit Maus, Finger oder Stift,
   oder **importieren** Sie ein Bild davon.
2. **Platzieren** Sie sie auf der Seite und passen Sie die Größe an. Sie können sie auf eine Seite
   oder auf jede Seite setzen und das heutige Datum darunter einfügen.

Das ist eine sichtbare Unterschrift, wie auf Papier. Es ist **keine** zertifizierte digitale
Signatur: Dafür nutzen Sie einen vertrauenswürdigen Signaturdienst. Ihre Unterschrift bleibt in
Ihrem Browser und wird nicht gespeichert.

### PDF-Formular ausfüllen

[PDF-Formular ausfüllen](https://pdfbastion.com/de/fill-pdf-form) findet die Felder eines
PDF-Formulars: Textfelder, Kontrollkästchen, Auswahlfelder und Listen. Füllen Sie sie aus und
wählen Sie dann:

- **Antworten endgültig machen**: Sie werden Teil der Seite, wie gedruckter Text, und lassen sich
  nicht mehr ändern;
- oder das Formular **bearbeitbar** lassen, um es später fertigzustellen.

Findet das Werkzeug kein Feld, ist das PDF ein flaches Formular zum Ausdrucken: Nutzen Sie PDF
bearbeiten, um darauf zu schreiben.

### PDF bearbeiten

[PDF bearbeiten](https://pdfbastion.com/de/edit-pdf) fügt Elemente über den Seiten hinzu: Text
(Größe und Farbe nach Wahl), Bilder wie ein Logo, Rahmen, Markierungen und weiße Abdeckungen.
Platzieren Sie sie auf jeder Seite und passen Sie ihre Größe an.

- Es **kann den Text, der schon im PDF steht, nicht ändern**. Sie können ihn mit einer weißen
  Abdeckung verdecken und darüber schreiben.
- Eine weiße Abdeckung **verdeckt** nur, was darunter liegt: Der Inhalt bleibt in der Datei. Um
  Inhalte endgültig zu entfernen, nutzen Sie PDF schwärzen.

### PDF-Wasserzeichen

[PDF-Wasserzeichen](https://pdfbastion.com/de/watermark-pdf) schreibt einen Text wie VERTRAULICH,
ENTWURF oder KOPIE auf jede Seite. Wählen Sie Größe, Farbe, Deckkraft, Richtung (diagonal in die
eine oder andere Richtung, oder waagerecht) und eine von neun Positionen. Legen Sie es hinter den
Inhalt, damit die Seite lesbar bleibt. Das Wasserzeichen wird Teil der Seite: Damit niemand es
entfernt, nutzen Sie zusätzlich PDF schützen.

### Seitenzahlen einfügen

[Seitenzahlen einfügen](https://pdfbastion.com/de/add-page-numbers) nummeriert jede Seite. Wählen
Sie:

- das **Format**: `1`, `1 / 12` oder `- 1 -`;
- die **Position**: oben oder unten, links, mittig oder rechts;
- die **Größe** und die **erste Zahl**, etwa um ein anderes Dokument fortzusetzen;
- **Keine Zahl auf der ersten Seite**, für ein Deckblatt.

## Sicherheit

### PDF schützen

[PDF schützen](https://pdfbastion.com/de/protect-pdf) fügt ein Passwort mit AES-256-Verschlüsselung
hinzu, der stärksten, die PDFs bieten. Geben Sie das Passwort zweimal ein und wählen Sie, was Leser
tun dürfen: drucken, Text und Bilder kopieren, bearbeiten.

- **Bewahren Sie das Passwort sicher auf.** Ohne es kann niemand die Datei öffnen, und niemand
  kann es für Sie wiederherstellen, auch wir nicht.
- Die meisten PDF-Programme halten sich an die Einschränkungen für Drucken, Kopieren und
  Bearbeiten, manche ignorieren sie aber. Das Passwort selbst schützt die Datei immer.

### PDF entsperren

[PDF entsperren](https://pdfbastion.com/de/unlock-pdf) entfernt das Passwort aus einem PDF, das Sie
öffnen können. Geben Sie sein Passwort ein, und Sie erhalten eine Kopie ohne Passwort; das
Original behält es. Das Werkzeug **braucht das richtige Passwort**: Es errät oder umgeht nie ein
Passwort.

### PDF schwärzen

[PDF schwärzen](https://pdfbastion.com/de/redact-pdf) entfernt vertrauliche Informationen
**endgültig**. Wählen Sie, was entfernt wird:

- **Wörter oder Ausdrücke**, einer pro Zeile: Jedes Vorkommen wird entfernt;
- **personenbezogene Daten**: E-Mail-Adressen, Telefonnummern, Kontonummern (IBAN),
  Kartennummern, Geburtsdaten, französische Sozialversicherungs-, SIRET- und SIREN-Nummern;
- **Bereiche**, die Sie auf der Seite zeichnen.

Prüfen Sie die Kästen in der Vorschau und wenden Sie die Schwärzung dann an. Text, Bilder und
Zeichnungen unter jedem Kasten werden aus der Datei gelöscht, nicht nur verdeckt, und passende
Formularfelder, Kommentare, Lesezeichen und Metadaten werden ebenfalls bereinigt. Wählen Sie
schwarze oder weiße Kästen, optional mit einem Text wie `[GESCHWÄRZT]`.

Warum nicht einfach in einem anderen Programm ein schwarzes Rechteck zeichnen? Ein schwarzes
Rechteck verdeckt den Text nur: Jeder kann ihn darunter noch markieren und kopieren.

- Text in Bildern (Scans, Fotos) wird erst gefunden, nachdem [OCR PDF](#ocr-pdf) ihn gelesen hat.
  Sie können auch einen Bereich darüber zeichnen.
- **Prüfen Sie ein geschwärztes Dokument immer vor dem Teilen, und behalten Sie Ihr Original.**

### Metadaten entfernen

[Metadaten entfernen](https://pdfbastion.com/de/remove-pdf-metadata) entfernt versteckte Daten,
bevor Sie ein PDF teilen. Wählen Sie, was entfernt wird:

| Element           | Was es ist                                           |
| ----------------- | ---------------------------------------------------- |
| Metadaten         | Autor, Titel, Software, Datumsangaben                |
| Skripte           | JavaScript, das beim Öffnen ausgeführt wird          |
| Anhänge           | Im PDF gespeicherte Dateien                          |
| Versteckte Ebenen | Inhalt, der auf der Seite nicht sichtbar ist         |
| Formularaktionen  | Wohin Formulare ihre Daten senden                    |
| Links             | Links zu Websites                                    |
| Vorschaubilder    | In der Datei gespeicherte Seitenvorschauen           |
| Private Daten     | Daten der Software, mit der die Datei erstellt wurde |

Was die Seiten zeigen, ändert sich nicht.

## Optimieren

### PDF komprimieren

[PDF komprimieren](https://pdfbastion.com/de/compress-pdf) macht ein PDF kleiner. Wählen Sie
**Leicht** (beste Qualität), **Empfohlen** oder **Stark** (kleinste Datei); das Werkzeug zeigt die
Größe vorher und nachher. Bilder werden verkleinert und neu kodiert, Text und Zeichnungen bleiben
scharf. Ein PDF, das nur aus Text besteht, ist meist schon klein und wird kaum kleiner.

### PDF reparieren

[PDF reparieren](https://pdfbastion.com/de/repair-pdf) baut die Struktur eines beschädigten PDFs
neu auf und rettet, was sich noch lesen lässt. Bei einer stark beschädigten oder abgeschnittenen
Datei können Seiten verloren gehen, oder sie lässt sich gar nicht speichern. Sie können mehrere
Dateien auf einmal reparieren.

## Wenn etwas nicht klappt

### Das Werkzeug fragt nach einem Passwort

Das PDF ist geschützt. Geben Sie das Passwort ein, mit dem Sie es öffnen. Wird es abgelehnt,
prüfen Sie die Tastaturbelegung und die Feststelltaste. Ohne das richtige Passwort kann kein
Werkzeug die Datei öffnen: Es gibt keinen Weg daran vorbei.

### Gescannte Dokumente

Ein Scan ist ein Bild der Seite, kein Text. Deshalb findet PDF in Text darin nichts, und PDF
schwärzen findet weder Wörter noch personenbezogene Daten. Machen Sie den Scan zuerst mit [OCR
PDF](#ocr-pdf) durchsuchbar und öffnen Sie das Ergebnis dann in diesen Werkzeugen.

OCR kann ein Wort falsch lesen, und PDF schwärzen findet ein falsch gelesenes Wort nicht: Sehen Sie
nach dem Schwärzen jede Seite an, und zeichnen Sie Bereiche über das, was übrig ist.

### Große Dateien

Wir setzen kein Größenlimit, aber eine sehr große Datei braucht Speicher auf Ihrem Gerät, und ein
Handy hat weniger davon als ein Computer. Wenn ein Werkzeug anhält oder die Seite neu lädt:

- schließen Sie andere Tabs und Apps;
- nutzen Sie einen Computer statt eines Handys;
- teilen Sie die Datei zuerst und bearbeiten Sie die Teile;
- wählen Sie bei Bildern eine niedrigere Qualität.

### Die Seite funktioniert nicht

Verwenden Sie eine aktuelle Version von Chrome, Edge, Firefox oder Safari, mit aktiviertem
JavaScript. Manche Browsererweiterungen können die Werkzeuge blockieren: Versuchen Sie ein privates
Fenster. Die Werkzeuge funktionieren auf Handys, Tablets und Computern.

### Das Ergebnis sieht in einem anderen Programm anders aus

Nicht alle PDF-Programme zeigen Dateien gleich an. Wenn etwas falsch aussieht, öffnen Sie die Datei
in einem anderen Programm, zum Beispiel in Ihrem Browser. Bleibt das Problem,
[melden Sie es](https://github.com/pdfbastion/pdfbastion/issues) mit einer Datei, die es zeigt und
keine personenbezogenen Daten enthält.

## Kontakt

Fragen und Vorschläge: **contact@pdfbastion.com**. Schicken Sie uns nie ein vertrauliches Dokument.
