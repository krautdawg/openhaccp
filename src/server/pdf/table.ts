import PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';
import { demoWatermark, drawMark, face, PDF_COLOURS as C, registerBrandFonts } from './brand.ts';

export interface TableColumn {
  key: string;
  label: string;
  /** Share of the table width; columns without one split the rest. */
  width?: number;
  align?: 'left' | 'right';
}

export interface TableSection {
  /** e.g. "Kühlung · Kühlschrank 1"; printed above the table and repeated with "(Fortsetzung)" on a new page. */
  heading: string;
  /** One short line under the heading, e.g. the limit and its legal basis. */
  note?: string;
  columns: TableColumn[];
  rows: Record<string, string>[];
  /** Indexes of rows that are deviations: bold red with the word "Abweichung" under the first cell (never colour alone). */
  flagged?: Set<number>;
  /** Text when the section has no rows. */
  empty?: string;
}

export interface TableDoc {
  /** e.g. "Eigenkontrollen" */
  title: string;
  /** Business name and address lines, top right. */
  org: string[];
  /** Lines under the title, e.g. the period and when and by whom it was created. */
  meta: string[];
  sections: TableSection[];
  /** Footer text before "Seite x von y"; the product line is appended. */
  footer: string;
  demo?: boolean;
  /** Language of the frame texts (page numbers, "continued"); German when missing. */
  lang?: UiLang;
}

const mm = (v: number) => (v * 72) / 25.4;

/**
 * A4 landscape tables for the food inspector: mark, title and business on the first page, a slim header on the
 * following ones, each section's head repeated on every page it spans, "Seite x von y" and the footer on every page.
 * Same visual language as record.ts (bold head over an ink rule, hairlines between rows).
 */
export function renderTable(d: TableDoc): Promise<Buffer> {
  const lang = d.lang ?? 'de';
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true, margins: { top: mm(14), left: mm(16), right: mm(16), bottom: mm(18) }, info: { Title: d.title, Author: d.org[0] ?? '', Creator: BRAND.name } });
  registerBrandFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const top = doc.page.margins.top;
  const pad = 4;
  const size = 9;
  let y = top;

  // First page: the full header block.
  if (d.demo) demoWatermark(doc);
  drawMark(doc, left, top, 30);
  face(doc, 'bold', d.title).fontSize(17).fillColor(C.ink).text(d.title, left + 40, top, { width: width * 0.55 });
  for (const m of d.meta) face(doc, 'text', m).fontSize(9).fillColor(C.muted).text(m, left + 40, doc.y + 1, { width: width * 0.55 });
  const leftEnd = doc.y;
  d.org.forEach((line, i) => face(doc, i ? 'text' : 'bold', line).fontSize(i ? 9 : 11).fillColor(i ? C.muted : C.ink).text(line, left + width * 0.55, i ? doc.y + 1 : top + 2, { width: width * 0.45, align: 'right' }));
  y = Math.max(leftEnd, doc.y, top + 30) + 10;
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(C.line).stroke();
  y += 12;

  const newPage = () => {
    doc.addPage();
    if (d.demo) demoWatermark(doc);
    const t = `${d.title} · ${d.org[0] ?? ''}`;
    face(doc, 'bold', t).fontSize(9).fillColor(C.muted).text(t, left, top, { width, lineBreak: false, ellipsis: true });
    y = top + 18;
  };

  for (const s of d.sections) {
    const fixed = s.columns.reduce((a, c) => a + (c.width ?? 0), 0);
    const free = s.columns.filter((c) => !c.width).length;
    const widths = s.columns.map((c) => (c.width ?? (1 - fixed) / Math.max(free, 1)) * width);
    const cell = (r: Record<string, string>, k: string, i: number, flag: boolean) => (flag && i === 0 ? `${r[k] ?? ''}\n${msg(lang, 'pdf.flag.deviation')}` : (r[k] ?? ''));
    const rowHeight = (r: Record<string, string>, flag: boolean) => Math.max(...s.columns.map((c, i) => face(doc, flag && i === 0 ? 'bold' : 'text', cell(r, c.key, i, flag)).fontSize(size).heightOfString(cell(r, c.key, i, flag), { width: widths[i]! - 2 * pad }))) + 2 * pad;

    const head = (cont: boolean) => {
      const h = cont ? msg(lang, 'pdf.continued', { heading: s.heading }) : s.heading;
      face(doc, 'bold', h).fontSize(12).fillColor(C.ink).text(h, left, y, { width });
      if (s.note && !cont) face(doc, 'text', s.note).fontSize(8.5).fillColor(C.muted).text(s.note, left, doc.y + 1, { width });
      y = doc.y + 6;
      let x = left;
      s.columns.forEach((c, i) => {
        face(doc, 'bold', c.label).fontSize(8.5).fillColor(C.muted).text(c.label, x + pad, y, { width: widths[i]! - 2 * pad, align: c.align ?? 'left' });
        x += widths[i]!;
      });
      y += 13;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
      y += 2;
    };

    // Keep the heading with at least its first row.
    const first = s.rows[0] ? rowHeight(s.rows[0], !!s.flagged?.has(0)) : 20;
    if (y + 50 + first > bottom) newPage();
    head(false);
    if (!s.rows.length) {
      const t = s.empty ?? msg(lang, 'pdf.empty.range');
      face(doc, 'text', t).fontSize(size).fillColor(C.muted).text(t, left + pad, y + pad, { width });
      y = doc.y + pad;
    }
    s.rows.forEach((r, ri) => {
      const flag = !!s.flagged?.has(ri);
      const h = rowHeight(r, flag);
      if (y + h > bottom) {
        newPage();
        head(true);
      }
      let x = left;
      s.columns.forEach((c, i) => {
        const v = cell(r, c.key, i, flag);
        face(doc, flag && i === 0 ? 'bold' : 'text', v).fontSize(size).fillColor(flag ? C.danger : C.ink).text(v, x + pad, y + pad, { width: widths[i]! - 2 * pad, align: c.align ?? 'left' });
        x += widths[i]!;
      });
      y += h;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
    });
    y += 16;
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // The footer sits inside the bottom margin; without this pdfkit would start a new page for it.
    doc.page.margins.bottom = 0;
    const line = `${d.footer} · ${msg(lang, 'pdf.productLine', { brand: BRAND.name })}`;
    const fy = doc.page.height - mm(11);
    face(doc, 'text', line).fontSize(7.5).fillColor(C.muted).text(line, left, fy, { width: width * 0.8, lineBreak: false, ellipsis: true });
    doc.font('text').text(msg(lang, 'pdf.page', { n: i + 1, total: range.count }), left + width * 0.8, fy, { width: width * 0.2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
