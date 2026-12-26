# KahloGames – Punkte & Statistiken für den Spieleabend

Spiele: **Floriferous**, **Herbaceous**, **Harmonies**, **Das Spiel der Vögel**, **Flügel- & Flossenschlag** (zwei Spiele, Umschalter im Kopf), **Skyjo**, **Flip 7**, **13 Feuilles**, **Virus!**, **Dogs** (Dog Royal, Backdog, Agent Dog), **Wizard**, **Dominion**, **Catan** (Normal, Catan Energie, Raumfahrer, Aufbruch der Menschheit), **Schiffe versenken** (Spielfeldgröße und Flotte pro Partie einstellbar), **Kartenspiele** (Mau Mau, Bluff, Shit Head, Arschloch, 11er raus, Canasta, Skat, Schwimmen), **Ligretto**, **Carcassonne**, **Sudoku** (eigene Offline-App), **Quiz des Tages** und **Wordle** (eigene Offline-App Kahlo-Quiz) und **Kahlo-Duell** (Quizduelle, eigene Online-App).
Die Seite ist ein reines HTML/JS-Projekt. Sie läuft auf GitHub Pages und auch direkt per Doppelklick auf `index.html`. Gespeichert wird in einem Google Sheet.

---

## 1. Google Sheet als Datenbank einrichten (ca. 5 Minuten)

1. Neues Google Sheet anlegen (z. B. „KahloGames Daten“).
2. Menü **Erweiterungen → Apps Script**.
3. Den Inhalt von `apps-script/Code.gs` komplett in das Editorfenster kopieren (vorhandenen Code ersetzen) und speichern.
4. Oben im Auswahlfeld die Funktion **`setup`** wählen → **Ausführen**. Google fragt nach Berechtigungen → erlauben.
   Danach gibt es im Sheet die Tabellenblätter *Spieler*, *Partien* und *Punkte*.
5. **Bereitstellen → Neue Bereitstellung** → Zahnrad → **Web-App**
   - Ausführen als: **Ich**
   - Wer hat Zugriff: **Jeder**
   → **Bereitstellen** und die **Web-App-URL** kopieren (endet auf `/exec`).
6. In `js/config.js` die URL eintragen:
   ```js
   window.KG_API_URL = 'https://script.google.com/macros/s/…/exec';
   ```

Die Passwörter stehen nur im Apps Script (Funktion `setup`), nicht im Code der Webseite.
Zum Ändern: Werte in `setup()` anpassen und `setup` erneut ausführen.

> Wenn du später `Code.gs` änderst: **Bereitstellen → Bereitstellungen verwalten → Bearbeiten → Version: Neue Version**. Die URL bleibt gleich.

Im Blatt **Punkte** steht jede Partie lesbar (eine Zeile pro Spieler). Bitte nur im Blatt **Partien** nichts von Hand ändern – dort liegen die vollständigen Daten.

## 2. Auf GitHub Pages veröffentlichen

1. Neues Repository anlegen und den gesamten Ordnerinhalt hochladen (per Drag & Drop im Browser oder `git push`).
2. Repository → **Settings → Pages** → *Source: Deploy from a branch* → Branch `main`, Ordner `/ (root)` → Save.
3. Nach ca. einer Minute ist die Seite unter `https://<name>.github.io/<repo>/` erreichbar.

Hinweis: GitHub Pages aus einem **privaten** Repository geht nur mit GitHub Pro/Team. Mit einem kostenlosen Konto muss das Repository öffentlich sein. Das ist unkritisch: Die Daten liegen im Google Sheet, und das Script gibt sie nur mit dem richtigen Passwort heraus. Die Seite ist zusätzlich für Suchmaschinen gesperrt (`noindex`).

## 3. Demo-Modus

Solange `API_URL` leer ist, läuft alles im **Demo-Modus**: Daten werden nur im Browser dieses Geräts gespeichert. Gut zum Ausprobieren – für den echten Einsatz die Google-Tabelle verbinden.

## Bedienung

