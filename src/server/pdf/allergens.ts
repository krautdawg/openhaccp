import PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';
import { formatDate } from '../../shared/dates.ts';
import type { Dish } from '../../shared/haccp/allergens.ts';
import { ALLERGEN, ALLERGEN_BASIS, ALLERGENS, type AllergenKey } from '../../shared/haccp/labels.ts';
import { demoWatermark, drawMark, face, PDF_COLOURS as C, productLine, registerBrandFonts } from './brand.ts';

export interface AllergenSheetDoc {
  /** Business name and address lines. */
  org: string[];
  /** YYYY-MM-DD the sheet shows. */
  asOf: string;
  /** Print the note that guests get the information orally (haccp_settings.oral_allergen_notice). */
  oralNotice: boolean;
  dishes: Dish[];
  demo?: boolean;
}

/** Column heads of the overview: short enough for 14 columns on A4 landscape. */
const SHORT: Record<AllergenKey, string> = {
  gluten: 'Gluten', crustaceans: 'Krebs-\ntiere', eggs: 'Eier', fish: 'Fisch', peanuts: 'Erd-\nnüsse', soy: 'Soja', milk: 'Milch',
  nuts: 'Schalen-\nfrüchte', celery: 'Sellerie', mustard: 'Senf', sesame: 'Sesam', sulphites: 'Sulfite', lupin: 'Lupinen', molluscs: 'Weich-\ntiere',
};

const mm = (v: number) => (v * 72) / 25.4;

/**
 * The allergen folder (LMIDV § 4): a cover with business, date and the oral-information note, followed by one overview table of all
 * dishes against the 14 groups ("ja" in bold, "–" otherwise, never colour alone), then one page per dish with the
 * ingredient each allergen comes from. A4 landscape; "Seite x von y" on every page.
 */
