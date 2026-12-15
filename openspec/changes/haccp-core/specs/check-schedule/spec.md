## ADDED Requirements

### Requirement: Zeitpläne
Das System MUSS (SHALL) je Vorlage einen dieser Zeitpläne führen: täglich, an bestimmten Wochentagen, wöchentlich an einem Wochentag, monatlich an einem Tag (auf den letzten Tag des Monats gekürzt), mehrmals täglich zu festen Uhrzeiten mit Toleranz (Vorgabe 120 Minuten) oder bei Bedarf. Häufigkeiten, für die das Recht keinen festen Takt vorgibt (etwa Schädlingskontrolle oder Thermometerprüfung), MÜSSEN einstellbar sein; die Pakete setzen nur Vorschläge. Eine Änderung des Zeitplans MUSS als `template.updated` protokolliert werden.

#### Scenario: Zweimal täglich
- **WHEN** die Vorlage „Kühltemperatur“ die Uhrzeiten 07:00 und 15:00 hat und zwei Kühlgeräte zugeordnet sind
- **THEN** hat Heute vier Fälligkeiten

#### Scenario: Bei Bedarf
- **WHEN** die Vorlage „Wareneingang“ den Zeitplan „bei Bedarf“ hat
- **THEN** erzeugt sie keine Fälligkeiten und steht unter „Neu erfassen“

### Requirement: Fälligkeiten idempotent erzeugen
Das System MUSS (SHALL) Fälligkeiten je Tag beim ersten Aufruf von Heute und durch den stündlichen Hintergrundlauf erzeugen, so dass mehrfaches oder gleichzeitiges Erzeugen keine doppelten Fälligkeiten ergibt. Wöchentliche Fälligkeiten MÜSSEN bis zum Ende der Kalenderwoche, monatliche bis zum Monatsende erledigt werden können. Eine heute neu angelegte Vorlage DARF für bereits abgelaufene Zeitfenster keine Fälligkeit erzeugen. Alle Zeiten gelten in der Zeitzone der Organisation.

#### Scenario: Zwei Geräte rufen gleichzeitig Heute auf
- **WHEN** Tablet und Telefon um 06:00 gleichzeitig Heute laden
- **THEN** gibt es jede Fälligkeit des Tages genau einmal

### Requirement: Ruhetage
Das System MUSS (SHALL) wöchentliche Ruhetage (Wochentage) und einzelne Tage oder Zeiträume (Urlaub, Betriebsferien) mit Grund führen; an Ruhetagen DÜRFEN keine Fälligkeiten entstehen. Wird ein Ruhetag nachträglich angelegt, MÜSSEN offene Fälligkeiten ohne Eintrag an diesen Tagen entfallen. Eine wöchentliche oder monatliche Fälligkeit, die auf einen Ruhetag fällt, MUSS auf den nächsten offenen Tag innerhalb ihres Zeitraums rücken.

#### Scenario: Montag Ruhetag
- **WHEN** Montag als Ruhetag eingetragen ist
- **THEN** zeigt Heute am Montag keine Fälligkeiten, und das Kontroll-PDF zeigt den Tag als Ruhetag statt als Lücke

### Requirement: Versäumt und übersprungen
Das System MUSS (SHALL) offene Fälligkeiten nach Ende ihres Zeitfensters als versäumt markieren. Versäumte Fälligkeiten der letzten 7 Tage MÜSSEN auf Heute zum Nachtragen stehen. Eine Fälligkeit MUSS mit Begründung übersprungen werden können (zum Beispiel „Gerät abgetaut und leer“), was als `due.skipped` protokolliert und im PDF gezeigt wird.

#### Scenario: Versäumt
- **WHEN** die Messung um 07:00 mit 120 Minuten Toleranz bis 09:00 nicht erfasst ist
- **THEN** ist die Fälligkeit versäumt und erscheint im PDF als Lücke

#### Scenario: Überspringen mit Grund
- **WHEN** eine Mitarbeiter:in die Fälligkeit „Tiefkühltruhe 2“ mit Grund „abgetaut, leer“ überspringt
- **THEN** zählt sie nicht als Lücke, und PDF und Protokoll nennen Grund, Person und Zeit