- **Start:** Passwort eingeben → Spiel wählen. Das Zahnrad auf der Startseite öffnet die **Einstellungen** (Spieler anlegen, umbenennen, löschen).
- **Gesamtstatistik:** über das Diagramm-Symbol oben auf der Startseite (oder die Karte unter den Spielen) – alle Spiele und Spieler im Vergleich.
- **Spieler-Symbole** stellt man im jeweiligen Spiel über das Zahnrad neben „Spiele“ ein – jedes Spiel hat eigene Symbole.
- **Catan:** Wählt man oben die Variante Catan Energie, Raumfahrer oder Aufbruch der Menschheit, wechselt das Design.
- **Catan & Kahlo-Catan:** Oben „Online spielen“ öffnet https://liviuweb.github.io/kahlo-catan/. Partien aus Kahlo-Catan trägt die App selbst ein. Der Filter „Alle Partien · Kahlo-Catan · Am Brett“ trennt sie. Für Kahlo-Catan-Partien gibt es zusätzlich Karte, Runden, Dauer, Würfelverteilung, schnellsten Sieg, ausgespielte Ritter und den Drachenhort. Oben wechselt man zwischen **Mehrspieler** und **Einzelspieler**: Partien, in denen ein Mensch gegen Computer spielt (`mode: "solo"`), stehen nur im Reiter Einzelspieler – mit Siegquote je Computer-Stufe, Platz unter allen Spielern, schnellstem Sieg und eigenem Verlauf. Partien mit mindestens zwei Menschen und zusätzlichen Computern bleiben bei Mehrspieler, die Computer stehen dort im Verlauf mit Stufe und Siegpunkten.
- **Catan – Statistik je Variante:** Kahlo-Catan schickt je Platz Werte der gespielten Erweiterung mit (`kahlo.mitspieler[].x`). Je nach gewählter Variante zeigt das Dashboard dazu Kacheln (z. B. Inselentdecker, Bester Verteidiger, Ordensbrust, UFO-Jäger) und den Bereich „Aus der gespielten Variante“ mit einer Tabelle je Erweiterung: Seefahrer (neue Inseln, Schiffe), Städte & Ritter (Verteidiger, Metropolen, Ritter, Ritterstärke, Stadtausbau, Fortschrittskarten), Piraten & Entdecker, Händler & Barbaren, Raumfahrer (Medaillen, Handelsstationen, Aufsteller, Begegnungen, Mutterschiff), Tiefraum (Entdeckerpunkte, UFOs, Ruinen), Energie und Drache. Unter Statistik → Mehr Statistiken stehen die Summen und Balken je Spieler, dazu „Handel & Glück“. Raumfahrer-Partien aus Kahlo-Catan landen automatisch in der Variante Raumfahrer.
- **Sudoku:** Gespielt wird in der eigenen App https://liviuweb.github.io/sudoku/, die auch offline läuft. Gelöste Rätsel werden übertragen, sobald das Handy wieder Internet hat. Hier gibt es Dashboard (meiste gelöst, schnellste Zeit, Tagesrätsel gewonnen, perfekt, längste Serie), die Tagesrätsel-Bestenliste, Bestzeiten je Stufe, Statistik und Verlauf, gefiltert nach Tagesrätsel oder Stufe. Sudoku zählt in der Gesamtstatistik als gespielt, aber nicht als Sieg.
- **Quiz des Tages & Wordle:** Gespielt wird in der eigenen App https://liviuweb.github.io/kahlo-quiz/ (läuft auch offline). Jeden Morgen um 6 Uhr gibt es zwei neue Quizze mit je 10 Fragen, eins zu den Nachrichten und eins zum Allgemeinwissen, dazu ein neues Wort mit fünf Buchstaben, für alle dasselbe. Keine Frage kommt an einem anderen Tag noch einmal. Die letzten 30 Tage lassen sich nachspielen; das zählt für den gespielten Tag und kommt mit `late: true` und `playedAt` an (Anzeige „nachgespielt“). Ergebnisse kommen von selbst hierher (`game: "quiz"` mit `score`, `of`, `seconds`, `answers`, `set` (`news` oder `wissen`, ältere Ersatzquizze `vorrat` zählen als Allgemeinwissen), `titel`; `game: "wordle"` mit `solved`, `guesses`, `seconds`, `rows`, `word`; alle mit `daily` und `mode: "solo"`). Quiz: Tagessieg je Quizart = meiste richtige, dann schnellste Zeit. Wordle: wenigste Versuche, dann schnellste Zeit. Dashboard, Tageswertung, Rangliste, Verteilung der Versuche, Verlauf. Beide zählen in der Gesamtstatistik als gespielt, aber nicht als Sieg. Ein Spieltag beginnt um 6 Uhr. Das Lösungswort wird in KahloGames nie angezeigt, weil vergangene Tage nachgespielt werden können.
- **Kahlo-Duell:** Gespielt wird in der eigenen App https://liviuweb.github.io/kahlo-duell/ (Repository `kahlo-duell`). Jedes Duell liegt als Partie mit `game: "duell"` in der Tabelle, auch während es läuft (`duell.st: "offen"`). KahloGames blendet laufende Duelle beim Laden aus und wertet nur fertige (`"fertig"`): Dashboard, Rangliste, direkter Vergleich, beste und schwächste Kategorie, Verlauf. Duelle zählen in der Gesamtstatistik mit Sieg und Niederlage.
- **Catan – Aufbruch der Menschheit:** Je Spieler zählt man, was vor ihm liegt: Lagerplatz-Plättchen je Erdteil (je 1), Jagd-Marker (je 1), dazu Fortschritts-Marker (je 1) und Erfolgreichster Jäger (1). Alle vier Farben erkennt die App selbst: Der Erste bekommt 2 Punkte, jeder weitere 1. Alternativ „Nur Gesamtpunkte“. Höchstens 4 Spieler. Gespeichert in `mensch: { lager, jagd, fort }` und `awards`.
- **Catan Energie – Kraftwerke:** Bei der Variante Catan Energie trägt man unter den Siegpunkten optional die braunen (fossilen) und grünen (erneuerbaren) Kraftwerke am Spielende ein und wählt das Spielende: „10 Siegpunkte“ oder „Beutel leer“. Bei „Beutel leer“ gewinnt die beste Bilanz (grün minus braun), bei Gleichstand entscheiden die Siegpunkte; hat niemand mehr grüne als braune, wird die Partie ohne Sieger gespeichert. Partien aus Kahlo-Catan bringen die Kraftwerke selbst mit (auch die der Computer), ältere Energien-Partien, die als „Normal“ ankamen, zählen automatisch als Catan Energie. Auswertung: Kacheln „Meiste grüne Kraftwerke“, „Beste Bilanz“, „Größter Klimasünder“, ein Kraftwerke-Bereich im Dashboard und in der Statistik eine Tabelle je Spieler, Ø braun/grün, Grün-Anteil, Vergleich Sieger gegen den Rest und Verlauf. Gespeichert wird im Feld `kraftwerke: { spielerId: { f: braun, g: grün } }`, bei Kahlo-Catan in `kahlo.energien.kraftwerke`.
- **Premium-Spieler:** Roland, Andrea, Tristan und Livius haben ein goldenes K hinter dem Namen und stehen beim Auswählen der Mitspieler immer oben. Alle anderen stecken unter „Weitere Spieler“ zum Aufklappen, ab 9 Spielern mit Suchfeld. Wer ausgewählt ist, rutscht nach oben. Premium lässt sich in den Einstellungen beim Spieler an- und ausschalten. Julia hat ein rotes Herzchen hinter dem Namen (ohne Premium); auch das Herzchen lässt sich dort pro Spieler schalten.
- **Spieler löschen** braucht das Lösch-Passwort (Livius fragen). Alte Partien bleiben im Verlauf erhalten.
- Jedes Spiel hat **Dashboard · Neues Spiel · Statistik · Verlauf**. Unter Statistik gibt es den Bereich **„Mehr Statistiken“** zum Ausklappen.
- **Rundenspiele** (Skyjo, Flip 7, 13 Feuilles): Runde für Runde eintragen; ein laufendes Spiel bleibt auf dem Gerät gespeichert, auch wenn man die Seite schließt. Erst „Spiel beenden & speichern“ schreibt es in die Tabelle.
  - Skyjo: „hat beendet“ markieren – wer beendet und nicht die wenigsten Punkte hat, wird automatisch verdoppelt (nur positive Punkte).
  - Flip 7: endet automatisch, sobald jemand 200 Punkte hat.
  - 13 Feuilles: Rundensieger wählen (0 Punkte), die anderen tragen ihre Restkarten ein. Niedrigste Summe gewinnt.
