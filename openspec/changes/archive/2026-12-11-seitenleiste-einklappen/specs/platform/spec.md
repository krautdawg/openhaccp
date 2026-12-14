## ADDED Requirements

### Requirement: Einklappbare Leiste und volle Seitenbreite
Das System MUSS (SHALL) Admin-Seiten über die ganze Breite neben der Leiste darstellen. Auf Bildschirmen ab 861 px MUSS (SHALL) sich die Leiste zu einer Symbolleiste einklappen und wieder ausklappen lassen. Die Wahl MUSS (SHALL) auf dem Gerät gespeichert werden. Eingeklappt MÜSSEN (SHALL) alle Einträge über ihren Namen erreichbar bleiben, und Zahlen offener Arbeit MÜSSEN (SHALL) sichtbar bleiben.

#### Scenario: Leiste einklappen
- **WHEN** eine Person auf dem Desktop „Menü einklappen“ wählt
- **THEN** zeigt die Leiste nur noch Symbole, und der Arbeitsbereich wird entsprechend breiter

#### Scenario: Wahl bleibt erhalten
- **WHEN** eine Person die Leiste eingeklappt hat und die Seite neu lädt
- **THEN** bleibt die Leiste eingeklappt

#### Scenario: Telefon
- **WHEN** der Bildschirm schmaler als 861 px ist
- **THEN** zeigt das System unabhängig von der Wahl die Leiste unten statt der Seitenleiste
