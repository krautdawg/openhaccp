## MODIFIED Requirements

### Requirement: Import-Rücknahme
Das System MUSS (SHALL) jede angelegte Zeile mit ihrem Importlauf kennzeichnen, Importe als Jobs ausführen und die Rücknahme eines ganzen Imports erlauben, solange keine abhängigen Datensätze existieren. Importläufe MÜSSEN ihre Art tragen; der Mitgliederimport MUSS nur Mitgliederläufe auflisten und zurücknehmen, und Buchungsimporte MÜSSEN durch Stornobuchungen zurückgenommen werden (siehe `bookkeeping`).

#### Scenario: Rücknahme blockiert
- **WHEN** an eine durch einen Import angelegte Person eine Rechnung ausgestellt wurde
- **THEN** wird die Rücknahme dieses Imports verweigert und der abhängige Datensatz benannt

#### Scenario: Buchungslauf nicht in der Mitgliederliste
- **WHEN** ein DATEV-Buchungsstapel importiert wurde
- **THEN** erscheint er nicht unter "Bisherige Importe" des Mitgliederimports und die Mitglieder-Rücknahme verweigert ihn
