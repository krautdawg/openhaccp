## ADDED Requirements

### Requirement: Offene Rechnungen mit PayPal bezahlen
Das System MUSS (SHALL) Mitgliedern im Portal anbieten, eigene offene Rechnungen mit PayPal zu bezahlen, sofern der Verein einen PayPal-Zugang eingerichtet hat und die Rechnung nicht per Lastschrift eingezogen wird. Der Betrag MUSS (SHALL) der offene Betrag sein, den der Server festlegt. Als bezahlt DARF eine Zahlung nur gelten (SHALL), wenn PayPal den Capture mit der eigenen Zahlungs-ID, dem vollen Betrag in Euro und einer Capture-ID abgeschlossen meldet. Je Rechnung DARF höchstens ein Capture gleichzeitig laufen (SHALL); ein unklarer Ausgang DARF den Anspruch NICHT (SHALL NOT) freigeben.

#### Scenario: Erfolgreiche Zahlung
- **WHEN** ein Mitglied eine offene Rechnung über PayPal bezahlt und zurückkehrt
- **THEN** ist die Rechnung bezahlt, die Zahlung trägt die Art PayPal und wird auf das PayPal-Geldkonto gebucht

#### Scenario: Abgelehnte Zahlung
- **WHEN** PayPal die Zahlung verbindlich ablehnt
- **THEN** wird nichts gebucht, und das Mitglied kann es erneut versuchen

#### Scenario: PayPal antwortet nicht
- **WHEN** der Capture ohne eindeutige Antwort endet
- **THEN** bleibt die Zahlung in Prüfung, eine zweite Zahlung derselben Rechnung wird nicht abgebucht, und der stündliche Nachcheck klärt sie

#### Scenario: Doppelter Webhook
- **WHEN** PayPal dasselbe Ereignis zweimal meldet
- **THEN** entsteht genau eine Zahlung an der Rechnung

#### Scenario: Geld für eine inzwischen bezahlte Rechnung
- **WHEN** PayPal Geld für eine Rechnung bestätigt, die inzwischen bezahlt, storniert oder im Lastschrifteinzug ist
- **THEN** wird die Zahlung ohne Zuordnung als bezahlt markiert und im Protokoll als zu erstatten vermerkt

#### Scenario: Agenten-Token
- **WHEN** ein Agent mit einem Mitglieder-Token eine Zahlung starten will
- **THEN** lehnt das System ab; bezahlen geht nur angemeldet im Browser

### Requirement: PayPal-Zugang des Vereins
Das System MUSS (SHALL) Admins erlauben, einen PayPal-Zugang (Sandbox oder Live, Client-ID, Secret, Webhook-ID) einzurichten, und es MUSS (SHALL) das Secret verschlüsselt speichern, nie zurückgeben und nicht in den Komplettexport aufnehmen. Ein Webhook-Ereignis DARF nur mit einer bei PayPal geprüften Signatur wirken (SHALL).

#### Scenario: Secret bleibt geheim
- **WHEN** eine Admin-Person die Einstellungen abruft oder einen Komplettexport erzeugt
- **THEN** enthalten beide das Secret nicht, nur die Angabe, dass eines gespeichert ist

#### Scenario: Ungültige Signatur
- **WHEN** ein Webhook-Ereignis mit ungültiger Signatur eintrifft
- **THEN** antwortet das System mit 400 und bucht nichts
