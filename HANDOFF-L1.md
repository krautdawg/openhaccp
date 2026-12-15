# Hand-off L1: landing page

Lane L1 of suite-landing-mcp-english. Finished tasks: 2.1, 2.2, 2.3, 2.4.

## Requests for the integrator

1. **`e2e/61-landing-lang.spec.ts` line 11** (F0 spec): the page now repeats the primary action, so `getByRole('link', { name: 'Demo öffnen' })` matches two links and fails in strict mode. Change it to `page.getByRole('link', { name: 'Demo öffnen' }).first().click();`.
2. **`/robots.txt` and `/sitemap.xml` at the root** (`src/server/landing.ts`, F0): serve the two files from `config.landingDir` with `%ORIGIN%` replaced by the request origin (`${req.protocol}://${req.host}`), `text/plain` and `application/xml`. With `ALLOW_INDEXING=false` answer robots.txt as `User-agent: *\nDisallow: /` and 404 for the sitemap. Suggested test in `tests/robots.test.ts`: with indexing on, `/robots.txt` contains `Allow: /$` and `Sitemap: http://localhost:80/sitemap.xml` (or the inject host), `/sitemap.xml` has one `<loc>`. Until then they are reachable only as `/landing/robots.txt` and `/landing/sitemap.xml`.
3. **Live environment (Coolify, not the repo):** set `CONTACT_URL` to `mailto:` plus the contact address published in the Impressum of saas-killer.com, **without a query string**: the page appends `?subject=…&body=…` itself. With the default (GitHub issues) the link still works, the extra parameters are ignored.
4. **Indexing:** the page is written for search; switch `ALLOW_INDEXING=true` on the live instance when the owner wants it found.
5. **Optional after L3/L4 merge:** the screenshots show the German interface (the English page says so). Retake `src/landing/img/heute.webp` and `abweichung.webp` from the English UI if wanted; the capture recipe is in the campaign notes (not in this repo).

## What is in the lane

- `src/landing/de.html`, `en.html`: complete static pages, no JavaScript, canonical per host, hreflang, Open Graph, FAQ JSON-LD, `%CONTACT_URL%` mail link with prefilled subject and body, footer links to Impressum and Datenschutz of saas-killer.com (`/de/…`, `/en/…`).
- `src/landing/landing.css`: tokens only; defines `--perf-mask` locally (it lives in app.css, which the landing page does not load).
- `src/landing/img/`: real demo screens as WebP (39 to 64 KB), `og.png` (1200 × 630); `src/landing/beispiel-kontroll-pdf.pdf`: inspection PDF from the demo (DEMO watermark, invented data).
- `src/landing/robots.txt`, `sitemap.xml` (see request 2).
- `tests/landing.test.ts`, `e2e/80-landing.spec.ts`.

No new dependency. Simplest choices: one OG image (German text) for both languages; the hosted prices follow `research/openhaccp/pricing-and-offer.md` (49 € / 89 €, + 25 € per further site, net, planned, dated 15 December 2026).
