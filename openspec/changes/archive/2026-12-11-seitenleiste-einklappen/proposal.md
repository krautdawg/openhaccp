## Why

Auf großen Bildschirmen blieb rechts viel Platz ungenutzt: Seiten waren auf 1440 px Breite begrenzt. Die linke Leiste belegte dauerhaft 240 px. Bei breiten Tabellen und beim Bearbeiten von Mitgliedern fehlt dieser Platz (#188).

## What Changes

- Seiten nutzen die ganze Breite neben der Leiste. Textblöcke behalten ihre eigene Zeilenlänge.
- Die Leiste lässt sich auf dem Desktop zu einer Symbolleiste einklappen und wieder ausklappen. Die Wahl gilt pro Gerät und bleibt beim nächsten Besuch erhalten.
- Eingeklappt behalten alle Einträge ihren Namen für Screenreader und als Tooltip. Zahlen offener Arbeit erscheinen als kleine Marke am Symbol. Die aktuelle Seite bleibt markiert.
- Unter 860 px ändert sich nichts: dort gilt weiter die Leiste unten.

Keine API-Änderung, keine Migration.

## Capabilities

### Modified Capabilities
- `platform`: Seitenbreite und einklappbare Leiste.
