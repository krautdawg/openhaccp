## 1. Unterschrift prüfen

- [x] 1.1 PNG-Zeilen entfiltern und Tintenpixel zählen (Alpha > 0 und auf Weiß dunkler als Mittelgrau), mindestens 50
- [x] 1.2 Tests: transparent, weiß, blass, ein Punkt abgelehnt; Strich mit allen fünf Filtern angenommen

## 2. Unterschriebener Wortlaut

- [x] 2.1 Migration `0134_mandate_signed_text.sql`: `application.mandate_snapshot` (jsonb), unveränderlich per Trigger
- [x] 2.2 Formular schickt `mandateShown`; Server lehnt abweichende Vereinsdaten mit 409 ab und speichert die Momentaufnahme
- [x] 2.3 Annahme druckt das Mandats-PDF aus der Momentaufnahme (alte Anträge: aktuelle Vereinsdaten)
- [x] 2.4 Art.-15-Auskunft enthält die Momentaufnahme; Anonymisierung und Bereinigung lassen sie (nur Vereinsdaten)
- [x] 2.5 Tests: Gläubiger-ID zwischen Absenden und Annahme geändert, PDF behält die unterschriebene

## 3. Doku

- [x] 3.1 Handbuch Verwaltung ergänzt
