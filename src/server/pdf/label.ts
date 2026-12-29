import PDFDocument from 'pdfkit';
import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { parseMarks, type TextRun } from '../../shared/labels/ingredient.ts';
import { nutritionRows, NUTRITION_HEADING, type LabelContent, type LabelDraft, type LabelSizes } from '../../shared/labels/label.ts';
import { msg } from '../lang/index.ts';
import { brandCovers, face, registerBrandFonts } from './brand.ts';

/**
 * Food labels in their real size and on A4 sheets (design.md §5, Etikett). Letter heights are measured in the embedded
 * fonts: at least 1.2 mm x-height (0.9 mm below 80 cm², Art. 13(2) and (3)) and 2 to 6 mm digits for the net quantity.
 */
const mm = (v: number) => (v * 72) / 25.4;
const MARGIN = mm(2);
const LINE = 1.2;
const BASELINE = 0.93;
const START_PT = 9;

type Doc = InstanceType<typeof PDFDocument>;
type Weight = 'text' | 'bold';
interface Metrics { x: number; digit: number }
interface GlyphFont { unitsPerEm: number; xHeight: number; glyphForCodePoint(cp: number): { bbox: { maxY: number } }; hasGlyphForCodePoint(cp: number): boolean; layout(text: string): { advanceWidth: number } }

function newDoc(size: [number, number] | 'A4', title: string) {
  const doc = new PDFDocument({ size, margin: 0, autoFirstPage: false, info: { Title: title, Creator: BRAND.name } });
  registerBrandFonts(doc);
  return doc;
}

let fonts: Record<string, Metrics & { font: GlyphFont }> | undefined;
/** The four font files with x-height and lowest digit in em. Only the files stay in memory: pdfkit's own cache keeps every word it ever measured. */
function fontFiles() {
  if (fonts) return fonts;
  const doc = newDoc([100, 100], '');
  return (fonts = Object.fromEntries(['text', 'bold', 'text-fb', 'bold-fb'].map((name) => {
    const f = (doc.font(name) as unknown as { _font: { font: GlyphFont } })._font.font;
    return [name, { font: f, x: f.xHeight / f.unitsPerEm, digit: Math.min(...[...'0123456789'].map((d) => f.glyphForCodePoint(d.charCodeAt(0)).bbox.maxY)) / f.unitsPerEm }];
  })));
}

/** Characters of a text that the font it is set in does not have; without a glyph the label would show an empty box. */
export function noGlyph(text: string): string[] {
  const all = fontFiles();
  return [...new Set(text.split(/\s+/).flatMap((word) => {
    const { font } = all[brandCovers(word) ? 'text' : 'text-fb']!;
    return [...word].filter((ch) => !font.hasGlyphForCodePoint(ch.codePointAt(0)!));
  }))].map((ch) => (/\p{C}/u.test(ch) ? `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` : ch));
}

interface Piece { text: string; bold: boolean; /** Width at 1 pt. */ em: number }
/** Widths and words of one label: each is measured once at 1 pt and scaled. Lives as long as the layout of that label. */
function measurer() {
  const all = fontFiles();
  const widths = new Map<string, number>();
  const words = new Map<string, Piece[][]>();
  const em = (text: string, bold: boolean) => {
    const name = `${bold ? 'bold' : 'text'}${brandCovers(text) ? '' : '-fb'}`;
    const key = name + text;
    let w = widths.get(key);
    if (w === undefined) widths.set(key, (w = all[name]!.font.layout(text).advanceWidth / all[name]!.font.unitsPerEm));
    return w;
  };
  // „4,6 g“ and „18 %“ stay on one line.
  const tied = (t: string) => t.replace(/(?<=\d) (?=(k?g|kJ|kcal|%)(?!\p{L}))/gu, '\u00a0');
  return {
    em,
    words(runs: TextRun[]) {
      const key = runs.map((r) => `${r.bold ? 1 : 0}${r.text}`).join('\u0001');
      const known = words.get(key);
      if (known) return known;
      const out: Piece[][] = [[]];
      for (const r of runs) tied(r.text.replace(/\s+/g, ' ')).split(' ').forEach((part, i) => {
        if (i) out.push([]);
        const text = part.replaceAll('\u00a0', ' ');
        if (part) out.at(-1)!.push({ text, bold: r.bold, em: em(text, r.bold) });
      });
      const filled = out.filter((w) => w.length);
      words.set(key, filled);
      return filled;
    },
  };
}
type Measurer = ReturnType<typeof measurer>;

