## Why

`haccp-core` deckt die Pflichtaufzeichnungen ab, verlangt aber dauerhaftes WLAN, deutschsprachiges Personal und eine Inhaber:in, die selbst nachsieht, was offen ist. Der Funktionsvergleich mit DIE HACCP APP, CheckTouch und flowtify (`openhaccp-research/feature-gap.md`) und das Dossier zeigen, was ein kleiner Betrieb danach vermisst: Erfassung ohne Netz, Erfassungsmasken in der Sprache des Personals, Erinnerungen und Eskalation per E-Mail, Bereiche und Standorte, Vorfälle außerhalb des Plans, freie Checklisten mit Begehung und Mängelliste, längere Zeitpläne, ein Papierformular für den Ausfall und eine herstellerneutrale Schnittstelle für Temperaturfühler. Diese Änderung schließt diese Lücken, ohne die Grundsätze von `haccp-core` aufzugeben: eine Prüf-Engine, nur fortschreibbare Einträge mit Hash-Kette, kein Rückdatieren, Grenzwerte mit Rechtsgrundlage.

## What Changes

- **Offline-Erfassung als installierbare PWA**: Service Worker für App-Hülle und Assets, Offline-Paket mit Vorlagen, Grenzwerten und Personen, Warteschlange im Gerät (IndexedDB), Sync-Endpunkt mit Belegen je Eintrag. Einträge behalten ihre Gerätezeit; die Regel „nachgetragen“ aus `haccp-core` gilt unverändert; die Gerätezeitabweichung wird gemessen und am Eintrag vermerkt; die PIN wird beim Senden geprüft; nichts wird stillschweigend verworfen.
- **Erfassungsmasken in sieben Sprachen** (de, en, tr, pl, ro, uk, ar mit Schreibrichtung rechts nach links); Sprache je Mitarbeiter:in und je Station; Texte der mitgelieferten Vorlagen übersetzt, solange die deutsche Fassung unverändert ist. Verwaltungsseiten, PDF und CSV bleiben deutsch.
- **Benachrichtigungen per E-Mail**: Sofortmeldung bei Abweichung, Erinnerung vor Fensterende, Tagesbericht zu einer Uhrzeit, Eskalation offener Abweichungen und überfälliger Mängel in zwei Stufen, ablaufende Dokumente; Einstellungen je Zugang, Abmeldelink je Art, Ausgang mit Wiederholung und Entdoppelung.
- **Messwert-Eingang für Fühler und Fremdsysteme**: Quelle je Gerät mit eigenem Token, `POST /api/v1/ingest/readings`, Messwerte nur fortschreibbar, automatische Erledigung offener Fälligkeiten bei Werten im Grenzbereich, Alarm mit Nachmessung von Hand bei anhaltender Überschreitung, Meldung bei ausbleibenden Werten.
- **Standorte und Bereiche**: mehrere Standorte je Organisation (eine Kette, ein Konto), Bereiche je Standort, Stationen an einen Standort gebunden, Filter in Heute, Protokoll und Export.
- **Arbeit an Fälligkeiten**: Verschieben um einen Tag mit Grund (nicht für Temperaturkontrollen), einmalige Fälligkeit planen, Bereich mit einem Tipp abschließen (nur reine Ja/Nein-Vorlagen), Sammelerfassung einer Runde auf einer Seite, Bemerkung an jedem Eintrag, Foto-Pflicht bei Abweichung.
- **Zeitpläne** alle n Tage sowie alle 2, 3, 6 oder 12 Monate.
- **Checklisten, Vorfälle, Begehungen**: Feldtypen Abschnitt und Hinweis, Antwort „trifft nicht zu“ mit Grund, bis 60 Felder, PDF je Eintrag; Vorfall melden als Vorlage der Engine; Begehung mit Mängelliste (Verantwortlich, Frist, Erledigung).
- **Vorlagen und Geräte kopieren.**
- **Protokoll und Export**: Temperaturverlauf je Gerät, XLSX-Export, leeres Papierformular je Vorlage und Zeitraum, Standortfilter, Kennzeichen „offline erfasst“, „Fühler“ und „Gerätezeit weicht ab“ in Liste, PDF und CSV.
- **Dokumente mit Gültigkeitsdatum** (Prüfberichte der Schädlingsbekämpfung, Wartungs- und Kalibrierscheine) und Erinnerung.
- **BREAKING (Datenbank)**: `check_entry.performed_by_person_id` wird für Einträge eines Fühlers (`via = 'sensor'`) leer; neue Einträge verwenden die kanonische Form 2 (zusätzlich Standort, Bemerkung, Erfassungsart). Alte Einträge behalten Form 1 und bleiben prüfbar.
- **BREAKING (Datenbank)**: Geräte gehören zu einem Standort; die Eindeutigkeit der Gerätenamen gilt je Standort. Bestehende Organisationen erhalten einen Standort mit ihrem Namen.

