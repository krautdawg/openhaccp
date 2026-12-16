## Why

Owners read the record at home or in the office after closing, often on a device set to dark. The app, the sign-in pages and the landing page only had a light theme.

## What Changes

- Every colour token in `src/web/styles/tokens.css` has a light and a dark value (`light-dark()`). The system decides; `data-theme="light|dark"` on `<html>` overrides it.
- Settings, Organisation: "Darstellung" with System, Hell, Dunkel, stored on the device.
- `theme-color` follows the theme; landing screenshots exist in both themes.
- Signature field and QR code stay dark on white. Prints, PDFs and e-mails stay light.

No API, permission, audit event or personal data changes.

## Capabilities

### Modified Capabilities
- `platform`: light and dark theme.

## Impact

`tokens.css`, `app.css`, `landing.css`, `index.html`, `lib/theme.ts`, the organisation settings, the landing HTML, `brand.ts`, `vite.config.ts`, `DESIGN.md`. No new dependency.