export interface LabelInput { content: LabelContent; draft: Pick<LabelDraft, 'widthMm' | 'heightMm' | 'largestSurfaceCm2' | 'netQuantityG'>; dateText: string; lot: string | null }
interface Item { text: string; weight: Weight; size: number; x: number; y: number }
interface Rule { x1: number; x2: number; y: number }
export interface LabelLayout { widthMm: number; heightMm: number; items: Item[]; rules: Rule[]; sizes: LabelSizes; /** null when everything fits. */ missingMm: number | null; /** Smallest letter heights on this label. */ xHeightMm: number; digitMm: number }

/** Smallest digits of the net quantity (FPackV § 38(2)). */
export const digitMinimum = (g: number) => (g <= 50 ? 2 : g <= 200 ? 3 : g <= 1000 ? 4 : 6);
export const xMinimum = (surface: number | null) => (surface !== null && surface < 80 ? 0.9 : 1.2);

/** Lines of `runs` in `width`; a word may change its weight („**Weizen**mehl“) and only breaks, with a hyphen, when it is wider than the line. */
function wrap(m: Measurer, runs: TextRun[], size: number, width: number): { text: string; weight: Weight; x: number }[][] {
  const space = m.em(' ', false) * size;
  const lines: { text: string; weight: Weight; x: number }[][] = [[]];
  let x = 0;
  const put = (text: string, bold: boolean, w: number) => {
    lines.at(-1)!.push({ text, weight: bold ? 'bold' : 'text', x });
    x += w;
  };
  const next = () => {
    lines.push([]);
    x = 0;
  };
  for (const word of m.words(runs)) {
    const total = word.reduce((s, r) => s + r.em, 0) * size;
    if (x > 0 && x + space + total > width) next();
    else if (x > 0) x += space;
    if (total <= width) {
      for (const r of word) put(r.text, r.bold, r.em * size);
      continue;
    }
    word.forEach((r, i) => {
      const chars = [...r.text];
      const hyphen = m.em('-', r.bold) * size;
      let part = '';
      let w = 0;
      chars.forEach((ch, n) => {
        const cw = m.em(ch, r.bold) * size;
        const last = i === word.length - 1 && n === chars.length - 1;
        // Room for the hyphen stays free, so that it never crosses the edge.
        if (x + w + cw + (last ? 0 : hyphen) > width && x + w > 0) {
          const before = part.at(-1) ?? lines.at(-1)!.at(-1)?.text.at(-1) ?? '';
          const cut = /\p{L}/u.test(before) && /\p{L}/u.test(ch) ? '-' : '';
          if (part + cut) put(part + cut, r.bold, 0);
          next();
          part = '';
          w = 0;
        }
        part += ch;
        w += cw;
      });
      if (part) put(part, r.bold, m.em(part, r.bold) * size);
    });
  }
  return lines;
}

