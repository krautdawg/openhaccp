import PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';
import { demoWatermark, drawMark, face, PDF_COLOURS as C, productLine, registerBrandFonts } from './brand.ts';

export interface RecordColumn {
  key: string;
  label: string;
  /** Share of the table width; columns without one split the rest. */
  width?: number;
  align?: 'left' | 'right';
}

export interface RecordDoc {
  /** e.g. "Temperaturkontrolle Kühlung" */
  title: string;
  /** Business name, top right. */
  org: string;
  /** e.g. "1. bis 30. November 2026" */
  period: string;
  columns: RecordColumn[];
  rows: Record<string, string>[];
  /** Indexes of rows that are deviations: printed in red, with the word "Abweichung" under the first cell (never colour alone). */
  flagged?: Set<number>;
  demo?: boolean;
}

const mm = (v: number) => (v * 72) / 25.4;

/**
 * A record for the food inspector: mark and title, the business and period, then one calm table (bold head over an
 * ink rule, hairlines between rows, the head repeated on each page) and "Seite x von y" in the footer.
 * Building block for the check exports; feature modules pass their rows in.
 */
export function renderRecord(d: RecordDoc): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: mm(18), left: mm(18), right: mm(18), bottom: mm(22) }, info: { Title: d.title, Author: d.org, Creator: BRAND.name } });
  registerBrandFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const fixed = d.columns.reduce((s, c) => s + (c.width ?? 0), 0);
  const free = d.columns.filter((c) => !c.width).length;
  const widths = d.columns.map((c) => (c.width ?? (1 - fixed) / Math.max(free, 1)) * width);
  const pad = 4;
  const size = 9;

  const head = () => {
    if (d.demo) demoWatermark(doc);
    drawMark(doc, left, mm(14), 28);
    face(doc, 'bold', d.title).fontSize(15).fillColor(C.ink).text(d.title, left + 38, mm(14) + 1, { width: width / 2 });
    face(doc, 'text', d.period).fontSize(9).fillColor(C.muted).text(d.period, left + 38, doc.y + 1, { width: width / 2 });
    face(doc, 'bold', d.org).fontSize(11).fillColor(C.ink).text(d.org, left + width / 2, mm(14) + 3, { width: width / 2, align: 'right' });
    let y = mm(32);
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(C.line).stroke();
    y += 10;
    let x = left;
    d.columns.forEach((c, i) => {
      face(doc, 'bold', c.label).fontSize(8.5).fillColor(C.muted).text(c.label, x + pad, y, { width: widths[i]! - 2 * pad, align: c.align ?? 'left' });
      x += widths[i]!;
    });
    y += 14;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
    return y + 5;
  };

  let y = head();
  if (!d.rows.length) face(doc, 'text', 'x').fontSize(size).fillColor(C.muted).text('Keine Einträge in diesem Zeitraum.', left + pad, y + 4);
  d.rows.forEach((r, ri) => {
    const flag = d.flagged?.has(ri);
    const cell = (k: string, i: number) => (flag && i === 0 ? `${r[k] ?? ''}\nAbweichung` : (r[k] ?? ''));
    const h = Math.max(...d.columns.map((c, i) => face(doc, 'text', cell(c.key, i)).fontSize(size).heightOfString(cell(c.key, i), { width: widths[i]! - 2 * pad }))) + 2 * pad;
    if (y + h > bottom) {
      doc.addPage();
      y = head();
    }
    let x = left;
    d.columns.forEach((c, i) => {
      const v = cell(c.key, i);
      face(doc, flag && i === 0 ? 'bold' : 'text', v).fontSize(size).fillColor(flag ? C.danger : C.ink).text(v, x + pad, y + pad, { width: widths[i]! - 2 * pad, align: c.align ?? 'left', lineBreak: true });
      x += widths[i]!;
    });
    y += h;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
  });

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // The footer sits inside the bottom margin; without this pdfkit would start a new page for it.
    doc.page.margins.bottom = 0;
    const line = `${d.org} · ${d.title} · ${productLine}`;
    face(doc, 'text', line).fontSize(7.5).fillColor(C.muted).text(line, left, doc.page.height - mm(14), { width: width * 0.75, lineBreak: false, ellipsis: true });
    doc.font('text').text(`Seite ${i + 1} von ${range.count}`, left + width * 0.75, doc.page.height - mm(14), { width: width * 0.25, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
