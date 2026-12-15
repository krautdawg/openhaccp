import { OUTCOME } from '../../shared/haccp/labels.ts';
import { dateTime, type ExportRow } from './data.ts';

/** A cell for spreadsheets: quoted when needed; a leading = + - @ is defused so no formula runs on opening. */
export function csvCell(v: string | number | boolean | null | undefined) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = ['Nr.', 'Messzeit', 'Speicherzeit', 'Nachgetragen', 'Vorlage', 'Version', 'Gerät', 'Werte', 'Grenzwerte', 'Ergebnis', 'Sofortmaßnahme', 'Korrigiert Nr.', 'Korrekturgrund', 'Ersetzt durch Korrektur', 'Person', 'Hash'];

/** Every entry of the range (replaced ones too, so the numbers have no gaps): UTF-8 with BOM, semicolons, CRLF. */
export function entriesCsv(rows: ExportRow[], timeZone: string) {
  const lines = rows.map((r) =>
    [r.seq, dateTime(r.performedAt, timeZone), dateTime(r.recordedAt, timeZone), r.late ? 'ja' : 'nein', r.templateName, r.templateVersion, r.equipmentName, r.values, r.limits, OUTCOME[r.outcome], r.correctiveAction, r.correction?.seq, r.correction?.reason, r.superseded ? 'ja' : 'nein', r.performer, r.hash].map(csvCell).join(';'),
  );
  return `\uFEFF${[CSV_HEADER.join(';'), ...lines].join('\r\n')}\r\n`;
}
