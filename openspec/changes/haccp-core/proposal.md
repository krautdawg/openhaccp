## Why

Kleine Lebensmittelbetriebe müssen ihre HACCP-Eigenkontrollen dokumentieren (VO (EG) 852/2004 Art. 5, LMHV § 4, IfSG § 43, Tier-LMHV § 7 und § 20a, LMIDV § 4), tun das heute aber auf Papier oder in geschlossenen Abo-Apps. OpenHACCP macht aus dem Chassis eine quelloffene App, mit der das Personal Kontrollen am Telefon oder am Wandtablet in Sekunden erfasst und die Inhaber:in der Lebensmittelkontrolle ein lückenloses, manipulationssicheres PDF übergibt.

## What Changes

- Eine generische Prüf-Engine: Geräte und Messstellen, Prüfvorlagen mit unveränderlichen Versionen, Grenzwertprofile mit Rechtsgrundlage und Quelle, Zeitpläne, materialisierte Fälligkeiten, Ruhetage.
- Erfassung „Heute“ mit Kacheln je Fälligkeit, Erfassung aller Feldtypen, Erfassung bei Bedarf (Wareneingang, Garcharge), Stationsmodus mit Namen und 4-stelliger PIN.
- Nur fortschreibbares Protokoll: Einträge mit Gerätezeit und Serverzeit, Kennzeichen „nachgetragen“, Korrekturen als neue Einträge, Hash-Kette je Organisation mit Prüfendpunkt.
- Abweichungen entstehen automatisch, verlangen eine Sofortmaßnahme, können eine Nachkontrolle anfordern und werden von Küchenleitung oder Inhaber:in abgeschlossen.
- Team: Personen werden zu Mitarbeitenden erweitert (Küchenrolle, PIN, aktiv, Sprache); Nachweise IfSG-Bescheinigung, IfSG-Belehrung, LMHV-Schulung mit Fälligkeiten.
- Lieferantenliste, Allergenkennzeichnung nach LMIV Anhang II je Gericht (versioniert, PDF-Mappe), strukturiertes und versioniertes HACCP-Konzept mit Startvorlage und PDF.
- Export für die Kontrolle: PDF über einen Zeitraum, CSV, befristeter Nur-Lese-Link für Prüfer:innen.
- Vorlagenpakete für sieben Betriebsarten als TypeScript-Daten, frisch aus Gesetz und BfR-Merkblatt formuliert, und ein Einrichtungsassistent; Demo-Daten für die öffentliche Demo.
- Rollen Inhaber:in, Küchenleitung, Mitarbeiter:in, Station, Prüfer:in; neue Module `checks`, `plan`, `deviations`, `staff`, `allergens`, `suppliers`, `haccp`.
- **BREAKING** Die eingebauten Rollen heißen um (Admin → Inhaber:in, Mitarbeit → Mitarbeiter:in, Lesezugriff → Prüfer:in); die Schlüssel `admin`, `staff`, `reader` bleiben.
- **BREAKING** Navigation: Heute ersetzt die Übersicht unter `/`; Kommunikation, Aufgaben und Personen verlassen die Navigation (der Code bleibt, Team ersetzt Personen).

Nicht in dieser Änderung, sondern als nächste Änderung `haccp-field` vorgesehen: Offline-Erfassung als PWA mit Sync-Warteschlange, Erfassungsmasken in weiteren Sprachen, E-Mail-Erinnerungen und Tagesbericht, Sensoranbindung, mehrere Standorte je Organisation, zugelassene Betriebe nach VO (EG) 853/2004. Zusatzstoffkennzeichnung ist ganz ausgeschlossen.

## Capabilities

### New Capabilities

