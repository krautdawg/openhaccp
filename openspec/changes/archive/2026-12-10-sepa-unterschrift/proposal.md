## Why

Nach einem Online-Mitgliedsantrag bekommt das neue Mitglied das SEPA-Lastschriftmandat als PDF und muss es ausdrucken, unterschreiben und zurückbringen (Issue #167). Das ist der einzige Medienbruch im sonst digitalen Aufnahmeprozess; Mandate kommen dadurch spät oder gar nicht an.

## What Changes

- Neue Vereinseinstellung **Unterschrift im Online-Antrag** (`organization.mandate_signature`: `off` | `optional` | `required`, Standard `off`) unter Einstellungen → Aufnahme, neben „Online-Mandate".
- Ist sie nicht `off` und wählt die antragstellende Person die Lastschrift, zeigt das öffentliche Formular ein Unterschriftenfeld (Canvas mit Pointer-Events: Finger, Stift oder Maus; Knopf „Löschen"; zugängliche Beschriftung; Hinweis für Tastaturnutzende). Bei `required` lehnen Browser und Server einen Antrag ohne Unterschrift ab.
- Die Unterschrift geht als PNG-Data-URL an den Server. Der Server prüft sie an der Vertrauensgrenze: `image/png`, echte PNG-Signatur, RGBA mit 8 Bit, höchstens 200 KB, nicht leer. Er speichert sie als Datei (Zweck `signature`, in keiner Dokumentenliste) mit Zeitstempel und Client-IP am Antrag.
- Beim Annehmen entsteht ein unterschriebenes Mandats-PDF (vollständiger Mandatstext, Mandatsreferenz, Gläubiger-ID, Datum, eingebettete Unterschrift, Zeitstempel, IP). Es liegt beim Mitglied unter Dateien und ist über `sepa_mandate.signature_file_id` mit dem Mandat verbunden. Ein so unterschriebenes Mandat ist sofort aktiv. Das PDF ist unveränderlich: keine neue Fassung, kein Umbenennen, kein Löschen über die API; die Verknüpfung lässt die Datenbank nicht umhängen.
- Bei `off` und ohne Unterschrift bei `optional` bleibt der bisherige Weg (PDF mit Unterschriftszeile, Mandat wartet auf die Unterschrift).
- Doku: Eine gezeichnete Unterschrift ist eine einfache elektronische Signatur; der Verein klärt mit seiner Bank, ob sie das akzeptiert (EPC-Regelwerk, Widerspruch bis 13 Monate).

## Non-goals

- QR-Code-Übergabe vom PC aufs Handy (Vorschlag aus dem Issue): Eine Mausunterschrift funktioniert am PC. Mögliche Folgearbeit.
- Fortgeschrittene oder qualifizierte elektronische Signatur.

## Capabilities

### Modified Capabilities

- `sepa`: Mandate können im Online-Antrag digital unterschrieben werden.

## Impact

Migration `0122_mandate_signature.sql`: Spalte `organization.mandate_signature`, Dateizweck `signature`, Spalten `application.signature_file_id`, `signed_at`, `signature_ip`, `sepa_mandate.signature_file_id`, Trigger gegen das Umhängen der Unterschrift. API: `publicForm.signature`, `submission.signature`, `organization.mandateSignature`, `applicationDto.signedAt`. Die Bereinigung abgelehnter Anträge löscht auch die Unterschrift.
