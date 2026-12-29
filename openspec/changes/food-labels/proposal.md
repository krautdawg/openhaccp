## Why

Betriebe, die OpenHACCP nutzen, verkaufen oft auch vorverpackte Ware: Brot, Gebäck, Aufstriche, Feinkost. Dafür brauchen sie ein Etikett mit Zutatenverzeichnis, Allergenen, Mengenangaben, Nettofüllmenge und meist einer Nährwertdeklaration (VO (EU) 1169/2011, LMIV). Seit Dezember 2025 ist der Bundeslebensmittelschlüssel (BLS 4.0) offen nutzbar. Tim hat am 29.12.2026 entschieden, das Thema (C12 der Nischenliste) als Modul in OpenHACCP zu bauen und nicht als eigene App. Recherche: `~/Desktop/SaaSKiller/research/openetikett/` (nicht Teil des Repos).

Bedarf und Zahlungsbereitschaft sind nicht durch Gespräche mit Betrieben belegt.

## What Changes

- **Zutaten** mit Nährwerten aus BLS 4.0 oder aus einem Lieferantenblatt, Bezeichnung für das Etikett, Unterzutaten und bestätigten Allergenen; jede Änderung ist eine neue, unveränderliche Fassung.
- **Rezepte** in Gramm mit Fertiggewicht; Nährwerte je 100 g, Zutatenreihenfolge und Mengenangaben werden berechnet. Der Rechenweg ist sichtbar.
- **Etiketten**: Pflichtangaben, Prüfliste mit Sperren und Hinweisen, Freigabe durch eine Person als unveränderliche Fassung, PDF in Etikettgröße oder auf A4, Text für den Onlineshop, Rechenblatt als PDF.
- **Veraltete Etiketten**: Ändert sich eine Zutat oder ein Rezept, nennt das System jedes freigegebene Etikett, das nicht mehr dazu passt.
- **Abgleich mit dem Allergenblatt**: Ein Rezept kann mit einem Gericht verknüpft sein; Unterschiede bei den 14 Gruppen werden gezeigt.
- Seite „Datenquellen“ mit Nennung des Max Rubner-Instituts und der Lizenz CC BY 4.0.

Nicht in dieser Änderung:

- Produkte mit eigenem Kennzeichnungsrecht: Fleisch und Wurst, Milch, Käse, Butter, Fisch, Eier, Saft, Getränke aller Art, Kakao- und Schokoladenerzeugnisse, Kaffee, Zuckerarten, Mineralwasser, Nahrungsergänzung, Säuglings- und Spezialnahrung, Speiseeis, Feinkostsoßen, Senf und weitere Waren, deren Füllmenge nicht in Gramm anzugeben ist (FPackV § 20), Ware in Aufgussflüssigkeit (sie braucht ein Abtropfgewicht), Erzeugnisse mit Vitaminzusatz, neuartige oder gentechnisch veränderte Lebensmittel. Sie sind gesperrt; als Zutat bleiben sie erlaubt.
- Abtropfgewicht, Rezept in Rezept (eigene Vorprodukte werden als Einzelzutaten eingetragen), Angaben je 100 ml und Füllmengen nach Volumen, CSV- und Excel-Import, freier Layout-Editor, Druckertreiber, Barcode, e-Zeichen, Bio-Logo, Nutri-Score, Nährwert- und Gesundheitswerbung, Kalkulation, Chargenverwaltung, Lebensmittel mit Erythrit oder Salatrims, KI-Auslesen.
- Etiketten für lose Ware: dafür bleibt das Allergenblatt.

## Capabilities

### New Capabilities

- `food-labels`: Zutaten, Rezepte, Berechnung, Etikett, Freigabe, Druck und Erkennung veralteter Etiketten.

### Modified Capabilities

Keine. `allergens` bleibt unverändert; der Abgleich liest nur.

## Impact

- **Modulrecht**: neues Modul `labels`. Inhaber:in und Küchenleitung schreiben, Prüfer:in liest, Mitarbeiter:in und Station haben keinen Zugriff, weil Rezepte Geschäftsgeheimnisse sind. Bestehende eigene Rollen erhalten keinen Zugriff. Der Gesamtexport enthält Rezepte; ihn startet wie bisher nur die Inhaberin oder der Inhaber mit zweitem Faktor.
- **Audit-Ereignisse** (in derselben Transaktion): `label_ingredient.created|version_created|archived`, `label_recipe.created|version_created|updated|archived`, `food_label.created|updated|released|withdrawn|archived|printed`. Mengen und Rezepturen stehen nicht im Audit-Diff. Webhook-Thema `food_label`.
- **DSGVO**: keine neuen Daten über Personen der Tabelle `person`. Name des freigebenden Zugangs und Betriebsanschrift stehen im unveränderlichen Freigabestand (Aufzeichnung des Betriebs, wie `dish_version.responsible`). Art.-15-Export und Anonymisierung bleiben unverändert; die Begründung kommt in `NO_PERSON_REFERENCE` in `routes/privacy.ts`.
- **Code**: Migration `0018_food_labels.sql`, `src/shared/labels/`, `src/server/labels/` mit BLS-Datei und eigener Lizenzdatei, `src/server/routes/haccp/labels.ts`, `src/server/pdf/{food-label,label-calculation}.ts`, `src/web/pages/haccp/labels/`. Keine neue Abhängigkeit.
- **Gehostete Ausgabe**: nichts Eigenes; sie erhält das Modul beim nächsten Merge. Kein neuer Preis.