Nicht in dieser Änderung, mit Grund:

- **Sensor-Hardware und Gateways eines Herstellers** (LoRaWAN-Netzserver, Milesight, MQTT-Broker): Wartung fremder Protokolle und Geräte; der Messwert-Eingang nimmt Werte jedes Systems an, das HTTPS sprechen kann.
- **Kontenübergreifende Aufsicht für Franchise und Ketten** (Zentrale sieht fremde Organisationen): anderes Rechtemodell und Mandantengrenzen; mehrere Standorte in einer Organisation decken den Kleinbetrieb mit Filiale ab.
- **Single Sign-on über das vorhandene OIDC des Chassis hinaus** (SAML, LDAP, Azure-spezifisch): kein Bedarf im Kleinbetrieb.
- **Native Apps für iOS und Android**: die PWA deckt Kamera, Startbildschirm und Offline ab; Store-Konten und zwei Codebasen stehen in keinem Verhältnis.
- **Zugelassene Betriebe nach VO (EG) 853/2004**: eigene Pflichten (Identitätskennzeichen, Probenahme), eigene Zielgruppe.
- **Alles, was einen bezahlten Drittdienst braucht** (SMS, KI-Import und KI-Übersetzung, Push über einen kostenpflichtigen Dienst, Kartendienste). Web Push über Browser-Dienste ist kostenlos, folgt aber später (neue Abhängigkeit, iOS nur nach Installation).
- Später (benannt in `feature-gap.md`): Web Push, Etiketten für vorbereitete Speisen, Zuständige je Vorlage, wiederholbare Zeilen (Positionen im Wareneingang), bedingte Folgefragen, mehrstufige Nachkontrolle, Freigabe durch die Leitung, Aufbewahrungs-Löschlauf, QR-Aufkleber, externes Ausfüllen per Link, Vorlagen-Import und -Export, Kalenderansicht, automatischer Monatsbericht per E-Mail, Übersetzung eigener Vorlagen durch die Inhaber:in.

## Capabilities

### New Capabilities

- `offline-capture`: installierbare PWA, Offline-Paket, Warteschlange, Sync mit Belegen, Gerätezeit, PIN-Prüfung beim Senden, Konflikte und protokolliertes Verwerfen.
- `capture-languages`: Sprachkataloge, Sprache je Person und Station, rechts-nach-links, Übersetzung der Paketvorlagen, deutsche Verwaltung.
- `notifications`: Sofortmeldung, Erinnerung, Tagesbericht, Eskalation, Ablaufhinweise, Einstellungen, Ausgang.
- `sensor-ingest`: Messquellen, Token, Eingangsvertrag, Messwerte, automatische Erledigung, Alarm, Ausfallmeldung.
- `sites-areas`: Standorte, Bereiche, Stationsprofil, Standortfilter.
- `checklists`: Abschnitt, Hinweis, „trifft nicht zu“, große Vorlagen, PDF je Eintrag.
- `incidents`: Vorfall melden als Vorlage der Engine, Sicht in Abweichungen.
- `audit-findings`: Begehung, Mängelliste, Frist und Erledigung.

