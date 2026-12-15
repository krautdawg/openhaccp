## ADDED Requirements

### Requirement: Buchbares Angebot hinter HOSTED_SIGNUP_URL
Ohne `HOSTED_SIGNUP_URL` MUSS (SHALL) die Landingpage unverändert „Noch nicht buchbar“ und „Interesse melden“ über `CONTACT_URL` zeigen. Mit `HOSTED_SIGNUP_URL` MUSS der Preisblock den Preis netto und brutto und die Zeile „nur für Unternehmer“ zeigen, ohne „Noch nicht buchbar“ und ohne „Preis und Leistungsumfang sind geplant und unverbindlich“, mit „14 Tage kostenlos testen, ohne Zahlungsdaten. Danach 12 € pro Standort und Monat, monatlich kündbar.“ und einem Link „14 Tage testen“ (englisch „Start the 14-day trial“) auf `HOSTED_SIGNUP_URL` mit `lang` und `src=landing`. Die FAQ-Antwort zum Preis und das JSON-LD MÜSSEN demselben Schalter folgen.

#### Scenario: Nicht gesetzt
- **WHEN** `HOSTED_SIGNUP_URL` leer ist
- **THEN** ist die Seite Byte für Byte dieselbe wie vor dieser Änderung

#### Scenario: Gesetzt
- **WHEN** `HOSTED_SIGNUP_URL=https://start.example.org/registrieren` gesetzt ist und ein Besucher die englische Seite öffnet
- **THEN** führt „Start the 14-day trial“ zu `https://start.example.org/registrieren?lang=en&src=landing`