function attempt(m: Measurer, d: LabelInput, base: number, netPt: number, linear: boolean) {
  const c = d.content;
  const width = mm(d.draft.widthMm) - 2 * MARGIN;
  const items: Item[] = [];
  const rules: Rule[] = [];
  const gap = base * 0.35;
  let y = MARGIN;
  let fits = true;
  const block = (runs: TextRun[], size = base) => {
    if (!runs.some((r) => r.text.trim())) return;
    for (const line of wrap(m, runs, size, width)) {
      for (const p of line) items.push({ text: p.text, weight: p.weight, size, x: MARGIN + p.x, y: y + size * BASELINE });
      y += size * LINE;
    }
    y += gap;
  };
  const plain = (text: string, bold = false): TextRun[] => [{ text, bold }];
  const namePt = base * 1.4;

  // Name, share, origin and net quantity stand together (Art. 13(5)).
  block(plain(c.name, true), namePt);
  block(plain([c.nameAddition, ...c.shares].filter(Boolean).join(', ')));
  block(plain(c.origin));
  block(plain(c.netQuantity, true), netPt);
  block(parseMarks(c.ingredients));
  block(plain(c.precaution));
  if (c.nutrition) {
    const rows = nutritionRows(c.nutrition);
    if (linear) block([{ text: `${NUTRITION_HEADING}:`, bold: true }, { text: ` ${rows.map((r) => `${r.label} ${r.value}`).join('; ')}`, bold: false }]);
    else {
      block(plain(NUTRITION_HEADING, true));
      y -= gap;
      for (const r of rows) {
        rules.push({ x1: MARGIN, x2: MARGIN + width, y });
        const indent = r.sub ? base * 0.8 : 0;
        const vw = m.em(r.value, false) * base;
        if (indent + m.em(r.label, false) * base + base * 0.6 + vw > width) fits = false;
        items.push({ text: r.label, weight: 'text', size: base, x: MARGIN + indent, y: y + base * (BASELINE + 0.05) }, { text: r.value, weight: 'text', size: base, x: MARGIN + width - vw, y: y + base * (BASELINE + 0.05) });
        y += base * (LINE + 0.1);
      }
      rules.push({ x1: MARGIN, x2: MARGIN + width, y });
      y += gap;
    }
  }
  for (const s of c.extraStatements) block(plain(s));
  block(plain(c.storage));
  block(plain(c.usage));
  block(plain([d.dateText, d.lot].filter(Boolean).join('   '), true));
  block(plain(c.operator));
  return { items, rules, over: y - gap - (mm(d.draft.heightMm) - MARGIN), fits, namePt };
}

/** Starts large and shrinks to the smallest allowed size: first with the table, then with the values in a row (Art. 34(2)). */
export function layoutLabel(d: LabelInput): LabelLayout {
  const of = fontFiles();
  const m = measurer();
  const all = [...Object.values(d.content).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : [])), d.dateText, d.lot ?? ''].join('');
  // One character outside the brand font: measure with the smaller letters of both fonts.
  const used = brandCovers(all) ? [of.text!, of.bold!] : Object.values(of);
  const x = Math.min(...used.map((f) => f.x));
  const digit = Math.min(...used.map((f) => f.digit));
  const up = (v: number) => Math.ceil(v * 100 - 1e-6) / 100;
  const minPt = up(mm(xMinimum(d.draft.largestSurfaceCm2)) / x);
  const minNet = up(mm(digitMinimum(d.draft.netQuantityG ?? 0)) / digit);
  const sizes: number[] = [];
  for (let s = START_PT; s > minPt; s = Math.round((s - 0.1) * 10) / 10) sizes.push(s);
  sizes.push(minPt);
  let last: ReturnType<typeof attempt> | undefined;
  let chosen = { base: minPt, linear: !!d.content.nutrition };
  search: for (const linear of d.content.nutrition ? [false, true] : [false]) for (const base of sizes) {
    last = attempt(m, d, base, Math.max(minNet, base), linear);
    if (last.fits && last.over <= 0.01) {
      chosen = { base, linear };
      break search;
    }
  }
  const r = last!;
  const netPt = Math.max(minNet, chosen.base);
  return {
    widthMm: d.draft.widthMm, heightMm: d.draft.heightMm, items: r.items, rules: r.rules,
    sizes: { basePt: chosen.base, namePt: Math.round(r.namePt * 100) / 100, netPt, linear: chosen.linear },
    missingMm: r.over > 0.01 ? Math.ceil(((r.over * 25.4) / 72) * 10) / 10 : null,
    xHeightMm: (chosen.base * x * 25.4) / 72, digitMm: (netPt * digit * 25.4) / 72,
  };
}

function draw(doc: Doc, l: LabelLayout, ox: number, oy: number, watermark?: string) {
  const w = mm(l.widthMm);
  const h = mm(l.heightMm);
  if (watermark) {
    doc.font('bold').fontSize(100);
    const size = Math.min((Math.hypot(w, h) * 0.7 * 100) / doc.widthOfString(watermark), h * 0.5);
    const tw = doc.fontSize(size).widthOfString(watermark);
    doc.save().rect(ox, oy, w, h).clip().rotate((-Math.atan2(h, w) * 180) / Math.PI, { origin: [ox + w / 2, oy + h / 2] }).fillColor('#000').opacity(0.2)
      .text(watermark, ox + w / 2 - tw / 2, oy + h / 2 + size * 0.35, { lineBreak: false, baseline: 'alphabetic' }).restore().opacity(1);
  }
  for (const r of l.rules) doc.moveTo(ox + r.x1, oy + r.y).lineTo(ox + r.x2, oy + r.y).lineWidth(0.3).strokeColor('#000').stroke();
  for (const i of l.items) face(doc, i.weight, i.text).fontSize(i.size).fillColor('#000').text(i.text, ox + i.x, oy + i.y, { lineBreak: false, baseline: 'alphabetic' });
}