### Modified Capabilities

`haccp-core` ist noch nicht archiviert; seine Fähigkeiten stehen nicht in `openspec/specs/`. Die Änderungen an ihnen stehen deshalb als ADDED-Anforderungen unter demselben Namen:

- `check-schedule`: Zeitpläne alle n Tage und in Monatsabständen, Verschieben, einmalige Fälligkeit, Bereich abschließen.
- `check-capture`: Bemerkung, Foto-Pflicht bei Abweichung, Sammelerfassung.
- `check-record`: kanonische Form 2, Kennzeichen der Erfassungsart, Temperaturverlauf.
- `check-templates`: Vorlagen und Geräte kopieren.
- `inspector-export`: XLSX, Papierformular, Standortfilter, neue Kennzeichen im PDF.
- `documents` (Chassis): Gültigkeitsdatum von Dokumenten.

## Impact

- **Modulrechte**: keine neuen Module. Standorte, Bereiche, Messquellen und Organisations-Einstellungen der Benachrichtigungen unter `plan:write`; Mängel unter `deviations`; Stationsprofile unter `settings:write`; einmalige Fälligkeit und Verschieben unter `plan:write` oder `deviations:write`; eigene Benachrichtigungen darf jeder Zugang mit E-Mail einstellen; der Messwert-Eingang nutzt ein Token je Quelle statt Sitzung oder API-Schlüssel.
- **Audit-Ereignisse** (in derselben Transaktion): `site.created|updated|archived`, `area.created|updated|archived`, `station_profile.updated`, `template.copied`, `equipment.copied`, `due.created`, `due.postponed`, `due.area_completed`, `sync.discarded`, `finding.created|updated|closed`, `notification_pref.updated`, `haccp_settings.updated` (neue Felder), `sensor_source.created|updated|archived|token_rotated`, `sensor_alarm.opened|closed`, `document.validity_updated`. Webhook-Themen `finding` und `sensor` kommen hinzu.
- **DSGVO**: Neue personenbezogene Daten sind die Benachrichtigungseinstellungen und die versandten Benachrichtigungen eines Zugangs (`notification_pref`, `notification`: Zugang, Art, Betreff, Zeit; Texte nennen Personen nur mit Initialen), das Stationsprofil (Zugang ↔ Standort, keine Person), die Sync-Belege (`sync_receipt`: Gerätekennung, Zugang, Ergebnis) und die Spalte „verantwortlich“ eines Mangels als Freitext wie in `dish_version`. Der Art.-15-Export des verknüpften Zugangs enthält `notification_pref` und `notification` der letzten 90 Tage; Benachrichtigungen werden nach 90 Tagen gelöscht, Sync-Belege nach 30 Tagen. Die Anonymisierung einer Person ändert nichts Neues: Mängel und Einträge bleiben (Aufzeichnungspflicht), eine PIN im Gerät liegt nur verschlüsselt und nur bis zum Senden vor. Fühler-Einträge haben keine Person.
- **Code**: Migrationen `0008`–`0012`; Engine-Änderungen in `src/server/haccp/` (`canonical.ts`, `entries.ts`, `due.ts`, `query.ts`, neu `sensorEntries.ts`, `findings.ts`), `evaluate` wandert nach `src/shared/haccp/evaluate.ts`, damit das Gerät offline bewertet; neue Ordner `src/server/notify/`, `src/server/sensors/`, `src/web/offline/`, `src/web/i18n/`, `src/server/packs/i18n/`; neue Routen `sync.ts`, `sites.ts`, `findings.ts`, `notify.ts`, `sensors.ts`, `ingest.ts`, `manifest.ts`; `src/web/public/sw.js`.
- **Abhängigkeiten**: keine neuen. IndexedDB, Cache Storage, WebCrypto und Service Worker sind Plattform; XLSX über `src/shared/xlsx.ts` des Chassis; Mail über den vorhandenen Transport.
