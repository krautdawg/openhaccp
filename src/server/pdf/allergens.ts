import PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';
import { formatDate } from '../../shared/dates.ts';
import type { Dish } from '../../shared/haccp/allergens.ts';
import { ALLERGEN, ALLERGENS } from '../../shared/haccp/labels.ts';
import type { UiLang } from '../../shared/lang.ts';
import { labelIn, textsIn } from '../haccp-export/lang.ts';
import { demoWatermark, drawMark, face, PDF_COLOURS as C, registerBrandFonts } from './brand.ts';

export interface AllergenSheetDoc {
  /** Business name and address lines. */
  org: string[];
  /** YYYY-MM-DD the sheet shows. */
  asOf: string;
  /** Print the note that guests get the information orally (haccp_settings.oral_allergen_notice). */
  oralNotice: boolean;
  dishes: Dish[];
  demo?: boolean;
  /** Language of the folder; German when missing. */
  lang?: UiLang;
}

const mm = (v: number) => (v * 72) / 25.4;

/**
 * The allergen folder (LMIDV § 4): a cover with business, date and the oral-information note, followed by one overview table of all
 * dishes against the 14 groups ("ja" in bold, "–" otherwise, never colour alone), then one page per dish with the
 * ingredient each allergen comes from. A4 landscape; "Seite x von y" on every page.
 */
