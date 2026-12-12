# Oli – Lagerverwaltung für Olivenöl

Persönliche Web-App (Progressive Web App) für das iPhone, die zum Home-Bildschirm hinzugefügt wird. Kein App Store, kein Mac, kein Server-Backend.

> **Pflege:** Diese Datei ist der öffentliche Projektkontext (Ziel, Regeln, Datenmodell, Design).
> Eigene Umgebung, offene Punkte und Fallstricke stehen in `CLAUDE.local.md`, der Verlauf in `LOG.md`;
> beide sind gitignored und werden nie committet.

## Ziel
Kleine Lagerdatenhaltung für eigenes Olivenöl: Was ist wo in welcher Menge vorrätig, was ist zu- und abgegangen.

## Rahmenbedingungen
- Reines HTML, CSS und JavaScript ohne Build-Schritt und ohne Framework (Vanilla JavaScript, ES-Module erlaubt).
- Möglichst wenige Dateien: `index.html`, `app.js`, `style.css`, `manifest.webmanifest`, `sw.js`, Symbole.
- Läuft vollständig offline (Service Worker cacht alle Dateien).
- Daten nur lokal auf dem Gerät in IndexedDB. Beim Start `navigator.storage.persist()` anfragen.
- Hosting über HTTPS als statische Seite (GitHub Pages im Account Aeroid oder eigener Server im Heimnetz).
- Zielgerät: iPhone mit Safari, Bedienung mit einer Hand, große Bedienelemente, heller und dunkler Modus.
- Oberflächensprache: Deutsch.

## Datenmodell (Vorschlag, noch nicht final)
**Artikel**
- id
- Bezeichnung (zum Beispiel Sorte oder Ernte-Jahrgang)
- Gebindegröße in Litern
- Notiz
- Bild-Adresse (optional, nur https; das Bild wird verlinkt, nicht ins Projekt kopiert, und vom Service Worker zur Offline-Nutzung zwischengespeichert)

**Bewegung**
- id
- artikelId
- Datum
- Art: Zugang oder Abgang
- Menge (Anzahl Gebinde)
- Notiz (zum Beispiel Empfänger)

Der aktuelle Bestand wird aus den Bewegungen berechnet, nicht separat gespeichert.

## Funktionen
1. Bestandsübersicht je Artikel; Burgermenü im Kopf mit kompakter Liste aller Produkte und Mengen (in jeder Ansicht); in der Detailansicht durch alle Produkte wischen (Reihenfolge wie Übersicht).
2. Artikel anlegen, bearbeiten, löschen.
3. Zugang und Abgang schnell erfassen (wenige Fingertipps).
4. Verlauf der Bewegungen je Artikel.
5. Export:
   - JSON (vollständige Sicherung, mit Versionsfeld für das Schema)
   - CSV (Bestand und Bewegungen, für Tabellenkalkulation)
   - Ausgabe über `navigator.share` mit Datei, Fallback als Download.
6. Import aus JSON mit Vorschau und Wahl zwischen „Ersetzen“ und „Zusammenführen“.
7. Erinnerung zum Export, wenn die letzte Sicherung länger als 30 Tage zurückliegt.

## Feste Regeln
- **Keine Preise:** Preise, Beträge oder Werte dürfen im Projekt nie gespeichert oder verwendet werden – weder im Datenmodell noch in Testdaten, Exporten oder Code.
- **Keine Firmenbezüge:** Das Design orientiert sich an einer bestehenden Webseite, aber weder deren Adresse noch ein Shop- oder Firmenname wird in Code, Texten, Commits oder Dokumentation erwähnt. Keine fremden Logos oder Bilder übernehmen.
- **Öffentliches Repository:** Testdaten aus echten Belegen liegen in `testdaten/` und sind per `.gitignore` ausgeschlossen.

## Design
- Farben: Creme `#FFF6EF` (Hintergrund), Dunkelbraun `#1D0E03` (Text), Olivgrün `#014B3F` (Hauptfarbe), Grün `#02CA81` (Akzent, Hauptfarbe im Dunkelmodus), Erdtöne `#8E8279`, `#56483E`, `#C7BCB4`, Rost `#9E3B1B` (Abgang/Warnung).
- Schriften: Überschriften Caudex (lokal in `fonts/`, SIL OFL), Fließtext Avenir Next (auf dem iPhone vorhanden) mit Systemschrift als Ersatz.

## Wichtige Hinweise für die Umsetzung
- Löscht man die Web-App vom Home-Bildschirm, sind die Daten weg – deshalb ist der Export zentral.
- Manifest mit `display: standalone`, Name „Oli“, passende `apple-touch-icon`-Angaben.
- Service-Worker-Version bei Änderungen hochzählen, damit Aktualisierungen ankommen.
