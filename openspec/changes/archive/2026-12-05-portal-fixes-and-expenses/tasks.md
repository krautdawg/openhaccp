## 1. Bugs from the persona run

- [x] 1.1 Invoice PDF: reproduce on the demo (all invoices), add a portal regression test
- [x] 1.2 Sign-in code: one-minute window for code requests; 429 says the wait in seconds or minutes; test
- [x] 1.3 Certificate opens inline in a new tab; test for the header
- [x] 1.4 Demo: portal receipt upload stores a stand-in PDF; other uploads stay locked; test

## 2. Expense claim redesign (FIN-21, R12c)

- [x] 2.1 API: `payout: "mandate"` copies holder and IBAN from the member's mandate; `GET /portal/me` returns the holder; tests (mandate, no mandate, other member's mandate)
- [x] 2.2 Portal form: receipt first (camera, file), payout cards, amount on the button, next-step line, confirmation, list with status and "Neu einreichen"
- [x] 2.3 e2e `27-expenses.spec.ts` updated
- [x] 2.4 design-polish-check at 390/768/1280