export function renderAllergenSheet(d: AllergenSheetDoc): Promise<Buffer> {
  const lang = d.lang ?? 'de';
  const t = textsIn(lang);
  const title = t('allergen.title');
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true, margins: { top: mm(14), left: mm(16), right: mm(16), bottom: mm(18) }, info: { Title: title, Author: d.org[0] ?? '', Creator: BRAND.name } });
  registerBrandFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const top = doc.page.margins.top;
  const pad = 4;
  const txt = (s: string, x: number, y: number, o: { size: number; bold?: boolean; color?: string; width?: number; align?: 'left' | 'center' | 'right' }) =>
    face(doc, o.bold ? 'bold' : 'text', s).fontSize(o.size).fillColor(o.color ?? C.ink).text(s, x, y, { width: o.width ?? width, align: o.align ?? 'left' });

  const page = (heading?: string) => {
    if (heading) doc.addPage();
    if (d.demo) demoWatermark(doc);
    if (heading) txt(`${title} · ${d.org[0] ?? ''} · ${t('allergen.asOf', { date: formatDate(d.asOf) })}`, left, top, { size: 9, color: C.muted });
    return top + 18;
  };

  // Cover.
  page();
  drawMark(doc, left, top, 40);
  txt(title, left, top + 56, { size: 28, bold: true });
  txt(t('allergen.asOfCover', { date: formatDate(d.asOf) }), left, doc.y + 4, { size: 12, color: C.muted });
  let y = doc.y + 24;
  d.org.forEach((line, i) => txt(line, left, i ? doc.y + 2 : y, { size: i ? 11 : 15, bold: !i }));
  y = doc.y + 24;
  const count = d.dishes.length === 1 ? t('allergen.count.one') : t('allergen.count.many', { n: d.dishes.length });
  txt(t('allergen.intro', { count }), left, y, { size: 11, width: width * 0.65 });
  if (d.oralNotice) {
    y = doc.y + 18;
    doc.moveTo(left, y).lineTo(left, y + 44).lineWidth(3).strokeColor(C.rail).stroke();
    txt(t('allergen.guests'), left + 12, y, { size: 11, bold: true, width: width * 0.6 });
    txt(t('allergen.guests.text'), left + 12, doc.y + 2, { size: 11, width: width * 0.6 });
  }
  txt(t('allergen.basis'), left, doc.y + 12, { size: 9, color: C.muted });

  // Overview: one row per dish, one column per group, on the cover while it fits (rows below break to a new page).
  y = doc.y + 28;
  txt(t('allergen.overview'), left, y, { size: 15, bold: true });
  y = doc.y + 8;
  const nameW = width * 0.22;
  const colW = (width - nameW) / ALLERGENS.length;
  const head = () => {
    txt(t('allergen.col.dish'), left + pad, y, { size: 8.5, bold: true, color: C.muted, width: nameW - 2 * pad });
    ALLERGENS.forEach((k, i) => txt(t(`allergen.short.${k}`), left + nameW + i * colW, y, { size: 7.5, bold: true, color: C.muted, width: colW, align: 'center' }));
    y += 22;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
    y += 2;
  };
  head();
  if (!d.dishes.length) txt(t('allergen.empty'), left + pad, y + pad, { size: 9, color: C.muted });
  for (const dish of d.dishes) {
    const label = dish.category ? `${dish.name}\n${dish.category}` : dish.name;
    const h = face(doc, 'bold', label).fontSize(9).heightOfString(label, { width: nameW - 2 * pad }) + 2 * pad;
    if (y + h > bottom) {
      y = page(t('allergen.overview'));
      head();
    }
    txt(dish.name, left + pad, y + pad, { size: 9, bold: true, width: nameW - 2 * pad });
    if (dish.category) txt(dish.category, left + pad, doc.y, { size: 8, color: C.muted, width: nameW - 2 * pad });
    ALLERGENS.forEach((k, i) => {
      const yes = dish.current.allergens[k]?.contains;
      txt(yes ? t('allergen.yes') : '–', left + nameW + i * colW, y + pad, { size: 9, bold: yes, color: yes ? C.ink : C.muted, width: colW, align: 'center' });
    });
    y += h;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
  }

  // One page per dish with the sources.
  for (const dish of d.dishes) {
    y = page(dish.name);
    txt(dish.name, left, y, { size: 18, bold: true });
    const v = dish.current;
    const meta = [dish.category, t('allergen.version', { n: v.version }), t('allergen.validFrom', { date: formatDate(v.validFrom) }), v.responsible ? t('allergen.responsible', { name: v.responsible }) : null].filter(Boolean).join(' · ');
    txt(meta, left, doc.y + 2, { size: 10, color: C.muted });
    y = doc.y + 14;
    const contained = ALLERGENS.filter((k) => v.allergens[k]?.contains);
    txt(contained.length ? t('allergen.contains', { list: contained.map((k) => labelIn(lang, 'allergen', ALLERGEN, k)).join(', ') }) : t('allergen.containsNone'), left, y, { size: 12, bold: true });
    y = doc.y + 12;
    const cols = [width * 0.35, width * 0.15, width * 0.5];
    const xs = [left, left + cols[0]!, left + cols[0]! + cols[1]!];
    [t('allergen.col.group'), t('allergen.col.contained'), t('allergen.col.source')].forEach((l, i) => txt(l, xs[i]! + pad, y, { size: 8.5, bold: true, color: C.muted, width: cols[i]! - 2 * pad }));
    y += 13;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
    for (const k of ALLERGENS) {
      const a = v.allergens[k];
      const yes = !!a?.contains;
      const rowY = y + 3;
      txt(labelIn(lang, 'allergen', ALLERGEN, k), xs[0]! + pad, rowY, { size: 9, bold: yes, width: cols[0]! - 2 * pad });
      txt(t(yes ? 'allergen.yes' : 'allergen.no'), xs[1]! + pad, rowY, { size: 9, bold: yes, color: yes ? C.ink : C.muted, width: cols[1]! - 2 * pad });
      txt(yes ? (a?.source ?? '') : '', xs[2]! + pad, rowY, { size: 9, width: cols[2]! - 2 * pad });
      y = Math.max(doc.y, rowY + 11) + 3;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
    }
    if (v.recipeNote) {
      txt(t('allergen.recipe'), left, y + 12, { size: 9, bold: true, color: C.muted });
      txt(v.recipeNote, left, doc.y + 2, { size: 9, width: width * 0.7 });
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    const line = `${title} · ${d.org[0] ?? ''} · ${t('pdf.productLine', { brand: BRAND.name })}`;
    const fy = doc.page.height - mm(11);
    face(doc, 'text', line).fontSize(7.5).fillColor(C.muted).text(line, left, fy, { width: width * 0.8, lineBreak: false, ellipsis: true });
    doc.font('text').text(t('pdf.page', { n: i + 1, total: range.count }), left + width * 0.8, fy, { width: width * 0.2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