/**
 * The label once as a form object of the file; each copy only refers to it. pdfkit has no call for this, so its page
 * writes into the form while the label is drawn.
 */
function stamp(doc: Doc, l: LabelLayout, watermark?: string) {
  const page = doc.page as unknown as { content: unknown; resources: unknown; xobjects: Record<string, unknown> };
  const { content, resources } = page;
  const own = doc.ref({ ProcSet: ['PDF', 'Text'] });
  const form = doc.ref({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, mm(l.widthMm), mm(l.heightMm)], Resources: own });
  Object.assign(page, { content: form, resources: own });
  draw(doc, l, 0, 0, watermark);
  Object.assign(page, { content, resources });
  own.end(undefined);
  form.end(undefined);
  return (x: number, y: number) => {
    (doc.page as unknown as typeof page).xobjects.Label = form;
    doc.save().translate(x, y).addContent('/Label Do').restore();
  };
}

const SHEET = { w: 210, h: 297, margin: 10, gap: 4, ruler: 12 };
/** Labels per A4 sheet; 0 when not even one fits. */
export const perSheet = (w: number, h: number) => {
  const fit = (room: number, size: number) => Math.max(0, Math.floor((room + SHEET.gap + 1e-9) / (size + SHEET.gap)));
  const cols = fit(SHEET.w - 2 * SHEET.margin, w);
  const rows = fit(SHEET.h - 2 * SHEET.margin - SHEET.ruler, h);
  return { cols, rows, count: cols * rows };
};

export function renderLabels(l: LabelLayout, o: { title: string; copies: number; layout: 'single' | 'a4'; watermark?: string; lang?: UiLang }): Promise<Buffer> {
  const single = o.layout === 'single';
  const size: [number, number] | 'A4' = single ? [mm(l.widthMm), mm(l.heightMm)] : 'A4';
  const doc = newDoc(size, o.title);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const { cols, count } = perSheet(l.widthMm, l.heightMm);
  let put: ReturnType<typeof stamp> | undefined;
  for (let n = 0; n < o.copies; n++) {
    if (single) {
      doc.addPage({ size, margin: 0 });
      (put ??= stamp(doc, l, o.watermark))(0, 0);
      continue;
    }
    if (n % count === 0) {
      doc.addPage({ size, margin: 0 });
      // Ruler to check that the printer did not scale the page.
      const [x, y] = [mm(SHEET.margin), mm(SHEET.h - SHEET.margin)];
      doc.lineWidth(0.5).strokeColor('#000').moveTo(x, y).lineTo(x + mm(50), y).stroke();
      for (let i = 0; i <= 5; i++) doc.moveTo(x + mm(i * 10), y).lineTo(x + mm(i * 10), y - mm(i % 5 ? 1.5 : 3)).stroke();
      const t = msg(o.lang ?? 'de', 'foodLabel.ruler');
      face(doc, 'text', t).fontSize(8).fillColor('#000').text(t, x + mm(54), y, { lineBreak: false, baseline: 'alphabetic' });
    }
    const at = n % count;
    const x = mm(SHEET.margin + (at % cols) * (l.widthMm + SHEET.gap));
    const y = mm(SHEET.margin + Math.floor(at / cols) * (l.heightMm + SHEET.gap));
    // Cut marks at the corners, outside the label.
    doc.lineWidth(0.25).strokeColor('#000');
    for (const [cx, sx] of [[x, -1], [x + mm(l.widthMm), 1]] as const) for (const [cy, sy] of [[y, -1], [y + mm(l.heightMm), 1]] as const) {
      doc.moveTo(cx + sx * mm(0.4), cy).lineTo(cx + sx * mm(1.8), cy).stroke();
      doc.moveTo(cx, cy + sy * mm(0.4)).lineTo(cx, cy + sy * mm(1.8)).stroke();
    }
    (put ??= stamp(doc, l, o.watermark))(x, y);
  }
  doc.end();
  return done;
}
