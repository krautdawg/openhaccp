## MODIFIED Requirements

### Requirement: Kündigungs- und Austrittsdatum
Das System MUSS (SHALL) ein Austrittsdatum verlangen, sobald ein Kündigungsdatum gesetzt ist, das Austrittsdatum aus der Kündigungsregel des Vereins vorschlagen (zum Beispiel Quartalsende mit 6 Wochen Frist) und ein Kulanzdatum (das Ende des laufenden Austrittszeitraums ohne Kündigungsfrist) als zweite Wahl anbieten, warnen, wenn das eingegebene Austrittsdatum gegen die Regel verstößt, ein Austrittsdatum vor dem Eintrittsdatum ablehnen und den Austrittsgrund aus einer konfigurierbaren Liste oder als Freitext übernehmen. Vor dem Speichern MUSS das System zeigen, was sich zum Austrittsdatum ändert: jede Gruppenmitgliedschaft und Beitragszuordnung, die darüber hinaus laufen würde (jeweils abwählbar, standardmäßig beendet), und als feste Zeilen Portalzugang, offene Rechnungen, ein aktives Mandat und Mitglieder, für die diese Person im Haushalt zahlt. Das Speichern MUSS die gewählten Gruppenmitgliedschaften und Beitragszuordnungen in derselben Transaktion zum Austrittsdatum beenden und ihre bisherigen Enddaten merken; die Rücknahme der Kündigung MUSS genau diese Enddaten wiederherstellen.

#### Scenario: Vorgeschlagenes Austrittsdatum
- **WHEN** eine Kündigung am 10. Mai unter der Regel „Quartalsende, 6 Wochen Frist“ eingeht
- **THEN** ist das vorgeschlagene Austrittsdatum der 30. Juni

#### Scenario: Kulanzdatum
- **WHEN** eine Kündigung am 4. Dezember unter der Regel „Jahresende, 3 Monate Frist“ eingeht
- **THEN** ist das vorgeschlagene Austrittsdatum der 31. Dezember des Folgejahres und das Kulanzdatum der 31. Dezember dieses Jahres

#### Scenario: Austritt vor Eintritt
- **WHEN** ein Austrittsdatum vor dem Eintrittsdatum eingegeben wird
- **THEN** lehnt das System es ab

#### Scenario: Gruppe behalten
- **WHEN** eine Kündigung mit angehakter Beitragszuordnung und nicht angehakter Gruppenmitgliedschaft „Vorstand“ gespeichert wird
- **THEN** endet die Beitragszuordnung zum Austrittsdatum und die Vorstandsmitgliedschaft läuft weiter

#### Scenario: Rücknahme stellt Beendetes wieder her
- **WHEN** eine Kündigung eine Gruppenmitgliedschaft beendet hat, deren eigenes Enddatum nach dem Austrittsdatum lag, und die Kündigung zurückgenommen wird
- **THEN** hat diese Mitgliedschaft wieder ihr früheres Enddatum und die Beitragszuordnung läuft ohne Ende weiter

### Requirement: Mitgliederlisten mit facettierter Suche und gespeicherten Ansichten
Das System MUSS (SHALL) eine tippfehlertolerante globale Suche über Name, Mitgliedsnummer, E-Mail und Ort bieten, Facetten (Status, Gruppe zu einem Datum, Altersbereich, Ein- und Austrittszeitraum, Zahlungsart, Mandatsstatus, Haushalt, offener Saldo über 0, benutzerdefinierte Felder), die über Facetten mit UND und innerhalb einer Facette mit ODER verknüpft werden und als entfernbare Chips erscheinen, die ihren Editor an Ort und Stelle öffnen, eine per Tastatur bedienbare Spaltenauswahl mit Spalten je Benutzer:in sowie private oder mit einer Rolle geteilte gespeicherte Ansichten, die zusammen mit den eingebauten Statusansichten in einer Auswahl angeboten werden und die Rolle nennen, mit der sie geteilt sind; eine geteilte Ansicht MUSS Spalten weglassen, die die betrachtende Person nicht sehen darf; Beitrags-, Zahlungs- und Offener-Betrag-Spalten DÜRFEN NUR für Benutzer:innen mit dem passenden Leserecht für Beiträge, SEPA oder Rechnungen erscheinen; IBANs DÜRFEN NICHT per Fragment durchsuchbar sein, nur per exakter vollständiger IBAN für Benutzer:innen mit IBAN-Recht; die erste Seite von 2.000 Mitgliedern mit 10 Spalten MUSS in unter 500 ms Serverzeit rendern.

