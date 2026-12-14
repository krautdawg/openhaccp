## Why

Viele Vereine nehmen Beiträge und Rechnungen auch über PayPal an. Mitglieder sehen offene Rechnungen bereits im Portal, können sie dort aber nur per Überweisung (GiroCode) bezahlen. Der KI Klub Werder e.V. betreibt dafür heute einen eigenen Mitgliederbereich mit PayPal-Checkout; dessen erprobte Logik zieht hier ein, damit der Verein auf OpenVerein umsteigen kann.

## What Changes

- Vereinseinstellung „PayPal“ (nur Admins, mit Bestätigung durch den zweiten Faktor): Sandbox oder Live, Client-ID, Secret (verschlüsselt gespeichert, nie zurückgegeben, nicht im Komplettexport), Webhook-ID. Beim Einschalten prüft der Server Client-ID und Secret bei PayPal.
- Portal: Knopf „Mit PayPal bezahlen“ bei offenen Rechnungen, die nicht per Lastschrift eingezogen werden. Weiterleitung zu PayPal ohne Fremdskript; nach der Rückkehr schließt der Server die Zahlung ab. Der Betrag ist immer der offene Betrag, festgelegt vom Server.
- Abschluss in drei Schritten: Rechnung beanspruchen (Advisory-Lock und eindeutiger Index „ein laufender Capture je Rechnung“), PayPal aufrufen (idempotent über `PayPal-Request-Id`), dann buchen oder nur bei eindeutigem Nein freigeben. Ein unklarer Ausgang hält den Anspruch; ein stündlicher Nachcheck klärt ihn.
- Signierter Webhook `POST /api/v1/public/paypal/webhook` als Rückfallweg. Unbekannte `custom_id` (andere Apps auf demselben PayPal-Konto) werden still quittiert.
- Gebucht wird als Zahlung mit der neuen Art `paypal`, am heutigen Tag des Vereins, auf das neue Geldkonto „PayPal“ der Buchhaltungs-Einstellungen (sonst das Standard-Bankkonto). Die Kasse kann `paypal` auch von Hand erfassen.
- Kommt Geld für eine inzwischen bezahlte, stornierte oder im Einzug steckende Rechnung, wird die Zahlung ohne Zuordnung als bezahlt markiert und protokolliert, damit die Kasse erstattet.

Nicht enthalten: PayPal-Gebühren und der Abgleich der Auszahlung aufs Bankkonto (bucht die Kasse von Hand), Rückerstattung über die API, Zahlungen über Agenten-Tokens.

## Capabilities

### Modified Capabilities
- `member-portal`: offene Rechnungen mit PayPal bezahlen.

## Impact

Migration `0130_paypal.sql` (Spalten an `organization` und `ledger_setting`, Zahlungsart `paypal`, Tabelle `paypal_payment`). Neu: `src/server/payments/`, `src/server/routes/paypal.ts`, `src/web/pages/settings/PaypalSettings.tsx`. Geändert: Portal-Routen und -Seite, Zahlungserfassung, Buchung der Zahlungen, Buchhaltungs-Einstellungen, Komplettexport, MCP-Ausschlüsse, Demo-Sperre. Keine neue Abhängigkeit.