- **Wizard:** pro Runde Ansage und Stiche je Spieler eintragen, die App rechnet die Punkte (richtig: 20 + 10 je Stich, falsch: −10 je Stich Abweichung) und prüft, ob die Stiche zur Runde passen. Das Spiel endet nach 60 ÷ Spielerzahl Runden.
- **Dominion & Catan:** Siegpunkte am Ende je Spieler eintragen. Bei Gleichstand wählt man den Sieger oder „Geteilter Sieg“. Bei Catan „Normal“ kann man zusätzlich Längste Handelsstraße und Größte Rittermacht festhalten.
- **Schiffe versenken:** Spielfeld (z. B. 10×10) und Anzahl je Schiffstyp festlegen – die letzte Einstellung wird gemerkt. Dann pro Spieler antippen, welche gegnerischen Schiffe er versenkt hat. Optional: Schüsse und wer angefangen hat – daraus entstehen Treffsicherheit, schnellster Sieg und die Frage, ob sich der erste Schuss lohnt.
  - **Online-Spiel:** [liviuweb.github.io/schiffe-versenken](https://liviuweb.github.io/schiffe-versenken/) trägt Online-Duelle und Einzelspiele (gegen den Computer, Flottenjagd, Tagesmission, Letzte Granate) automatisch in dieselbe Tabelle ein. In KahloGames schaltet man oben zwischen **Duelle** und **Einzelspieler** um und filtert nach Klassisch / Mit Fähigkeiten.
- **Regeln:** Jedes Spiel hat oben auf „Dashboard“ und „Neues Spiel“ einen ausklappbaren Bereich **Regeln** mit den wichtigsten Punkten. Bei Spielen mit Varianten passen sich die Regeln der gewählten Variante an.
- **Kartenspiele:** Oben wählt man, was gespielt wurde. Dashboard, Statistik und Verlauf gibt es für jedes Kartenspiel einzeln und unter „Alle“ zusammen (Kartenkönig, Siege je Kartenspiel).
  - Mau Mau, Bluff, 11er raus: Spieler in der Reihenfolge antippen, in der sie rausgegangen sind (mindestens den Sieger).
  - Shit Head: Wer ist der Shit Head? Optional: wer war zuerst raus. Die Statistik ist eine Schande-Tabelle.
  - Arschloch: Runde für Runde die Reihenfolge antippen. Die App vergibt Titel (Präsident bis Arschloch) und Rangpunkte (Präsident = Spielerzahl − 1, Arschloch = 0).
  - Canasta: Pro Runde je Seite Canastas, rote Dreien, ausgelegte Kartenpunkte und Handkarten eintragen. Die App rechnet die Punkte und zeigt die nötige Erstmeldung. Zu viert/sechst in zwei Teams, Ziel 5000.
  - Skat: Pro Spiel Alleinspieler, Spiel, Spitzen, Hand/Ouvert/Ansagen und Ergebnis eintragen. Die App rechnet den Spielwert, verloren zählt doppelt, Überreizen wird erkannt (optional Reizwert eintragen). Abrechnung „Einfach“ oder „Seeger-Fabian“.
  - Schwimmen: Pro Runde antippen, wer ein Leben verliert, oder wer Feuer hatte. Mit 0 Leben schwimmt man, danach ist man raus.
- **Ligretto:** Pro Runde je Spieler Karten in der Mitte und Rest im Ligretto-Stapel eintragen, „Stop!“ markieren. Die App rechnet +1 / −2. Spielende nach Rundenzahl, bei Zielpunkten oder offen.
- **Carcassonne:** Laufende Partie wie bei Ligretto. Beim Start Spieler (2–6) und Erweiterungen wählen. Während des Spiels bei jedem Spieler **+50** drücken, sobald er über die 49 hinaus zieht (statt 50/100-Plättchen), mit − oder „Letztes +50 zurücknehmen“ korrigieren. Am Ende das Feld (0–49) auf der Wertungstafel eintragen, Endstand = 50er + Feld; Gleichstand = geteilter Sieg. Optional die Wiesenpunkte der Bauern. Statistik: Rekord, Ø, „Schnellster Start“ (als Erste:r über 50) und wie oft das zum Sieg reicht, 100er-Club, Bester Bauer, höchster Sieg, Siege je Erweiterung. Partien lassen sich im Verlauf bearbeiten. Gespeichert: `laps`, `pos`, `log` (Reihenfolge der +50), `exp`, optional `farm`.
- **Floriferous:** Solo und Multiplayer werden getrennt ausgewertet, Standard und Extended ebenfalls (Extended bringt mehr Punkte). Die Stimmung (Anxious … Nirvana) wird nach der Tabelle aus dem Regelheft berechnet.
- **Herbaceous:** Pro Spieler antippen, wie viele Karten in jedem Gefäß liegen, die App rechnet die Punkte nach den Gefäßkarten. Einmachglas: bis zu 3 Kräuter hineinlegen (Minze +1, Schnittlauch +2, Thymian +3), Antippen nimmt sie wieder heraus. Der Kräuterkeks (+5) geht automatisch an den Ersten mit 1 + 2 + 3; haben mehrere die Kombination, tippt man auf „Keks nehmen“ bei der Person, die schneller war. Übrige Karten im eigenen Garten zählen je 1. Gleichstand entscheidet das Einmachglas (ohne Keks). Spielarten: Solo (mit Rang), Multiplayer (2–4) und Teams (2 gegen 2, Summe oder Expertenwertung), getrennt ausgewertet. Gespeichert: `scores` (Kartenzahlen, `glas` als Liste, `keks`), `points` (Punkte je Gefäß), `totals`, bei Teams `teams`, `teamTotals`, `expert`. Die Bilder heißen `hb_*.webp`, das Design steht in `floriferous.css`.
- **Harmonies:** Beim Start Planseite (A Fluss / B Inseln), Spielart (2–4 oder Solo) und Naturgeister wählen. Danach zählt ihr Spieler für Spieler: Bäume und Berge je Höhe, Felder, Gebäude, Fluss oder Inseln, Punkte je Tierkarte, optional Tierwürfel (entscheiden bei Gleichstand) und Naturgeist. Die App rechnet und zeichnet dazu eine kleine Landschaft. Eine angefangene Wertung bleibt auf dem Gerät gespeichert. Solo rechnet die Sonnen aus. Gespeichert: `side`, `spirits`, `scores` (`b`, `g` je Höhe, `f`, `h`, `w` Flusslänge, `i` Inseln, `tiere`, `wuerfel`, `geist`, `gelegt`, `gz`), `points`, `totals`, solo `suns`. Alle Zeichnungen sind SVG im Code.
- **Das Spiel der Vögel:** Spieler in Sitzreihenfolge antippen, dann entweder Runden mitzählen (8, zu dritt 9, mit Startspieler) oder direkt werten. Gewertet wird die Auslage Karte für Karte: Man tippt die sichtbare Zahl, die Markierung springt weiter. Volle Reihen erkennt die App als Medaille, die Zahl lässt sich von Hand ändern. 21 Vögel ohne Bedrohung = Sofortsieg, Gleichstand = geteilter Sieg. Gespeichert: `scores` (`g` = 21 Felder, Spalte × 3 + Reihe, Werte `4 5 6 7` Karte, `7g 8 10` Plättchen, `x` Bedrohung; `bonus`, `med` nur bei Änderung von Hand), `points`, `totals`, `full`. Alle Zeichnungen sind SVG im Code.
- **Flügel- & Flossenschlag:** Ein Eintrag (`game: "schlag"`), oben schaltet man zwischen Flügelschlag (`kind: "fluegel"`) und Flossenschlag (`kind: "flossen"`) um. Statistik, Verlauf und offene Wertung sind getrennt. Erst die gemeinsamen Rundenziele bzw. Wochenerfolge, dann je Spieler die Zeilen des Wertungsblocks. Die App rechnet Zieltafel (grün mit geteilten Plätzen, blau bis 5), Seite A/B samt 3 Zusatzpunkten, Nektar, Schwärme und Riffe. Karten lassen sich einzeln antippen. Gespeichert: `side`, `ext`, `goals` (je Spieler und Runde), `scores` (`f` = Felder, `n` = Nektar, `k` = Korallen, `karten`, `vorrat` = Gleichstand), `points`, `totals`, solo `auto` und `beat`.
- **Mindestpartien:** Siegquoten und Durchschnitte zählen erst, wenn jemand genug gespielt hat: ein Viertel der Partien des Vielspielers im jeweiligen Spiel, mindestens 3, höchstens 10. Darunter steht „–“. In der Gesamtstatistik sind es mindestens 10 und höchstens 25. Geregelt über `RATIO`, `minGames` und `qual` in `app.bundle.js`. Siege, Rekorde und Serien zählen weiter ab der ersten Partie.

## Ablage

Die Seite funktioniert in zwei Varianten: mit den Unterordnern `css/`, `js/`, `assets/` – oder mit **allen Dateien in einem Ordner** (flach). `index.html` findet beides selbst.

### Mit Unterordnern

```
index.html          Einstieg
css/                Grundlayout + Themes je Spiel
js/                 config.js (Google-URL), app.bundle.js (fertige App), Quellcode der App
build.sh            baut js/app.bundle.js neu – nur nötig, wenn du den Quellcode änderst
js/games/           ein Modul pro Spiel
assets/flori/       gemalte Aquarell-Bilder für Floriferous
apps-script/Code.gs Backend für Google Sheets
paint/              Werkzeug, mit dem die Aquarell-Bilder erzeugt wurden (wird für die Seite nicht gebraucht)
```
