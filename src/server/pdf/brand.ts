import { createRequire } from 'node:module';
import type PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';

const require = createRequire(import.meta.url);
const atk = (w: number) => require.resolve(`@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-${w}-normal.woff`);

/**
 * The PDF identity: the app's type and colours (mirrors src/web/styles/tokens.css, which a server cannot import).
 * Atkinson Hyperlegible Next comes as a Latin subset; text with other characters (e.g. "Kowalczyk-Łukasz") falls back
 * to Source Sans 3, which covers Latin Extended.
 */
export const PDF_FONTS = {
  text: atk(400),
  bold: atk(700),
  'text-fb': require.resolve('source-sans/TTF/SourceSans3-Regular.ttf'),
  'bold-fb': require.resolve('source-sans/TTF/SourceSans3-Semibold.ttf'),
} as const;

export const PDF_COLOURS = { ink: '#121719', muted: '#5a6266', line: '#d3d8d6', rule: '#121719', rail: '#0f4c55', railInk: '#e6f0ef', paper: '#fbfaf6', danger: '#b3261e', demo: '#f0c24b' } as const;

/** Code points in the Latin subset of the brand font (its unicode-range from @fontsource/atkinson-hyperlegible-next). */
const SINGLES = new Set([0x131, 0x152, 0x153, 0x2bb, 0x2bc, 0x2c6, 0x2da, 0x2dc, 0x304, 0x308, 0x329, 0x20ac, 0x2122, 0x2191, 0x2193, 0x2212, 0x2215, 0xfeff, 0xfffd]);
const covered = (cp: number) => cp <= 0xff || (cp >= 0x2000 && cp <= 0x206f) || SINGLES.has(cp);
export const brandCovers = (s: string) => [...s].every((ch) => covered(ch.codePointAt(0)!));

type Doc = InstanceType<typeof PDFDocument>;

export function registerBrandFonts(doc: Doc) {
  for (const [name, file] of Object.entries(PDF_FONTS)) doc.registerFont(name, file);
}

/** Selects the brand face for `s`, or its fallback when the subset lacks a character. */
export function face(doc: Doc, weight: 'text' | 'bold', s: string) {
  return doc.font(brandCovers(s) ? weight : `${weight}-fb`);
}

/** The OpenHACCP mark (ticket on a rail with a tick), drawn as vectors: same geometry as src/web/public/logo.svg. */
export function drawMark(doc: Doc, x: number, y: number, size: number) {
  const k = size / 64;
  const p = (px: number, py: number): [number, number] => [x + px * k, y + py * k];
  doc.save();
  doc.roundedRect(x, y, size, size, 4 * k).fill(PDF_COLOURS.rail);
  doc.polygon(p(19, 19), p(45, 19), p(45, 47.5), p(41.75, 51), p(38.5, 47.5), p(35.25, 51), p(32, 47.5), p(28.75, 51), p(25.5, 47.5), p(22.25, 51), p(19, 47.5)).fill(PDF_COLOURS.paper);
  doc.moveTo(...p(9, 17)).lineTo(...p(55, 17)).lineWidth(5 * k).strokeColor(PDF_COLOURS.railInk).stroke();
  doc.moveTo(...p(25, 34)).lineTo(...p(30.5, 39.5)).lineTo(...p(40, 28)).lineWidth(4.5 * k).lineCap('square').strokeColor(PDF_COLOURS.rail).stroke();
  doc.restore();
}

/** Diagonal DEMO watermark, so demo documents are never mistaken for real ones. */
export function demoWatermark(doc: Doc) {
  doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('bold').fontSize(80).fillColor(PDF_COLOURS.demo).opacity(0.25)
    .text('DEMO', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center' }).restore().opacity(1);
}

export const productLine = `Erstellt mit ${BRAND.name}`;
