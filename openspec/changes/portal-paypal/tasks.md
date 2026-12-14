## 1. Datenmodell

- [x] 1.1 Migration `0130_paypal.sql`: PayPal-Zugang am Verein, Geldkonto `paypal_account_id`, Zahlungsart `paypal`, Tabelle `paypal_payment` mit eindeutigem Index für laufende Captures

## 2. Server

- [x] 2.1 PayPal-Client (`src/server/payments/paypal.ts`) und Entscheidungsregeln (`paypalRules.ts`), portiert aus dem Klubraum des KI Klub Werder
- [x] 2.2 Beanspruchen, Abschließen, Buchen, Freigeben (`src/server/payments/service.ts`); Zahlungserfassung in `insertAllocation` gemeinsam mit der Kasse
- [x] 2.3 Einstellungen `GET/PUT /settings/paypal`, Webhook `POST /public/paypal/webhook` mit Roh-Body
- [x] 2.4 Portal: `POST /portal/invoices/:id/paypal`, `POST /portal/paypal/:paymentId/capture`, Kennzeichen `paypal` in `GET /portal/invoices`
- [x] 2.5 Stündlicher Nachcheck unklarer Captures; Buchung auf das PayPal-Geldkonto; Secret aus dem Komplettexport; MCP-Ausschlüsse; Demo-Sperre

## 3. Oberfläche

- [x] 3.1 Portal: „Mit PayPal bezahlen“, Rückkehr mit `?zahlung=` und `?abgebrochen=1`
- [x] 3.2 Einstellungen → Verein: Abschnitt „PayPal“; Buchhaltung → Einstellungen: Geldkonto „PayPal“; Zahlungsart PayPal in der Rechnung

## 4. Tests

- [x] 4.1 `tests/paypalRules.test.ts` (Regeln) und `tests/paypal.test.ts` gegen einen lokalen PayPal-Ersatz: bezahlt, abgelehnt, unklar mit Nachcheck, falscher Betrag, doppelter Webhook, falsche Signatur, fremder Verein, Rechnung inzwischen bezahlt
- [x] 4.2 Komplettexport ohne PayPal-Secret (`tests/multitenant.test.ts`)
