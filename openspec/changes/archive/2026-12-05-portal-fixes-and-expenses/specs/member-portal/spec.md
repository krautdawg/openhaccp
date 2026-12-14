## MODIFIED Requirements

### Requirement: Auslagenerstattungen aus dem Portal
Das System MUSS (SHALL) Mitgliedern erlauben, im Portal Auslagenerstattungen mit einer Belegdatei einzureichen, und der Kassenwart:in erlauben, eine Erstattung in einen offenen Beleg (mit dieser Datei) zu übernehmen oder sie mit einer für das Mitglied sichtbaren Begründung abzulehnen. Das Formular MUSS zuerst nach dem Beleg fragen (Kamera oder Datei), MUSS das Konto des aktuellen SEPA-Mandats des Mitglieds (maskiert) als Auszahlungskonto neben der Eingabe eines anderen Kontos anbieten, MUSS den Betrag auf dem Absende-Button nennen, MUSS eine eingereichte Erstattung bestätigen und MUSS die früheren Erstattungen des Mitglieds mit Status auflisten, bei einer abgelehnten mit Begründung und der Möglichkeit, sie erneut einzureichen.

#### Scenario: Angenommene Erstattung
- **WHEN** die Kassenwart:in eine Erstattung über 12,80 € annimmt und ein Aufwandskonto wählt
- **THEN** existiert ein offener Beleg über 12,80 € mit der Belegdatei des Mitglieds, und das Mitglied sieht die Erstattung als angenommen

#### Scenario: Erstattung auf das Mandatskonto
- **WHEN** ein Mitglied mit aktivem Mandat eine Erstattung einreicht und „Mein Konto“ wählt
- **THEN** trägt die Erstattung Kontoinhaber:in und IBAN des Mandats, und das Mitglied hat die volle IBAN weder eingegeben noch gesehen

#### Scenario: Kein Mandat
- **WHEN** ein Mitglied ohne Mandat eine Erstattung auf das Mandatskonto anfordert
- **THEN** wird die Anfrage abgelehnt und das Mitglied gebeten, eine IBAN einzugeben
