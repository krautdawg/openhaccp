## Why

Wunsch #191: Wer beim Anlegen eines Kontos die falsche Art oder Nummer wählt, kann das Konto bisher nur stilllegen und neu anlegen. Nur der Name ließ sich ändern. Solange auf ein Konto nichts gebucht ist, gibt es keinen Grund dafür.

## What Changes

- `PATCH /api/v1/ledger/accounts/:id` nimmt zusätzlich `number` und `kind` an.
- Die Nummer lässt sich ändern, solange das Konto keine Buchungen hat.
- Die Art lässt sich ändern, solange das Konto keine Buchungen hat und nirgends eingetragen ist (Buchungseinstellungen, Bankkonto, Steuersatz, Beleg, Bankregel, Haushalt, Beitragsplan, Artikel, Rechnungsposition). Dort erwartet OpenVerein eine bestimmte Art. Steuer- und Transitkonten behalten ihre Art.
- Sonst antwortet die API mit 409 und sagt, warum.
- Im Kontenplan lassen sich Nummer und Art unbenutzter Konten direkt in der Tabelle ändern.
- Eigene Konto-Arten kommen nicht: Die Art steuert Kassenbestand, Geldtransit, Steuer und EÜR.

## Capabilities

### Modified Capabilities
- `bookkeeping`: Kontenplan (unbenutzte Konten bearbeiten).

## Impact

- `src/shared/ledger.ts`, `src/server/routes/ledger.ts`, `src/web/pages/Ledger.tsx`
- `tests/ledger.test.ts`
- `src/server/http/problem.ts` (Meldung bei doppelter Kontonummer)
- Handbuch Kasse
