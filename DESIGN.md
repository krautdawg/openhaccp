---
name: OpenHACCP
description: HACCP-Eigenkontrolle für Deine Küche, sauber dokumentiert
colors:
  petrol-rail: "#0f4c55"
  petrol-raised: "#17606a"
  petrol-deep: "#0a3a41"
  rail-ink: "#e6f0ef"
  rail-ink-muted: "#a9c9c7"
  petrol-soft: "#dcebea"
  tile-grey: "#eceeeb"
  surface-white: "#ffffff"
  ticket-paper: "#fbfaf6"
  sunk-grey: "#e2e6e3"
  thermal-ink: "#121719"
  ink-secondary: "#3f484b"
  ink-meta: "#5a6266"
  hairline: "#d3d8d6"
  control-border: "#7b8487"
  in-order-green: "#1d6b3a"
  in-order-soft: "#e4f2e8"
  overdue-amber: "#8a4b00"
  overdue-soft: "#fdf0d8"
  thermal-red: "#b3261e"
  deviation-soft: "#fbe9e6"
  signal-yellow: "#f0c24b"
  dark-petrol-rail: "#0b3a42"
  dark-petrol-raised: "#1b5c66"
  dark-petrol-light: "#66b8c1"
  dark-petrol-light-hover: "#8fd3da"
  dark-petrol-light-ink: "#06272c"
  dark-petrol-soft: "#153d43"
  dark-steel-ground: "#0f1517"
  dark-steel-surface: "#1a2224"
  dark-ticket-paper: "#262b29"
  dark-steel-raised: "#2a3437"
  dark-ink: "#e9efed"
  dark-ink-secondary: "#bcc7c7"
  dark-ink-meta: "#9dabac"
  dark-hairline: "#354043"
  dark-control-border: "#7f9092"
  dark-in-order-green: "#7fce96"
  dark-in-order-soft: "#173323"
  dark-overdue-amber: "#f2b65e"
  dark-overdue-soft: "#3b2b10"
  dark-thermal-red: "#ff8a7a"
  dark-deviation-soft: "#421c18"
  dark-demo-yellow: "#dcb04a"
typography:
  display:
    fontFamily: "Archivo Variable, Archivo, Arial Narrow, sans-serif"
    fontSize: "2.75rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 82"
  headline:
    fontFamily: "Archivo Variable, Archivo, Arial Narrow, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.1
    fontVariation: "'wdth' 82"
  title:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'tnum'"
  label:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.3
  temperature:
    fontFamily: "Atkinson Hyperlegible Next Variable, system-ui, sans-serif"
    fontSize: "4rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "'tnum'"
rounded:
  base: "2px"
  control: "4px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.thermal-ink}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 24px"
  button-primary:
    backgroundColor: "{colors.petrol-rail}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.control}"
    height: "56px"
  button-primary-hover:
    backgroundColor: "{colors.petrol-deep}"
  big-action:
    backgroundColor: "{colors.petrol-rail}"
    textColor: "{colors.surface-white}"
    typography: "{typography.title}"
    rounded: "{rounded.control}"
    height: "64px"
    width: "100%"
  check-tile:
    backgroundColor: "{colors.ticket-paper}"
    textColor: "{colors.thermal-ink}"
    rounded: "0"
    padding: "12px 16px 20px"
  temperature-input:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.thermal-ink}"
    typography: "{typography.temperature}"
    rounded: "{rounded.control}"
    height: "96px"
  status-pill:
    typography: "{typography.label}"
    rounded: "{rounded.base}"
    height: "32px"
    padding: "0 12px 0 8px"
  input:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.thermal-ink}"
    rounded: "{rounded.control}"
    height: "48px"
---

# Design System: OpenHACCP

## Overview

**Creative North Star: "The ticket rail" (Bonschiene)**

Every professional kitchen reads its work off a steel rail: order tickets clipped in a row, oldest on the left, torn off when done. OpenHACCP borrows that rail for the day's checks. Each due check is a ticket with its time printed large; the day is a strip of stubs on a rail; a finished check stays on the rail with a stamp rather than vanishing. That is the signature move, and it appears in three places only: the CheckTile, the DayStrip and the sign-in panel, where the kinds of check hang as blank tickets. Everything else is a plain, exact working tool.