export function renderAllergenSheet(d: AllergenSheetDoc): Promise<Buffer> {
  const title = 'Allergenblatt';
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
    if (heading) txt(`${title} · ${d.org[0] ?? ''} · Stand ${formatDate(d.asOf)}`, left, top, { size: 9, color: C.muted });
    return top + 18;
  };

  // Cover.
  page();
  drawMark(doc, left, top, 40);
  txt(title, left, top + 56, { size: 28, bold: true });
  txt(`Stand: ${formatDate(d.asOf)}`, left, doc.y + 4, { size: 12, color: C.muted });
  let y = doc.y + 24;
  d.org.forEach((line, i) => txt(line, left, i ? doc.y + 2 : y, { size: i ? 11 : 15, bold: !i }));
  y = doc.y + 24;
  const count = d.dishes.length === 1 ? '1 Gericht' : `${d.dishes.length} Gerichte`;
  txt(`${count}, je Gericht die 14 Allergengruppen nach Anhang II der VO (EU) 1169/2011 und die Zutat, aus der ein Allergen stammt.`, left, y, { size: 11, width: width * 0.65 });
  if (d.oralNotice) {
    y = doc.y + 18;
    doc.moveTo(left, y).lineTo(left, y + 44).lineWidth(3).strokeColor(C.rail).stroke();
    txt('Hinweis für Gäste', left + 12, y, { size: 11, bold: true, width: width * 0.6 });
    txt('Welche Allergene in einem Gericht stecken, sagt Dir unser Personal. Diese Mappe ist die schriftliche Grundlage dafür und liegt jederzeit zur Einsicht bereit (LMIDV § 4).', left + 12, doc.y + 2, { size: 11, width: width * 0.6 });
  }
  txt(`Grundlage: ${ALLERGEN_BASIS.basis}. Zusatzstoffe sind nicht Teil dieses Blatts.`, left, doc.y + 12, { size: 9, color: C.muted });

  // Overview: one row per dish, one column per group, on the cover while it fits (rows below break to a new page).
  y = doc.y + 28;
  txt('Übersicht', left, y, { size: 15, bold: true });
  y = doc.y + 8;
  const nameW = width * 0.22;
  const colW = (width - nameW) / ALLERGENS.length;
  const head = () => {
    txt('Gericht', left + pad, y, { size: 8.5, bold: true, color: C.muted, width: nameW - 2 * pad });
    ALLERGENS.forEach((k, i) => txt(SHORT[k], left + nameW + i * colW, y, { size: 7.5, bold: true, color: C.muted, width: colW, align: 'center' }));
    y += 22;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
    y += 2;
  };
  head();
  if (!d.dishes.length) txt('Noch keine Gerichte erfasst.', left + pad, y + pad, { size: 9, color: C.muted });
  for (const dish of d.dishes) {
    const label = dish.category ? `${dish.name}\n${dish.category}` : dish.name;
    const h = face(doc, 'bold', label).fontSize(9).heightOfString(label, { width: nameW - 2 * pad }) + 2 * pad;
    if (y + h > bottom) {
      y = page('Übersicht');
      head();
    }
    txt(dish.name, left + pad, y + pad, { size: 9, bold: true, width: nameW - 2 * pad });
    if (dish.category) txt(dish.category, left + pad, doc.y, { size: 8, color: C.muted, width: nameW - 2 * pad });
    ALLERGENS.forEach((k, i) => {
      const yes = dish.current.allergens[k]?.contains;
      txt(yes ? 'ja' : '–', left + nameW + i * colW, y + pad, { size: 9, bold: yes, color: yes ? C.ink : C.muted, width: colW, align: 'center' });
    });
    y += h;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
  }

  // One page per dish with the sources.
  for (const dish of d.dishes) {
    y = page(dish.name);
    txt(dish.name, left, y, { size: 18, bold: true });
    const v = dish.current;
    const meta = [dish.category, `Fassung ${v.version}`, `gültig ab ${formatDate(v.validFrom)}`, v.responsible ? `verantwortlich: ${v.responsible}` : null].filter(Boolean).join(' · ');
    txt(meta, left, doc.y + 2, { size: 10, color: C.muted });
    y = doc.y + 14;
    const contained = ALLERGENS.filter((k) => v.allergens[k]?.contains);
    txt(contained.length ? `Enthält: ${contained.map((k) => ALLERGEN[k]).join(', ')}` : 'Enthält keines der 14 Allergene.', left, y, { size: 12, bold: true });
    y = doc.y + 12;
    const cols = [width * 0.35, width * 0.15, width * 0.5];
    const xs = [left, left + cols[0]!, left + cols[0]! + cols[1]!];
    ['Allergengruppe', 'Enthalten', 'Stammt aus'].forEach((l, i) => txt(l, xs[i]! + pad, y, { size: 8.5, bold: true, color: C.muted, width: cols[i]! - 2 * pad }));
    y += 13;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1.2).strokeColor(C.rule).stroke();
    for (const k of ALLERGENS) {
      const a = v.allergens[k];
      const yes = !!a?.contains;
      const rowY = y + 3;
      txt(ALLERGEN[k], xs[0]! + pad, rowY, { size: 9, bold: yes, width: cols[0]! - 2 * pad });
      txt(yes ? 'ja' : 'nein', xs[1]! + pad, rowY, { size: 9, bold: yes, color: yes ? C.ink : C.muted, width: cols[1]! - 2 * pad });
      txt(yes ? (a?.source ?? '') : '', xs[2]! + pad, rowY, { size: 9, width: cols[2]! - 2 * pad });
      y = Math.max(doc.y, rowY + 11) + 3;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.4).strokeColor(C.line).stroke();
    }
    if (v.recipeNote) {
      txt('Rezepthinweis', left, y + 12, { size: 9, bold: true, color: C.muted });
      txt(v.recipeNote, left, doc.y + 2, { size: 9, width: width * 0.7 });
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    const line = `${title} · ${d.org[0] ?? ''} · ${productLine}`;
    const fy = doc.page.height - mm(11);
    face(doc, 'text', line).fontSize(7.5).fillColor(C.muted).text(line, left, fy, { width: width * 0.8, lineBreak: false, ellipsis: true });
    doc.font('text').text(`Seite ${i + 1} von ${range.count}`, left + width * 0.8, fy, { width: width * 0.2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
