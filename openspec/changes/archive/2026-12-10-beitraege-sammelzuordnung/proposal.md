## Why

Nach einem Wechsel der Vereinssoftware muss die Kasse jedem Mitglied einzeln einen Beitrag zuordnen (#171). Die Mitgliederliste kann schon viele Mitglieder auswählen und Massenaktionen mit Probelauf ausführen, nur nicht für Beiträge.

## What Changes

- Neue Massenaktion `assign_fee` an `POST /members/bulk`: ein aktiver Beitrag ab einem Datum, als Haupt- oder Zusatzbeitrag. Braucht Beitrags-Schreibrechte mit zweitem Faktor (Mitglieder-Leserechte genügen, damit die Kasse sie nutzen kann), läuft unter der Beitragssperre. Dasselbe gilt jetzt für die Zahlweise.
- Mitglieder, die den Beitrag zu dem Datum schon haben oder (beim Hauptbeitrag) schon einen anderen Hauptbeitrag haben, werden mit Grund übersprungen statt die ganze Aktion abzubrechen.
- Audit-Ereignis `member.fee_assigned` je Mitglied, wie bei der Einzelzuordnung.
- Rückgängig direkt danach löscht die angelegten Zuordnungen (`DELETE /fee-assignments/:id`, nur solange nichts abgerechnet ist).
- Mitgliederliste: Knopf „Beitrag“ in der Auswahlleiste; wer Beiträge schreiben darf, kann Mitglieder auswählen.

## Impact

- `src/shared/members.ts`, `src/server/members/bulk.ts`, `src/web/pages/Members.tsx`, Tests. Keine Migration.