The look is calm and precise, made for bright, flat kitchen light and wet gloves: a deep petrol rail, cool tile-grey ground, warm white ticket paper and near-black ink. It refuses the category default (grey checklist SaaS with a blue sidebar and green ticks), and it refuses playfulness: no gamification, no mascots, no confetti.

Picked in an unattended run from a seeded roll (seed:19ef8b13fd8a51c2, candidate 4 of 7 grounded directions from the kitchen's own world: HACCP colour-coded boards, day-dot labels, enamel hygiene signs, the ticket rail, white tile and steel, official forms, trade shop signage). Raises from the declined catalog challengers: the coupon wallet's "nothing disappears, it cancels" (done tickets stay and are stamped); the ruling engine's one-pixel discipline (hairline rules, 2 px corners, no soft cards).

**Key Characteristics:**
- Petrol rail as the shell colour; colour does jobs, never decoration.
- Tickets with a dark clip line on top and a perforated bottom edge.
- Status always as icon plus word; red only for deviations.
- Big numerals, tabular everywhere, unit and limit always visible.
- 48 px targets, 56 px primary actions, 64 px thumb buttons.

## Colors

A cold-chain palette: one committed petrol, neutral tile and paper, and three status colours that mean exactly one thing each.

### Primary
- **Petrol rail** (#0f4c55): navigation rail, phone top bar, primary buttons, current selection, focus ring. White on it is 9.6:1.
- **Petrol deep** (#0a3a41): hover of primary actions. **Petrol raised** (#17606a): current rail entry. **Petrol soft** (#dcebea): selected rows, current tab, chosen YesNo answer.

### Neutral
- **Tile grey** (#eceeeb): page ground. **Surface white** (#ffffff): inputs, tables, sheets. **Ticket paper** (#fbfaf6): CheckTile and DayStrip stubs only. **Sunk grey** (#e2e6e3): hover and wells.
- **Thermal ink** (#121719): text and figures, 17:1 on white (AAA). **Ink secondary** (#3f484b, 8:1), **Ink meta** (#5a6266, 5.3:1 on tile grey). **Hairline** (#d3d8d6) between rows, **Control border** (#7b8487, 3.3:1) around inputs.
- **Rail ink** (#e6f0ef, 8.3:1 on petrol) and **Rail ink muted** (#a9c9c7, 5.4:1) for text on the rail; the rail's steel clip line also uses the muted ink.

### Status
- **In-order green** (#1d6b3a on #e4f2e8, 5.7:1): in order, done.
- **Overdue amber** (#8a4b00 on #fdf0d8, 6:1): overdue.
- **Thermal red** (#b3261e on #fbe9e6, 5.6:1): deviation, errors. The second colour a two-colour kitchen printer uses for what matters.
- **Open** uses secondary ink on white. **Signal yellow** (#f0c24b): the demo banner and the focus ring on dark bars only.

### Dark theme: the kitchen after closing
The same names with their own values, not an inversion: cold dark steel as the ground, tickets as slightly warmer, lighter paper on it, and the petrol rail still the one large coloured field. Contrast numbers are the lowest over the surfaces the colour sits on; `src/web/styles/tokens.test.ts` checks them for both themes.

- **Ground** (#0f1517), **surface** (#1a2224), **ticket paper** (#262b29), **raised/hover** (#2a3437): the closer to the hand, the lighter.
- **Ink** (#e9efed, 11:1), **ink secondary** (#bcc7c7, 7.4:1), **ink meta** (#9dabac, 5.4:1). **Hairline** (#354043), **control border** (#7f9092, 3.8:1).
- **Petrol rail** (#0b3a42) is deeper than in light and stays a surface. Dark petrol cannot carry links or buttons on dark steel, so the action colour becomes **petrol light** (#66b8c1, 5.2:1 or more) with dark ink on it (#06272c, 6.9:1). Selection: **petrol soft** (#153d43). Focus ring: #8fd3da, 8.6:1.
- **Green** (#7fce96 on #173323, 7.3:1), **amber** (#f2b65e on #3b2b10, 7.6:1), **red** (#ff8a7a on #421c18, 6.5:1). Filled red and green carry dark ink.
- Bars, chips and pressed segments filled with `--ink` turn light and carry `--ink-inverse`. Text on the rail never uses `--ink-inverse`.
- **The plate** (`--plate`, `--plate-ink`) stays white with dark print in both themes: the signature field (its PNG goes into PDFs), the QR code, and the main button on the rail.
- Shadows are invisible on dark, so `--shadow-sheet` and `--shadow-pop` add a 1 px hairline there.
- Landing screens of the app exist in both themes (`*-dark.webp`, switched by `<picture>`); the picture of the PDF stays white, because the PDF is.

**How it switches.** Each colour token is `light-dark(light, dark)`. The system decides (`prefers-color-scheme`); `data-theme="light|dark"` on `<html>` overrides it. The app offers System, Hell and Dunkel under Einstellungen, Organisation, per device (`localStorage`), set before the first paint by the inline script in `index.html`. `theme-color` follows through `BRAND.themeColor` and `BRAND.themeColorDark`. Printing and PDFs are always light. The public landing page has no switch and follows the system.

**The One Red Rule.** Red marks a deviation or an error and nothing else. A screen without a problem has no red on it.

**The Word Rule.** No state is colour alone: every status carries its icon and its word (In Ordnung, Abweichung, Überfällig, Offen, Erledigt).

## Typography

**Display:** Archivo (variable, set at 82 % width, weight 700) for page titles, section heads, ticket times and the big buttons: the condensed print of a ticket head.
**Text and figures:** Atkinson Hyperlegible Next (variable) for every label, every input and every number. It was drawn for low-vision legibility: 0 and O, 1, l and I never look alike, which matters to staff with little German in a hurry. Its zero is slashed.

Both are self-hosted from @fontsource; no external requests. Tabular figures are on for the whole body.

### Hierarchy
- **Display** (700, 44 px desktop / 32 px phone, 1.1): page titles.
- **Headline** (700, 24 px): section heads, ticket times.
- **Title** (700, 20 px): ticket titles, legends, big buttons.
- **Body** (400, 17 px, 1.5): text; prose measure up to 70ch.
- **Label** (700, 15 px): field labels, status pills, tab bar (14 px).
- **Temperature** (700, 64 px, tabular): the TemperatureInput value.

## Layout

8 px grid with a 4 px half step (`--s-1` to `--s-8`). Pages use the full width with 48 px side padding on desktop, 16 px on phones. Breakpoint 860 px: above it a 248 px petrol rail on the left (foldable to 72 px), below it a petrol top bar and a 64 px bottom tab bar. Ticket grids use `auto-fill, minmax(240-260px, 1fr)`; on phones tickets stack full width. The overview keeps a 300 px side column (Stand heute) on desktop.

## Elevation & Depth

Flat. Depth comes from the rail colour and from paper against tile. Shadows exist only where something floats: sheets (`-12px 0 32px rgb(18 23 25 / 0.14)`), menus and the step-up dialog (`0 12px 32px rgb(18 23 25 / 0.18)`). Tickets have no shadow; their perforated edge carries them.

## Shapes

Nearly square: 2 px for pills and wells, 4 px for controls. Rules are hairlines (1 px) between rows and a 1.5 px ink rule under table heads and the page head. Tickets: 4 px clip line on top (`--clip`), perforated bottom with 8 px teeth (`--perf`, a CSS mask `--perf-mask`), no radius.

## Components

All kit components live in `src/web/components/kit/` (one CSS file, `kit.css`) and are shown in their states at `/design` (admins, linked from the settings as "Gestaltung"). Props in, events out, no data fetching.

- **BigAction**: the thumb button. Full width, 64 px, petrol; `secondary` is white with an ink border, `danger` is thermal red. Optional icon and a second line (`sub`). Disabled and `busy` dim to 55 %.
- **CheckTile**: one due check as a ticket. Due time in display type, title, place, StatusPill plus DueBadge (or the result once recorded), chevron. The whole ticket is the button; the clip line turns amber, red or green with the state. Settled tickets stay and their pill is stamped on (220 ms scale-in; the kit's only motion; off with reduced motion).
- **TemperatureInput**: 96 px field, 64 px tabular figures, unit inside the field, "Grenzwert: höchstens 7 °C" under it, then "Im Grenzwert" (green, tick) or "Außerhalb des Grenzwerts: Abweichung erfassen" (red, warning). Decimal number pad (`inputMode="decimal"`), comma or point, and a 64 px ± button because many phone number pads lack a minus. `tempState()` and `parseTemp()` are exported and tested.
- **YesNo**: two 72 px native radios side by side; the chosen one turns petrol soft with a 3 px petrol border. An optional reason field appears only for the answer that needs one.
- **StatusPill**: icon plus word, 32 px, 1.5 px border in the status colour on its soft tint.
- **DueBadge**: "fällig 18:00", "fällig in 20 Min.", "überfällig seit 13:30" (amber, bold). `now` is a prop.
- **SignOff**: name or initials (required, 56 px) and an optional signature on the existing SignaturePad.
- **DeviationNote**: red-tinted panel, "Abweichung: 9 °C" pill, then "Was war nicht in Ordnung?" and "Was hast Du getan?", both required.
- **DayStrip**: the day's checks as stubs on a rail in time order, each with time and status icon (title and word for screen readers and on hover), plus "5 von 9 Kontrollen erledigt". Scrolls sideways on phones.
- **EmptyState**: icon, what the list is for, the one action that fills it.

Shell components: buttons 48 px (primary 56 px), inputs 48 px with a 1.5 px border, 3 px focus ring in petrol (signal yellow on the rail and dark bars), tables with a bold 15 px head over an ink rule and 48 px rows, sheets from the right, settings sub-navigation as 48 px tabs with a petrol underline.

**E-mails.** `src/server/mail/frame.ts` mirrors the tokens for mail clients, light inline and dark in a style block. Every mail has the petrol rail (the same petrol in both themes, because the logo PNG carries it) with the steel clip line over a plain sheet; tickets stay in the app. The clip line is red for a deviation alert and amber for an escalation, and the title says it in words. The subject is the title, the one action a button (48 px), facts are rows with hairlines, settings and unsubscribing sit in the footer. System mails are read from their text part (`mailHtml`), so both parts say the same; the daily report has its own layout on the same frame (`src/server/notify/reportHtml.ts`). A message people write themselves gets only the frame (`letterHtml`). The logo is the only image and no mail needs it.

**PDF.** `src/server/pdf/brand.ts` mirrors the tokens for pdfkit (Atkinson Hyperlegible Next, falling back to Source Sans 3 for characters outside its Latin subset) and draws the mark as vectors. `src/server/pdf/record.ts` renders the inspector's record: mark, title and period left, business right, one calm table (bold head over an ink rule, hairlines between rows, head repeated per page, flagged rows in red) and "Seite x von y".

## Do's and Don'ts

- Do keep one BigAction per screen and put it where the thumb is (bottom of the form on phones).
- Do show unit and limit next to every temperature, in words as well as colour.
- Do keep done checks visible, stamped; never let a record silently disappear.
- Don't use red for anything but deviations and errors; don't use petrol for status.
- Don't add shadows, gradients, glass or rounded cards; paper on tile is the only depth.
- Don't use emoji or Unicode symbols as icons; use lucide icons at stroke 2 to 2.5.
- Do give every new colour token a light and a dark value, and check both themes before shipping.
- Don't hard-code a colour or font outside `src/web/styles/tokens.css` (the mirrors in `src/server/pdf/brand.ts` and `src/server/mail/frame.ts` are the exceptions, because PDFs and mail clients cannot read it).
- Don't animate anything except the confirmation stamp and the sheet entrance.
