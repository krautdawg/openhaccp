## 1. Server

- [x] 1.1 Migration 0136: table `sepa_prenotification`, message kind `prenotifications`, template key `prenotification`
- [x] 1.2 Readiness and run checks accept a sent notice for the active mandate; refuse a date before the announced one
- [x] 1.3 API `POST /prenotifications/send` and `POST /prenotifications/letters.pdf`; audit `invoice.prenotified`
- [x] 1.4 Mail worker fills the notice placeholders; system template "Vorabankündigung"; PDF letter

## 2. Web

- [x] 2.1 Bank → Lastschriften: "Vorabankündigung nachholen" for the affected invoices (e-mail, PDF, print list); default date honours the announced date

## 3. Tests and docs

- [x] 3.1 API tests: mandate after invoice, mail sent vs queued, letter, lead time, mandate change, amount, print list
- [x] 3.2 Handbuch Kasse
