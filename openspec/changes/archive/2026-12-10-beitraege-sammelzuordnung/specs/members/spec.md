## MODIFIED Requirements

### Requirement: Massenaktionen über alle Filterergebnisse
Das System MUSS (SHALL) Benutzer:innen alle zum aktuellen Filter passenden Mitglieder auswählen lassen, eine Massenaktion nach Anzeige der Änderungen je Mitglied (vorher und nachher, jedes Mitglied abwählbar) bestätigen lassen und Aktionen über mehr als 100 Mitglieder als Hintergrundjob mit Ergebnis je Datensatz ausführen. Ein Probelauf MUSS dieselben Prüfungen wie der echte Lauf durchlaufen, ohne zu schreiben. Massenaktionen MÜSSEN das Hinzufügen zu und Beenden einer Gruppenmitgliedschaft, das Ändern der Zahlungsart und das Zuordnen eines aktiven Beitrags ab einem Datum umfassen; Zahlungsart und Beitrag brauchen Beitrags-Schreibrechte mit eingerichtetem zweitem Faktor (Mitglieder-Leserechte genügen), Gruppenaktionen Mitglieder-Schreibrechte; beide schreiben ein Audit-Ereignis je Mitglied. Eine Änderung der Zahlungsart lässt sich mit derselben Aktion und den vorherigen Werten rückgängig machen, eine Beitragszuordnung durch Löschen der angelegten Zuordnungen, solange nicht abgerechnet ist; das Rückgängig gilt für Läufe ohne Hintergrundaufgabe. Mitglieder, die den Beitrag zu dem Datum schon haben oder bei einem Hauptbeitrag schon einen anderen Hauptbeitrag haben, MÜSSEN mit Grund übersprungen werden.

#### Scenario: Große Auswahl
- **WHEN** ein Admin 101 gefilterte Mitglieder einer Gruppe hinzufügt
- **THEN** antwortet die API mit 202 und einem Job, und der abgeschlossene Job meldet 101 erfolgreich und keine übersprungen

#### Scenario: Vorschau der Massenänderung
- **WHEN** ein Admin einen Probelauf anfordert, der drei Lastschrift-Mitglieder auf Überweisung umstellt
- **THEN** listet die Antwort die drei mit „Lastschrift“ vorher und „Überweisung“ nachher, und nichts wird gespeichert

#### Scenario: Zahlungsart ohne Beitragsrechte
- **WHEN** eine Benutzerin mit Mitglieder-, aber ohne Beitrags-Schreibrechte die Zahlungsart per Massenaktion ändert
- **THEN** wird die Anfrage abgelehnt

#### Scenario: Beitrag vielen Mitgliedern zuordnen
- **WHEN** die Kasse drei Mitgliedern ohne Hauptbeitrag und einem mit Hauptbeitrag den Hauptbeitrag „Erwachsene“ ab 01.01. zuordnet
- **THEN** erhalten die drei je eine Zuordnung ab 01.01. mit Audit-Ereignis, und das vierte wird mit dem Grund „schon ein Hauptbeitrag“ übersprungen

#### Scenario: Stillgelegter Beitrag
- **WHEN** jemand per Massenaktion einen stillgelegten Beitrag zuordnet
- **THEN** wird die Anfrage mit 409 abgelehnt und nichts gespeichert

#### Scenario: Kasse ohne Mitglieder-Schreibrechte
- **WHEN** die Kasse mit Mitglieder-Leserechten und Beitrags-Schreibrechten einen Beitrag per Massenaktion zuordnet
- **THEN** wird er zugeordnet, eine Gruppenaktion derselben Person aber abgelehnt
