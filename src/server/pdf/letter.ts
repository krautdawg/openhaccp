import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLib } from 'pdf-lib';
import { formatDate } from '../../shared/dates.ts';

const require = createRequire(import.meta.url);
// Source Sans 3 (SIL OFL) covers Latin Extended, so names like "Yılmaz" render correctly.
export const FONT = require.resolve('source-sans/TTF/SourceSans3-Regular.ttf');
export const FONT_BOLD = require.resolve('source-sans/TTF/SourceSans3-Semibold.ttf');

export interface LetterSender {
  name: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
}

export interface Letter {
  org: LetterSender;
  recipientLines: string[];
  /** label/value pairs in the info block at the right (date is added first) */
  info?: [string, string][];
  date: string;
  subject: string;
  /** plain text; blank lines separate paragraphs */
  body: string;
  /** a DEMO watermark, so demo documents are never mistaken for real ones */
  demo?: boolean;
}

const mm = (v: number) => (v * 72) / 25.4;

/**
 * Renders a letter on the DIN 5008 layout (form B: address window from 45 mm, fits a DL window envelope).
 * The building block for every document a product sends by post; see docs/adr/0002-pdf-rendering.md.
 */
export function renderLetter(d: Letter): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: mm(20), left: mm(25), right: mm(20), bottom: mm(25) }, info: { Title: d.subject, Author: d.org.name } });
  doc.registerFont('text', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = mm(25);
  const right = doc.page.width - mm(20);
  const width = right - left;
  const ink = '#14202e';
  const muted = '#5f6874';

  if (d.demo) {
    doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('bold').fontSize(80).fillColor('#f2c230').opacity(0.25)
      .text('DEMO', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center' }).restore().opacity(1);
  }

  // Letterhead: sender name top right.
  doc.font('bold').fontSize(13).fillColor(ink).text(d.org.name, left, mm(15), { width, align: 'right' });

  // Return address above the window, then the recipient.
  const sender = [d.org.name, d.org.street, [d.org.postalCode, d.org.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  doc.font('text').fontSize(7).fillColor(muted).text(sender, mm(20), mm(47), { width: mm(85), lineBreak: false, ellipsis: true });
  doc.font('text').fontSize(10).fillColor(ink).text(d.recipientLines.join('\n'), mm(20), mm(53), { width: mm(85) });

  // Info block on the right.
  let y = mm(50);
  for (const [k, v] of [['Datum', formatDate(d.date)] as [string, string], ...(d.info ?? [])]) {
    doc.font('text').fontSize(9).fillColor(muted).text(k, mm(125), y, { width: mm(30) });
    doc.font('text').fontSize(9).fillColor(ink).text(v, mm(155), y, { width: right - mm(155), align: 'right' });
    y += 13;
  }

  doc.font('bold').fontSize(12).fillColor(ink).text(d.subject, left, mm(103), { width });
  doc.moveDown(1);
  for (const p of d.body.split(/\n{2,}/)) doc.font('text').fontSize(10.5).fillColor(ink).text(p, { width, paragraphGap: 8 });

  // Footer on every page.
  const footer = [d.org.name, d.org.street, [d.org.postalCode, d.org.city].filter(Boolean).join(' '), d.org.email].filter(Boolean).join(' · ');
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font('text').fontSize(7.5).fillColor(muted).text(footer, left, doc.page.height - mm(18), { width, align: 'center', lineBreak: false });
  }
  doc.end();
  return done;
}

/**
 * One printable PDF from stored documents: sorted by postal code (bulk post rates), each letter padded to an
 * even page count so every letter starts on a front page in duplex printing. The documents are not re-rendered.
 */
export async function mergeLetters(letters: { pdf: Buffer | Uint8Array; postalCode: string; sortKey: string }[]) {
  const sorted = [...letters].sort((a, b) => a.postalCode.localeCompare(b.postalCode) || a.sortKey.localeCompare(b.sortKey));
  const out = await PdfLib.create();
  for (const l of sorted) {
    const src = await PdfLib.load(l.pdf);
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
    if (src.getPageCount() % 2) out.addPage([595.28, 841.89]);
  }
  return Buffer.from(await out.save());
}

/** Postal code from address lines; letters without one go last. */
export const postalCodeOf = (lines: string[]) => lines.join(' ').match(/\b\d{5}\b/)?.[0] ?? '99999z';
