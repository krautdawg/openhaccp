## 1. Dunning mail per level

- [x] 1.1 `POST /invoices/send-mail` (dunning): count only deliveries created after the newest dunning event as already sent
- [x] 1.2 Result line names the level ("(diese Mahnstufe)")
- [x] 1.3 Test: level 1 once, level 2 goes out after applying it, invoice mail unaffected

## 2. UI

- [x] 2.1 Mahnvorschlag "Anwenden": show server refusal
- [x] 2.2 Invoice sheet: "Stornieren" only where the server allows it

## 3. Docs

- [x] 3.1 docs/handbuch-kasse.md: dunning per level, Stornieren condition
