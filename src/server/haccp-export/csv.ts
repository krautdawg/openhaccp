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
export const CSV_HEADER = ['Nr.', 'Messzeit', 'Speicherzeit', 'Nachgetragen', 'Vorlage', 'Version', 'Gerät', 'Werte', 'Grenzwerte', 'Ergebnis', 'Sofortmaßnahme', 'Korrigiert Nr.', 'Korrekturgrund', 'Ersetzt durch Korrektur', 'Person', 'Standort', 'Bereich', 'Bemerkung', 'Erfassung', 'Gerätezeit-Abweichung (min)', 'Temperatur (°C)', 'Hash'];

/** One row in typed cells: numbers stay numbers, the two times are local date cells. CSV and XLSX share it. */
function cells(r: ExportRow, timeZone: string): XlsxCell[] {
  const at = (d: Date) => ({ date: localDay(d, timeZone), time: dateTime(d, timeZone).slice(-5) });
  return [r.seq, at(r.performedAt), at(r.recordedAt), r.late ? 'ja' : 'nein', r.templateName, r.templateVersion, r.equipmentName, r.values, r.limits, OUTCOME[r.outcome], r.correctiveAction, r.correction?.seq ?? null, r.correction?.reason, r.superseded ? 'ja' : 'nein', r.performer, r.site, r.area, r.note, CAPTURE_MODE[r.capture], r.skewMinutes, r.temperature, r.hash];
}

const csvText = (c: XlsxCell) => (c && typeof c === 'object' ? `${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.${c.date.slice(0, 4)}${c.time ? ` ${c.time}` : ''}` : typeof c === 'number' ? String(c).replace('.', ',') : c);

/** Every entry of the range (replaced ones too, so the numbers have no gaps): UTF-8 with BOM, semicolons, CRLF. */
export function entriesCsv(rows: ExportRow[], timeZone: string) {
  const lines = rows.map((r) => cells(r, timeZone).map((c) => (typeof c === 'number' ? csvText(c) : csvCell(csvText(c)))).join(';'));
  return `\uFEFF${[CSV_HEADER.join(';'), ...lines].join('\r\n')}\r\n`;
}

/** The same rows and columns as one XLSX sheet. */
export const entriesXlsx = (rows: ExportRow[], timeZone: string) => writeXlsx('Einträge', CSV_HEADER, rows.map((r) => cells(r, timeZone)));
