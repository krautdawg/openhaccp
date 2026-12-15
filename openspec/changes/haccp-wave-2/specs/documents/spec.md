## ADDED Requirements

### Requirement: Gültigkeitsdatum von Dokumenten
Das System MUSS (SHALL) für eine Datei in der Dokumentenablage ein Gültig-bis-Datum annehmen (für alle Fassungen der Datei, `document.validity_updated`), es in der Liste mit „läuft in n Tagen ab“ oder „abgelaufen“ als Text und Symbol zeigen und Zugänge mit der Art `document_expiry` (Vorgabe: Schreibrecht auf `documents`) 30 Tage vor dem Ablauf und am Ablauftag per E-Mail erinnern; ablaufende Dokumente MÜSSEN im Tagesbericht stehen.

#### Scenario: Bericht der Schädlingsbekämpfung
- **WHEN** die Inhaber:in den Prüfbericht des Schädlingsbekämpfers mit „gültig bis 31.03.2027“ ablegt
- **THEN** erhält sie am 01.03.2027 und am 31.03.2027 je eine Erinnerung, und die Liste zeigt ab dem 01.04.2027 „abgelaufen“
