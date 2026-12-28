## ADDED Requirements

### Requirement: PNG-Bilder prüfen
Das System MUSS (SHALL) ein PNG-Foto oder eine PNG-Unterschrift zu einer Kontrolle ablehnen, wenn das Bild beschädigt ist oder mehr als 25 Megapixel hat, und DARF ein früher gespeichertes Bild dieser Art nicht in ein PDF zeichnen.

#### Scenario: Zu großes PNG
- **WHEN** jemand ein PNG mit mehr als 25 Megapixeln zu einer Kontrolle hochlädt
- **THEN** lautet die Antwort 413 `image-too-large`, und nichts wird gespeichert
