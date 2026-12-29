import PDFDocument from 'pdfkit';
import { sql } from 'kysely';
import { BRAND } from '../../shared/brand.ts';
import type { Entry } from '../../shared/haccp/checks.ts';
import { templateDefinition, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { formatDate } from '../../shared/haccp/format.ts';
import type { UiLang } from '../../shared/lang.ts';
import { captureMarksIn, formatValueIn, labelIn, limitTextIn, textsIn } from '../haccp-export/lang.ts';
import { OUTCOME, VIA } from '../../shared/haccp/labels.ts';
import type { Db } from '../db.ts';
import { MAX_PNG_PIXELS, pngPixels } from '../files/png.ts';
import { getBlob } from '../files/store.ts';
import { dateTime } from '../haccp-export/data.ts';
import { loadEntry } from '../haccp/query.ts';
import { demoWatermark, drawMark, face, PDF_COLOURS as C, registerBrandFonts } from './brand.ts';

export interface EntryDoc {
  org: string;
  timeZone: string;
  demo: boolean;
  entry: Entry;
  definition: TemplateDefinition;
  templateVersion: number;
  siteName: string | null;
  areaName: string | null;
  deviation: { status: 'open' | 'closed'; summary: string; close_note: string | null; closed_at: Date | null } | null;
  findings: { title: string; status: 'open' | 'done'; due_on: string | null; responsible: string | null; done_note: string | null }[];
  correctedBySeq: number | null;
  correctsSeq: number | null;
  /** Photo and signature files by id; PNG and JPEG are drawn as thumbnails. */
  images: Map<string, { bytes: Buffer; mime: string }>;
  /** Language of the sheet; German when missing. */
  lang?: UiLang;
}

/** Everything the entry PDF shows for one entry of the organisation, or null when there is none. */
export async function loadEntryDoc(db: Db, organizationId: string, id: string, demo: boolean, lang: UiLang = 'de'): Promise<EntryDoc | null> {
  const entry = await loadEntry(db, organizationId, id);
  if (!entry) return null;
  const [o, version, site, area, dev, findings, newer, original] = await Promise.all([
    db.selectFrom('organization').select(['name', 'is_demo', 'time_zone']).where('id', '=', organizationId).executeTakeFirstOrThrow(),
    db.selectFrom('check_template_version').select(['version', 'definition']).where('id', '=', entry.templateVersionId).executeTakeFirstOrThrow(),
    entry.siteId ? db.selectFrom('site').select('name').where('id', '=', entry.siteId).executeTakeFirst() : undefined,
    // Area of the unit, else of the template (as the record filter).
    db
      .selectFrom('check_entry as e')
      .innerJoin('check_template as t', 't.id', 'e.template_id')
      .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
      .innerJoin('area as a', (j) => j.on('a.id', '=', sql<string>`coalesce(q.area_id, t.area_id)`))
      .select('a.name')
      .where('e.id', '=', id)
      .executeTakeFirst(),
    db.selectFrom('deviation').select(['status', 'summary', 'close_note', 'closed_at']).where('entry_id', '=', id).executeTakeFirst(),
    db.selectFrom('finding').select(['title', 'status', 'due_on', 'responsible', 'done_note']).where('entry_id', '=', id).orderBy('created_at').execute(),
    entry.correctedByEntryId ? db.selectFrom('check_entry').select('seq').where('id', '=', entry.correctedByEntryId).executeTakeFirst() : undefined,
    entry.correctsEntryId ? db.selectFrom('check_entry').select('seq').where('id', '=', entry.correctsEntryId).executeTakeFirst() : undefined,
  ]);
  const definition = templateDefinition.parse(version.definition);
  // Photos and signatures of the entry and of its immediate action; only files of this organisation.
  const fileIds = [...definition.fields.filter((f) => f.type === 'photo' || f.type === 'signature').map((f) => entry.values[f.key]), entry.correctiveAction?.photoFileId].filter((v): v is string => typeof v === 'string');
  const files = fileIds.length ? await db.selectFrom('file').select(['id', 'sha256', 'mime_type']).where('organization_id', '=', organizationId).where('purpose', '=', 'signature').where('id', 'in', fileIds).execute() : [];
  const images = new Map<string, { bytes: Buffer; mime: string }>();
  // pdfkit looks at the bytes, not the type, and unpacks all PNGs of a sheet at once: they share one limit.
  let room = MAX_PNG_PIXELS;
  for (const f of files) {
    const bytes = await getBlob(f.sha256);
    if (bytes[0] === 0x89) {
      const pixels = await pngPixels(bytes);
      if (pixels === null || pixels > room) continue;
      room -= pixels;
    }
    images.set(f.id, { bytes, mime: f.mime_type });
  }
  return {
    org: o.name,
    timeZone: o.time_zone,
    demo: demo || o.is_demo,
    entry,
    definition,
    templateVersion: version.version,
    siteName: site?.name ?? null,
    areaName: area?.name ?? null,
    deviation: dev ?? null,
    findings,
    correctedBySeq: newer ? Number(newer.seq) : null,
    correctsSeq: original ? Number(original.seq) : null,
    images,
    lang,
  };
}

export interface Row {
  label: string;
  value: string;
  /** Grey line under the value: limit and legal basis. */
  sub?: string;
  /** Word printed after the value and in red, e.g. "nicht erfüllt" (never colour alone). */
  flag?: string;
  /** A heading of the template inside the values. */
  subheading?: boolean;
}
export interface Section {
  heading: string;
  rows: Row[];
}
export interface EntryContent {
  title: string;
  subtitle: string;
  result: string;
  marks: string[];
  sections: Section[];
  /** Files to draw as thumbnails, in order. */
  thumbs: { label: string; id: string }[];
}

/** What the sheet says, as plain text (tested without parsing the PDF). */
export function entryContent(d: EntryDoc): EntryContent {
  const lang = d.lang ?? 'de';
  const t = textsIn(lang);
  const e = d.entry;
  const at = (iso: string) => dateTime(new Date(iso), d.timeZone);
  const marks = [
    e.late ? t('entry.late') : '',
    d.correctsSeq !== null ? t('entry.corrects', { seq: d.correctsSeq, reason: e.correctionReason ? t('entry.correctsReason', { reason: e.correctionReason }) : '' }) : '',
    d.correctedBySeq !== null ? t('entry.correctedBy', { seq: d.correctedBySeq }) : '',
    ...captureMarksIn(lang, e.capture),
  ].filter(Boolean);

  const who: Row[] = [
    { label: t('entry.measured'), value: at(e.performedAt) },
    { label: t('entry.saved'), value: `${at(e.recordedAt)}${e.late ? t('entry.savedLate') : ''}` },
    { label: t('entry.measuredBy'), value: e.performerLabel ?? e.recordedBy },
    { label: t('entry.via'), value: `${labelIn(lang, 'via', VIA, e.via)} (${e.recordedBy})` },
    ...(e.capture?.queuedAt ? [{ label: t('entry.queued'), value: at(e.capture.queuedAt) }] : []),
    ...(d.siteName ? [{ label: t('entry.site'), value: d.siteName }] : []),
    ...(d.areaName ? [{ label: t('entry.area'), value: d.areaName }] : []),
  ];

  const checks = new Map(e.evaluation.checks.filter((c) => !c.rule).map((c) => [c.field, c]));
  const thumbs: EntryContent['thumbs'] = [];
  const values: Row[] = [];
  for (const f of d.definition.fields) {
    if (f.type === 'info') continue;
    if (f.type === 'heading') {
      values.push({ label: f.label, value: '', subheading: true });
      continue;
    }
    const v = e.values[f.key];
    if (v === undefined || v === null) {
      values.push({ label: f.label, value: '–' });
      continue;
    }
    if ((f.type === 'photo' || f.type === 'signature') && typeof v === 'string') {
      thumbs.push({ label: f.label, id: v });
      values.push({ label: f.label, value: d.images.has(v) ? t('entry.seeBelow', { value: formatValueIn(lang, f, v) }) : formatValueIn(lang, f, v) });
      continue;
    }
    const c = checks.get(f.key);
    const limit = c && (c.min !== null || c.max !== null) ? t('entry.limit', { limit: limitTextIn(lang, { min: c.min, max: c.max, unit: c.unit }) }) : c?.expected !== undefined && c?.expected !== null ? t('entry.expected', { value: t(c.expected ? 'exp.yes' : 'exp.no') }) : '';
    const sub = [limit, c?.basis ? t('entry.basis', { basis: c.basis }) : ''].filter(Boolean).join(' · ');
    values.push({ label: f.label, value: formatValueIn(lang, f, v), sub: sub || undefined, flag: c && !c.ok ? t('entry.notMet') : undefined });
  }
  for (const c of e.evaluation.checks.filter((x) => x.rule === 'max_duration')) {
    values.push({ label: c.label, value: t('entry.minutes', { n: String(c.value ?? '–') }), sub: c.max !== null ? `${t('exp.limit.max', { max: t('entry.minutes', { n: c.max }) })}${c.basis ? ` · ${t('entry.basis', { basis: c.basis })}` : ''}` : undefined, flag: c.ok ? undefined : t('entry.notMet') });
  }
  if (e.correctiveAction) {
    values.push({ label: t('entry.action'), value: e.correctiveAction.text });
    if (e.correctiveAction.photoFileId) thumbs.push({ label: t('entry.actionPhoto'), id: e.correctiveAction.photoFileId });
  }
  if (e.note) values.push({ label: t('entry.note'), value: e.note });

  const sections: Section[] = [{ heading: t('entry.when'), rows: who }, { heading: t('entry.values'), rows: values }];
  if (d.deviation) {
    sections.push({
      heading: t('entry.deviation'),
      rows: [
        { label: t('entry.what'), value: d.deviation.summary },
        { label: t('entry.state'), value: d.deviation.status === 'open' ? t('entry.open') : t('entry.closed', { at: d.deviation.closed_at ? ` ${dateTime(d.deviation.closed_at, d.timeZone)}` : '' }) },
        ...(d.deviation.close_note ? [{ label: t('entry.closing'), value: d.deviation.close_note }] : []),
      ],
    });
  }
  if (d.findings.length) {
    sections.push({
      heading: t('entry.findings', { n: d.findings.length }),
      rows: d.findings.map((f) => ({
        label: f.title,
        value: f.status === 'done' ? t('entry.findingDone', { note: f.done_note ?? '' }) : t('entry.findingOpen', { due: f.due_on ? t('entry.findingDue', { date: formatDate(f.due_on) }) : '' }),
        sub: f.responsible ? t('entry.responsible', { name: f.responsible }) : undefined,
      })),
    });
  }
  sections.push({
    heading: t('entry.checksum'),
    rows: [
      { label: t('entry.seq'), value: String(e.seq) },
      { label: t('entry.hash'), value: e.hash, sub: t('entry.hashNote') },
    ],
  });
  return {
    title: `${e.templateName ?? t('entry.fallbackTitle')}${e.equipmentName ? `: ${e.equipmentName}` : ''}`,
    subtitle: t('entry.subtitle', { seq: e.seq, version: d.templateVersion }),
    result: labelIn(lang, 'outcome', OUTCOME, e.outcome),
    marks,
    sections,
    thumbs: thumbs.filter((t) => /^image\/(png|jpeg)$/.test(d.images.get(t.id)?.mime ?? '')),
  };
}

const mm = (v: number) => (v * 72) / 25.4;
const THUMB = mm(45);

/**
 * One entry as an A4 portrait sheet (spec check-record, Eintrags-PDF): what, when, who, every field in the template's
 * order with headings and "trifft nicht zu" reasons, the applied limits with their legal basis, marks as words,
 * deviation or findings, photos as thumbnails, number and hash.
 */
export function renderEntry(d: EntryDoc): Promise<Buffer> {
  const k = entryContent(d);
  const t = textsIn(d.lang ?? 'de');
  const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: mm(18), left: mm(18), right: mm(18), bottom: mm(22) }, info: { Title: t('entry.docTitle', { title: k.title, seq: d.entry.seq }), Author: d.org, Creator: BRAND.name } });
  registerBrandFonts(doc);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.on('pageAdded', () => {
    if (d.demo) demoWatermark(doc);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };

  // Head: mark, title, number, business, over an ink rule.
  if (d.demo) demoWatermark(doc);
  const top = doc.page.margins.top;
  drawMark(doc, left, top, 30);
  face(doc, 'bold', k.title).fontSize(16).fillColor(C.ink).text(k.title, left + 40, top, { width: width * 0.6 });
  face(doc, 'text', k.subtitle).fontSize(9).fillColor(C.muted).text(k.subtitle, left + 40, doc.y + 1, { width: width * 0.6 });
  const leftEnd = doc.y;
  face(doc, 'bold', d.org).fontSize(11).fillColor(C.ink).text(d.org, left + width * 0.6, top + 2, { width: width * 0.4, align: 'right' });
  doc.y = Math.max(leftEnd, doc.y, top + 30) + 10;
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(1.2).strokeColor(C.rule).stroke();
  doc.y += 10;

  // Result and marks as words.
  const result = t('entry.result', { result: k.result });
  face(doc, 'bold', result).fontSize(13).fillColor(d.entry.outcome === 'deviation' ? C.danger : C.ink).text(result, left, doc.y, { width });
  if (k.marks.length) {
    const m = t('entry.marks', { marks: k.marks.join(' · ') });
    face(doc, 'text', m).fontSize(9.5).fillColor(C.ink).text(m, left, doc.y + 2, { width });
  }
  doc.y += 8;

  const lw = width * 0.34;
  const vw = width - lw;
  for (const s of k.sections) {
    ensure(48);
    doc.y += 8;
    face(doc, 'bold', s.heading).fontSize(12).fillColor(C.ink).text(s.heading, left, doc.y, { width });
    doc.y += 3;
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.8).strokeColor(C.rule).stroke();
    doc.y += 5;
    for (const r of s.rows) {
      if (r.subheading) {
        ensure(34);
        doc.y += 4;
        face(doc, 'bold', r.label).fontSize(10.5).fillColor(C.ink).text(r.label, left, doc.y, { width });
        doc.y += 4;
        continue;
      }
      const val = r.flag ? `${r.value} (${r.flag})` : r.value;
      const h = Math.max(
        face(doc, 'text', r.label).fontSize(9.5).heightOfString(r.label, { width: lw - 6 }),
        face(doc, 'text', val).fontSize(9.5).heightOfString(val, { width: vw }) + (r.sub ? face(doc, 'text', r.sub).fontSize(8).heightOfString(r.sub, { width: vw }) + 2 : 0),
      );
      ensure(h + 8);
      const y = doc.y;
      face(doc, 'text', r.label).fontSize(9.5).fillColor(C.muted).text(r.label, left, y, { width: lw - 6 });
      face(doc, r.flag ? 'bold' : 'text', val).fontSize(9.5).fillColor(r.flag ? C.danger : C.ink).text(val, left + lw, y, { width: vw });
      if (r.sub) face(doc, 'text', r.sub).fontSize(8).fillColor(C.muted).text(r.sub, left + lw, doc.y + 2, { width: vw });
      doc.y = y + h + 4;
      doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.4).strokeColor(C.line).stroke();
      doc.y += 4;
    }
    // Photos sit right after the values they belong to.
    if (s.heading === t('entry.values') && k.thumbs.length) {
      ensure(THUMB + 30);
      doc.y += 6;
      let x = left;
      // Opened once each: pdfkit unpacks a buffer again every time it is drawn. Its types miss openImage.
      const open = doc as unknown as { openImage(b: Buffer): Buffer };
      const pictures = new Map([...new Set(k.thumbs.map((t) => t.id))].map((id) => [id, open.openImage(d.images.get(id)!.bytes)]));
      for (const t of k.thumbs) {
        if (x + THUMB > left + width + 1) {
          x = left;
          doc.y += THUMB + 20;
          ensure(THUMB + 20);
        }
        const y = doc.y;
        doc.image(pictures.get(t.id)!, x, y, { fit: [THUMB, THUMB], align: 'center', valign: 'center' });
        doc.rect(x, y, THUMB, THUMB).lineWidth(0.4).strokeColor(C.line).stroke();
        face(doc, 'text', t.label).fontSize(8).fillColor(C.muted).text(t.label, x, y + THUMB + 3, { width: THUMB, lineBreak: false, ellipsis: true });
        doc.y = y;
        x += THUMB + mm(6);
      }
      doc.y += THUMB + 20;
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // The footer sits inside the bottom margin; without this pdfkit would start a new page for it.
    doc.page.margins.bottom = 0;
    const line = t('entry.footer', { organisation: d.org, seq: d.entry.seq, product: t('pdf.productLine', { brand: BRAND.name }) });
    const fy = doc.page.height - mm(12);
    face(doc, 'text', line).fontSize(7.5).fillColor(C.muted).text(line, left, fy, { width: width * 0.8, lineBreak: false, ellipsis: true });
    doc.font('text').text(t('pdf.page', { n: i + 1, total: range.count }), left + width * 0.8, fy, { width: width * 0.2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
