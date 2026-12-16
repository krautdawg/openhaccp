# Product

<!-- impeccable:product-schema 1 -->

Facts below come from the product owner's written brief (no live interview was possible in this run; every fact is taken from that brief, none is invented).

## Platform

web

## Users

- **Kitchen staff** (primary, most frequent): record a check on a phone or a wall-mounted tablet, in a hurry, with wet or greasy hands or gloves, under harsh kitchen light, often with little German. A check must be done in seconds with big targets.
- **Owner or head chef**: at a desk or on a phone after closing time. Sets up checklists and schedules, sees what is overdue, handles deviations with corrective actions, exports the record.
- **Food inspector** (Lebensmittelkontrolle): never signs in; reads the exported PDF, which must look orderly and official.

Businesses: restaurants, snack bars, cafes, bakeries, butchers, caterers, canteens, Kita and school kitchens, farm shops in Germany.

## Product Purpose

OpenHACCP is an open-source web app for the HACCP self-check documentation (Eigenkontrolle) of small food businesses. Staff record cooling and core temperatures, goods-in checks, cleaning plans, pest checks, frying-oil checks and hygiene instruction. Success: every due check is recorded on time, every deviation carries its corrective action, and the inspector gets a clean PDF without a search through paper folders.

## Positioning

Open source (AGPL-3.0), self-hostable, German, built for the kitchen floor rather than for the office. Paid competitors look like generic checklist SaaS; OpenHACCP should look like a tool a kitchen is proud to hang on the wall: calm, exact, trustworthy, not corporate, not playful.

## Operating Context

- Wall tablet (768 px, portrait or landscape) next to the cold room or pass; phones (390 px, one-handed); owner desktop (1280 px).
- Bright, flat light, steam, gloves. Light theme for the kitchen floor, dark theme for the office after closing; the app follows the device and can be set per device.
- Output: a PDF for the food inspector (existing renderer in `src/server/pdf`).

## Capabilities and Constraints

- Built on the OpenApp chassis (Node 24, Fastify, React 19, Vite, plain CSS with tokens). Branding lives only in `src/shared/brand.ts` and `src/web/styles/tokens.css`.
- UI text German, informal "Du".
- Touch targets at least 48 px, primary actions at least 56 px.
- Contrast WCAG AA everywhere, AAA for temperatures staff type and read.
- Status (in order, deviation, overdue, open, done) is never colour alone: icon plus word.
- Tabular figures for all numbers; a temperature shows its unit and limit.
- Fonts self-hosted from @fontsource packages, no external requests, no new libraries beyond fonts.
- Motion only as functional confirmation; respects prefers-reduced-motion.
- Undecided: the checks module itself (data model, schedules) is built later by feature builders on top of the UI kit.

## Brand Commitments

- Name: OpenHACCP. Own identity; not the KI Katapult house style, colours or logo.
- Mail sender `OpenHACCP <noreply@example.org>`, problem base `https://haccp.saas-killer.de/problems/`, source `https://github.com/krautdawg/openhaccp`.

## Evidence on Hand

None: no customers, testimonials, statistics or certifications. Do not invent any. The product makes no claim of legal compliance beyond helping to document.

## Product Principles

1. The check comes first: a staff member finishes a check in seconds, with one hand, without reading a manual.
2. Exact over friendly: numbers, units, limits and times are always visible and unambiguous.
3. A deviation is never hidden: it is recorded with what was wrong and what was done.
4. The record is fit for an inspector: orderly, complete, printable.
5. Calm: no gamification, no alarm-red screens unless something is really wrong.

## Accessibility & Inclusion

WCAG 2.1 AA baseline, AAA for temperature figures. Large targets for gloved hands, plain short German for staff with little German, icon plus word for every status, reduced motion respected.
