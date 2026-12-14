## Preisfassungen
- [x] Guard-Helfer `versionIstAbgerechnet(planId)` / `zuordnungIstAbgerechnet(assignmentId)` in `routes/fees.ts` (nicht-storniertes `assessment` vorhanden?)
- [x] `PATCH /fee-plans/:id/versions/:versionId`: Betrag, Altersstufen, Intervall, Anker, Anteilsberechnung, Aufnahmegebühr, `validFrom` ändern, solange nicht abgerechnet; `validFrom`-Kollision mit anderer Fassung prüfen; Audit `fee_plan.version_changed`
- [x] `DELETE /fee-plans/:id/versions/:versionId`: nur wenn nicht abgerechnet **und** nicht die letzte Fassung; Audit `fee_plan.version_deleted`

## Beitragszuordnungen
- [x] `PATCH /members/:id/fee-assignments/:aid` um `validFrom`, `firstPeriodStart`, `overrideCents` (+ Pflichtbegründung) erweitern; neues `validFrom` darf abgerechneten Zeitraum nicht abschneiden (409 `billed-period`); Hauptbeitrag-Eindeutigkeit wahren; Audit `member.fee_changed`
- [x] `DELETE /members/:id/fee-assignments/:aid`: nur wenn kein nicht-storniertes `assessment` auf die Zuordnung verweist; Audit `member.fee_removed`
- [x] `DELETE /fee-plans/:id`: Guard von „irgendeine Zuordnung" auf „abgerechnet" lockern

## Stilllegen
- [x] Verhalten bleibt: bestehende Zuordnungen einer stillgelegten Beitragsart rechnen weiter ab (kein Eingriff in `fees/service.ts`)

## Web
- [x] Beiträge-Maske: Preisfassung bearbeiten/löschen (nach Abrechnung deaktiviert + Hinweis)
- [x] Mitglieds-Beitragsmaske: Zuordnung bearbeiten (validFrom/firstPeriodStart/overrideCents) + löschen, mit Bestätigung

## Tests & Abschluss
- [x] `fees/engine.test.ts`/Routen-Tests: Fassung ändern/löschen vor Abrechnung ok, nach Abrechnung 409; letzte Fassung nicht löschbar
- [x] Zuordnung: validFrom nach hinten → kein catch-up; Löschen vor/nach Abrechnung; abgerechnet schneidet validFrom-Rückdatierung ab
- [x] retired-Beitragsart rechnet bestehende Zuordnungen weiter ab; Preisfassung mit schon vorhandenem Startdatum gibt 409
- [x] OpenAPI-Snapshot aktualisieren; `typecheck`, `lint`, volle Suite grün, `openspec validate beitraege-korrigieren --strict`, Diff zur Freigabe
