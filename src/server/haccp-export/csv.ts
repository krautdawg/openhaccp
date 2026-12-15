import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';
import { CAPTURE_MODE, OUTCOME } from '../../shared/haccp/labels.ts';
import { localDay } from '../haccp/due.ts';
import { dateTime, type ExportRow } from './data.ts';
import { writeXlsx, type XlsxCell } from './xlsx.ts';

/** A cell for spreadsheets: quoted when needed; a leading = + - @ is defused so no formula runs on opening. */
export function csvCell(v: string | number | boolean | null | undefined) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// The wave-2 columns sit before the hash, so the hash stays last.
const HEADER_KEYS = ['csv.nr', 'csv.performedAt', 'csv.recordedAt', 'csv.late', 'csv.template', 'csv.version', 'csv.unit', 'csv.values', 'csv.limits', 'csv.result', 'csv.action', 'csv.correctsNr', 'csv.correctionReason', 'csv.superseded', 'csv.person', 'csv.site', 'csv.area', 'csv.note', 'csv.capture', 'csv.skew', 'csv.temperature', 'csv.hash'] as const;
/** Column heads in a language; the cells below stay the same in every language, so a program reads them alike. */
export const csvHeader = (lang: UiLang = 'de') => HEADER_KEYS.map((k) => msg(lang, k));
export const CSV_HEADER = csvHeader('de');

/** One row in typed cells: numbers stay numbers, the two times are local date cells. CSV and XLSX share it. */
function cells(r: ExportRow, timeZone: string): XlsxCell[] {
  const at = (d: Date) => ({ date: localDay(d, timeZone), time: dateTime(d, timeZone).slice(-5) });
  return [r.seq, at(r.performedAt), at(r.recordedAt), r.late ? 'ja' : 'nein', r.templateName, r.templateVersion, r.equipmentName, r.values, r.limits, OUTCOME[r.outcome], r.correctiveAction, r.correction?.seq ?? null, r.correction?.reason, r.superseded ? 'ja' : 'nein', r.performer, r.site, r.area, r.note, CAPTURE_MODE[r.capture], r.skewMinutes, r.temperature, r.hash];
}

const csvText = (c: XlsxCell) => (c && typeof c === 'object' ? `${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.${c.date.slice(0, 4)}${c.time ? ` ${c.time}` : ''}` : typeof c === 'number' ? String(c).replace('.', ',') : c);

/** Every entry of the range (replaced ones too, so the numbers have no gaps): UTF-8 with BOM, semicolons, CRLF. */
export function entriesCsv(rows: ExportRow[], timeZone: string, lang: UiLang = 'de') {
  const lines = rows.map((r) => cells(r, timeZone).map((c) => (typeof c === 'number' ? csvText(c) : csvCell(csvText(c)))).join(';'));
  return `\uFEFF${[csvHeader(lang).join(';'), ...lines].join('\r\n')}\r\n`;
}

/** The same rows and columns as one XLSX sheet. */
export const entriesXlsx = (rows: ExportRow[], timeZone: string, lang: UiLang = 'de') => writeXlsx(msg(lang, 'csv.sheet'), csvHeader(lang), rows.map((r) => cells(r, timeZone)));
