## Why

The persona run of 4 December 2026 found four portal problems and the worst-rated portal flow (FIN-21, audit R12c):

- The invoice PDF answered 500 once. It could not be reproduced on the current code: every invoice of the demo renders. The 500s of that run line up with the repository being moved under the running server (the fonts are resolved to absolute paths at start-up, see finding H4). A regression test now covers the portal route.
- After "Zu viele Anfragen" on the sign-in code a member waited 550 seconds, and the message said "einen Moment".
- The link "Mitgliedsbescheinigung" forced a download. On phones and in the installed portal a download gives no visible feedback, so the link seemed to do nothing.
- In the public demo every receipt upload answered 403, so no expense claim could be finished.
- The expense form put the receipt last, asked for an IBAN every time without saying why, and gave little feedback after "Einreichen".

## What Changes

- Requesting a sign-in code is limited to 10 requests per IP and minute (was 10 per 10 minutes). The per-address limits and the limits on code verification stay as they are. Every 429 says how long to wait, in seconds or minutes.
- The portal membership certificate opens in the browser's PDF viewer (new tab, `inline`), like invoices.
- In demo mode the portal receipt upload is accepted (same type and size checks), but the bytes are not stored: the server stores a generated stand-in PDF ("Musterbeleg") instead. The portal says so next to the receipt field. All other uploads stay locked in the demo.
- Expense claim redesign: receipt first with "Foto aufnehmen" (camera on phones) and "Datei wählen"; then Wofür, Betrag laut Beleg, Bezahlt am (today by default); payout to the account of the member's own SEPA mandate (masked) or another account; the button repeats the amount; one line says what happens next and who sees bank data; after submitting a confirmation; "Deine Auslagen" lists earlier claims with status, the rejection reason and "Neu einreichen".
- API: `POST /portal/expenses` accepts `payout: "mandate"` instead of `accountHolder` and `iban`; the server copies holder and IBAN from the member's current mandate. `GET /portal/me` returns the mandate's account holder.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `member-portal`: expense claims (receipt first, payout to the mandate account, confirmation and list).
- `platform`: public demo safety (portal receipts allowed as a stand-in).
- `auth`: rate limiting says how long to wait; code requests use a one-minute window.
- `members`: membership certificate opens in the browser.

## Impact

- `src/server/app.ts` (rate-limit message, demo lock), `src/server/routes/portal.ts`, `src/shared/expenses.ts`, `src/web/portal/Portal.tsx`, `src/web/styles/app.css` (block at the end).
- No migration: the payout account is read from the existing `sepa_mandate` row.
- Tests: `tests/portal.test.ts`, `tests/demo.test.ts`, `tests/auth.test.ts`; e2e `27-expenses.spec.ts`.
