## 1. API

- [x] 1.1 `accountPatch` nimmt `number` und `kind` an
- [x] 1.2 Route: Nummer nur ohne Buchungen, Art nur ohne Buchungen und ohne Verweise, Steuer und Transit nie; sonst 409; Audit-Diff mit Nummer und Art
- [x] 1.3 Tests: unbenutztes Konto ändern, bebuchtes 409, eingetragenes Konto Art 409 und Nummer ok, Nummer doppelt

## 2. Oberfläche

- [x] 2.1 Kontenplan: Nummer und Art unbenutzter Konten direkt in der Tabelle ändern

## 3. Doku

- [x] 3.1 Handbuch Kasse ergänzt
