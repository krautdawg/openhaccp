## Why

Ein Verein, der OpenVerein selbst betreibt, will seinen Mitgliedern nicht „OpenVerein“ zeigen, sondern seinen eigenen Namen für den Mitgliederbereich (zum Beispiel „Klubraum“) und sein Logo. Die Vereinsfarben gibt es schon (`brand-colors`), aber nur in der Verwaltung; die Anmeldeseiten, das Portal und die Zustimmung für KI-Clients sehen weiter wie OpenVerein aus.

## What Changes

- Neue Vereinseinstellungen im Abschnitt „Verein“: **Portalname** (optional, bis 60 Zeichen) und **Logo** (PNG, JPG oder WebP, höchstens 2 MB; kein SVG).
- `POST /organization/logo` (rohe Bytes) und `DELETE /organization/logo`, mit `settings:write`, Audit in derselben Transaktion (`organization.logo_set`, `organization.logo_deleted`). Das Logo ist eine `file`-Zeile mit dem neuen Zweck `logo` und hängt an `organization.logo_file_id`, damit die Datei-Bereinigung die Bytes behält. Kamera-Metadaten werden wie beim Profilfoto entfernt; ein ersetztes Logo wird gelöscht, außer es liegt unter Löschsperre.
- `GET /public/branding` (Name, Portalname, Farben, Logo-Adresse) und `GET /public/logo?v=<hash>` ohne Anmeldung, weil die Anmeldeseiten sie vor dem Login brauchen. `/public/branding` antwortet auch vor der Einrichtung (alles leer). Das Logo kommt mit `nosniff` und `Content-Security-Policy: default-src 'none'`; eine alte oder unvollständige Versionsadresse liefert 404 statt des neuen Bilds, damit nichts Falsches dauerhaft im Cache landet. Das Entfernen ohne Logo ändert nichts (keine neue Version, kein Audit).
- Anmeldeseiten, Portal-Kopf, Fenstertitel und die Zustimmung für KI-Clients zeigen Logo und Portalname (ohne Portalname: auf Anmeldeseiten und im Portal der Vereinsname, im Fenstertitel und in den OAuth-Metadaten „OpenVerein“). Das Portal und die Seiten vor dem Login übernehmen die Vereinsfarben. Die OAuth-Metadaten nennen den Portalnamen als `resource_name`.
- Die Upload-Route ist in der Demo gesperrt und kein MCP-Werkzeug.

Nicht enthalten: Favicon, Web-Manifest, PDFs, Mails.

## Capabilities

### Modified Capabilities
- `member-portal`: Portalname, Logo und Vereinsfarben auf Anmeldeseiten und im Portal.

## Impact

Migration `0132_branding.sql`; `src/server/routes/organization.ts`, `src/server/agents/oauth.ts`, `src/server/agents/mcp.ts`, `src/server/app.ts`, `src/server/files/store.ts`; Web: `lib/branding.ts`, `AuthLayout`, `Portal`, `ConnectAgent`, `useTitle`, `ClubSettings`. Test `tests/branding.test.ts`.