#### Scenario: Geteilte Ansicht beachtet Berechtigungen
- **WHEN** ein:e Trainer:in eine geteilte Ansicht mit einer IBAN-Spalte öffnet
- **THEN** wird die Spalte für sie weggelassen

#### Scenario: Suche nach IBAN-Fragment
- **WHEN** eine Benutzerin nach `DE89 3704` sucht
- **THEN** wird über die IBAN kein Mitglied gefunden

#### Scenario: Offene Beträge nur mit Rechnungsrecht
- **WHEN** eine Benutzerin ohne Leserecht für Rechnungen die Mitgliederliste lädt
- **THEN** tragen die Einträge keinen offenen Betrag und die Liste keine offene Summe

#### Scenario: Finanzspalten folgen dem Bereich jedes Moduls
- **WHEN** eine Benutzerin alle Mitglieder lesen darf, Beiträge, SEPA und Rechnungen aber nur für die Gruppe „Fußball“ (oder Finanz-Schreibrechte ohne zweiten Faktor hat)
- **THEN** erscheinen Beitragsplan, Zahlungsart, Mandat und offener Betrag nur bei Mitgliedern von „Fußball“ (ohne zweiten Faktor bei keinem), die offene Summe addiert nur diese, und eine Geld-Facette (Mandat, offener Saldo, Zahlungsart) grenzt die Liste auf sie ein

### Requirement: Massenaktionen über alle Filterergebnisse
Das System MUSS (SHALL) Benutzer:innen alle zum aktuellen Filter passenden Mitglieder auswählen lassen, eine Massenaktion nach Anzeige der Änderungen je Mitglied (vorher und nachher, jedes Mitglied abwählbar) bestätigen lassen und Aktionen über mehr als 100 Mitglieder als Hintergrundjob mit Ergebnis je Datensatz ausführen. Ein Probelauf MUSS dieselben Prüfungen wie der echte Lauf durchlaufen, ohne zu schreiben. Massenaktionen MÜSSEN das Hinzufügen zu und Beenden einer Gruppenmitgliedschaft sowie das Ändern der Zahlungsart umfassen; eine Änderung der Zahlungsart braucht Beitrags-Schreibrechte, schreibt ein Audit-Ereignis je Mitglied und lässt sich mit derselben Aktion und den vorherigen Werten rückgängig machen.

#### Scenario: Große Auswahl
- **WHEN** ein Admin 101 gefilterte Mitglieder einer Gruppe hinzufügt
- **THEN** antwortet die API mit 202 und einem Job, und der abgeschlossene Job meldet 101 erfolgreich und keine übersprungen

#### Scenario: Vorschau der Massenänderung
- **WHEN** ein Admin einen Probelauf anfordert, der drei Lastschrift-Mitglieder auf Überweisung umstellt
- **THEN** listet die Antwort die drei mit „Lastschrift“ vorher und „Überweisung“ nachher, und nichts wird gespeichert

#### Scenario: Zahlungsart ohne Beitragsrechte
- **WHEN** eine Benutzerin mit Mitglieder-, aber ohne Beitrags-Schreibrechte die Zahlungsart per Massenaktion ändert
- **THEN** wird die Anfrage abgelehnt
