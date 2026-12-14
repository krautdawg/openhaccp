## 1. Datenmodell und API

- [x] 1.1 Migration `0132_branding.sql`: `organization.portal_name`, `organization.logo_file_id`, Dateizweck `logo`
- [x] 1.2 `portalName` und `hasLogo` in der Vereins-DTO, `portalName` im PATCH
- [x] 1.3 `POST`/`DELETE /organization/logo` mit Prüfung der Bytes, Metadaten-Entfernung und Audit
- [x] 1.4 `GET /public/branding` und `GET /public/logo` (auch vor der Einrichtung)
- [x] 1.5 Upload-Allowlist, Demo-Sperre, MCP-Ausschluss, Audit-Bezeichnungen, OAuth `resource_name`

## 2. Oberfläche

- [x] 2.1 Portalname und Logo im Abschnitt „Verein“ der Einstellungen
- [x] 2.2 Logo, Portalname und Vereinsfarben auf Anmeldeseiten, im Portal-Kopf, in der KI-Zustimmung und im Fenstertitel

## 3. Tests

- [x] 3.1 `tests/branding.test.ts`: leere Datenbank, Upload, Ablehnung von SVG, Auslieferung ohne Metadaten, Austausch, Bereinigung, Löschen, Audit, OAuth-Name