- `check-templates`: Prüfvorlagen, unveränderliche Versionen, Feldtypen, Regel „höchste Dauer“, Rechtsgrundlage je Vorlage.
- `equipment`: Geräte und Messstellen, Grenzwertprofile mit Quelle, Überschreibung je Gerät.
- `check-schedule`: Zeitpläne, Fälligkeiten, Ruhetage, versäumte und übersprungene Fälligkeiten.
- `check-capture`: Heute-Ansicht, Erfassung aller Feldtypen, Erfassung bei Bedarf, Fotos und Unterschrift.
- `station-mode`: geteilte Geräte, Auswahl der Person, PIN mit Sperre.
- `check-record`: Protokoll, nur fortschreibbar, Korrekturen, Hash-Kette, „nachgetragen“, Lückenansicht.
- `deviations`: Abweichung, Sofortmaßnahme, Nachkontrolle, Abschluss.
- `staff-records`: Mitarbeitende, IfSG- und LMHV-Nachweise, Fälligkeiten, Löschung mit Initialen.
- `suppliers`: Lieferantenliste für den Wareneingang.
- `allergens`: Allergenblatt je Gericht nach LMIV Anhang II, Versionen, PDF-Mappe.
- `haccp-concept`: HACCP-Konzept mit Schritten, Gefahren, PRP/CCP, Versionen, PDF.
- `inspector-export`: Kontroll-PDF, CSV, befristeter Prüf-Link.
- `onboarding-packs`: Vorlagenpakete je Betriebsart, Einrichtungsassistent, Demo-Daten.
- `haccp-navigation-roles`: Rollen, Modulrechte, Navigation für Telefon und breite Bildschirme.

### Modified Capabilities

- `roles-and-audit`: Die eingebauten Rollen und die Modulliste ändern sich.
- `platform`: Navigation, untere Leiste und Startseite folgen dem HACCP-Alltag statt der Verwaltung.

## Impact

- **Modulrechte**: neue Module `checks`, `plan`, `deviations`, `staff`, `allergens`, `suppliers`, `haccp`; `exports` erhält die Kontroll-Exporte. Eingebaute Rollen `admin` (Inhaber:in), `kitchen_lead` (Küchenleitung), `staff` (Mitarbeiter:in), `station` (Station), `reader` (Prüfer:in).
- **Audit-Ereignisse** (in derselben Transaktion wie der Schreibvorgang): `equipment.created|updated|archived`, `limit_profile.changed`, `template.created|updated|archived|version_created`, `closed_day.created|deleted`, `check.recorded`, `check.corrected`, `due.skipped`, `deviation.created|updated|follow_up|closed`, `staff.updated|pin_set|pin_locked|pin_reset`, `staff_record.created|updated`, `supplier.created|updated|archived`, `dish.created|updated|version_created`, `haccp_concept.draft_saved|released`, `export.inspector_pdf`, `export.csv`, `inspector_link.created|revoked|used`, `pack.installed`, `haccp_settings.updated`. Webhook-Themen `check` und `deviation` kommen hinzu.
- **DSGVO**: Neue personenbezogene Daten sind Name, Initialen, Küchenrolle, PIN-Hash und bevorzugte Sprache am Personendatensatz, die Nachweise (`staff_record` mit Bescheinigungen als Dateien), die ausführende Person je Eintrag (`check_entry`), Unterschriften und Fotos in Einträgen sowie die Verknüpfung Zugang ↔ Person. Der Art.-15-Export (`ART15_TABLES`, `src/server/routes/privacy.ts`) enthält `staff_record`, `check_entry` (als ausführende Person) und den verknüpften Zugang (`app_user.person_id`: Name, E-Mail, Rollen). Die Anonymisierung (`src/server/gdpr/service.ts`) löscht Nachweise und deren Dateien, löscht PIN-Hash und Sprache, ersetzt den Namen durch „Anonymisiert“ und behält die Initialen; Einträge bleiben wegen der Aufzeichnungspflicht (VO (EG) 852/2004 Art. 5 Abs. 4) unverändert und zeigen danach nur die Initialen. Lieferanten sind Firmen; ein dort eingetragener Ansprechpartner ist kein `person`-Datensatz und wird beim Archivieren des Lieferanten nicht gelöscht (offene Frage in design.md).
- **Code**: sechs neue Migrationen `0002`–`0007`, `src/server/haccp/` (Engine), `src/server/packs/`, `src/server/routes/haccp/`, `src/shared/haccp/`, `src/web/pages/haccp/`, `src/server/pdf/table.ts`; Änderungen an `policy.ts`, `access.ts`, `db.ts`, `app.ts`, `index.ts`, `nav.ts`, `App.tsx`, `Shell.tsx`, `privacy.ts`, `gdpr/service.ts`, `demo/seed.ts`.
- **Abhängigkeiten**: keine neuen; PDF über pdfkit, Hashes über `node:crypto`, PIN-Hash über die vorhandene Argon2-Funktion.
