---
name: kontrolle-vorbereiten
description: Prepare an OpenHACCP kitchen for a visit of the food inspector (Lebensmittelkontrolle): gaps of the last weeks, open deviations and findings, staff instruction due, a recomputation of the hash chain and the inspection PDF. Use when the user says the Lebensmittelkontrolle is coming, asks what an inspector would see, or wants the Kontroll-PDF.
---

# Lebensmittelkontrolle vorbereiten

Für Inhaber:in und Küchenleitung. Mitarbeitende sehen weder Export noch Team-Nachweise: fehlt ein Werkzeug, sag, wer im Betrieb es aufrufen kann.

## Ablauf

1. **Zeitraum klären.** Standard: die letzten 8 Wochen bis heute. Fragt die Person nach einem anderen Zeitraum, nimm ihren (Export höchstens 366 Tage).
2. **Lücken.** `getRecordCoverage` mit `from` und `to`: je Tag und Vorlage fällig, erledigt, nachgetragen, versäumt, übersprungen. Fasse zusammen: welche Kontrollen wie oft versäumt, an welchen Tagen gehäuft. Ruhetage (`closed: true`) sind keine Lücken.
3. **Abweichungen.** `getDeviations` mit `status: "open"`: offene Abweichungen mit Datum; die ohne Nachkontrolle gesondert nennen.
4. **Mängel.** `getFindings` mit `status: "open"`: offene Mängel aus Begehungen, überfällige zuerst.
5. **Team.** `getStaffDue`: fehlende oder fällige IfSG-Belehrungen (§ 43 IfSG) und Hygieneschulungen.
6. **HACCP-Konzept.** `getHaccpConcept`: gibt es eine freigegebene Version, wann freigegeben, liegt ein Entwurf offen.
7. **Kette.** `getRecordChainVerify`: rechnet die Prüfsummen der Einträge nach. Bei `ok: true` sag „Kette rechnerisch stimmig, <count> Einträge, geprüft am <verifiedAt>“. Bei `ok: false` nenn `brokenAtSeq` und `reason` und empfiehl, das mit dem Betreiber der Installation zu klären.
8. **Export, nur auf Wunsch.** Frag, ob Du das Kontroll-PDF holen sollst. Dann `postExportsInspectionPdf` mit `from`, `to` und bei Bedarf `includeAllergens`, `includeConcept`, `siteId`. Das PDF kommt als Datei zurück; speichere es, wo die Person es will, und nenn den Pfad.

## Antwort

Eine Liste „Vor dem Besuch erledigen“, das Wichtigste zuerst, je Punkt: was fehlt, seit wann, was die Person tun kann (zum Beispiel Belehrung durchführen und im Team-Bereich eintragen, offene Abweichung mit Nachkontrolle schließen). Danach eine Zeile zur Kette und, falls erstellt, der Pfad zum PDF.

## Regeln

- Versäumtes bleibt versäumt. Schlag nie vor, Lücken nachträglich zu füllen. Sag, dass das Protokoll Lücken ehrlich zeigt und eine Begründung (Ruhetag, Gerät außer Betrieb) im Gespräch mit der Kontrolle hilft.
- Sag nie, der Betrieb werde die Kontrolle „bestehen“ oder sei „vollständig dokumentiert“. Du beschreibst, was im System steht.
- „Rechnerisch stimmig“ heißt nur: die gespeicherten Einträge passen zu ihren Prüfsummen. Es sagt nichts darüber, ob richtig gemessen wurde.
- Ein Prüf-Link für die Kontrolle wird im Browser erzeugt, nicht von Dir.
- Grenzwerte und Vorlagen sind Voreinstellungen mit Quelle, keine Rechtsberatung; die Verantwortung bleibt beim Betrieb.
