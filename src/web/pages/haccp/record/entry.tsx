import { Clock, CloudOff, CopyCheck, MessageSquareText, PenLine, Thermometer, Timer } from 'lucide-react';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import type { EvaluationCheck } from '../../../../shared/haccp/fields.ts';
import { captureMarks, formatMinutes, formatNumber, formatTemp } from '../../../../shared/haccp/format.ts';

/** Shared bits of Protokoll and Abweichungen (lane L3). */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const dateTimeOf = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Local calendar day of an instant, "YYYY-MM-DD". */
export const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA').format(new Date(iso));
export const dayHead = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** A judged value as text: "9,1 °C", "Ja", "135 Min.". */
export function checkValue(c: EvaluationCheck) {
  if (c.rule === 'max_duration' && typeof c.value === 'number') return formatMinutes(c.value);
  if (typeof c.value === 'number') return c.unit === '°C' ? formatTemp(c.value) : formatNumber(c.value, c.unit);
  if (typeof c.value === 'boolean') return c.value ? 'Ja' : 'Nein';
  return c.value === null ? '–' : String(c.value);
}

/** One line of what was measured, for lists: judged values first, otherwise the plain values. */
export function valuesLine(e: Entry) {
  if (e.evaluation.checks.length) return e.evaluation.checks.map((c) => `${c.label} ${checkValue(c)}`).join(' · ');
  return Object.values(e.values)
    .map((v) => (typeof v === 'boolean' ? (v ? 'Ja' : 'Nein') : typeof v === 'number' ? formatNumber(v, null) : v && typeof v === 'object' && 'name' in v ? String(v.name) : typeof v === 'string' && UUID.test(v) ? 'Datei' : String(v)))
    .filter(Boolean)
    .join(' · ');
}

/** Icon of a capture mark (the word comes from captureMarks, shared with CSV and PDF). */
const markIcon = (m: string) => (m === 'offline erfasst' ? CloudOff : m === 'Fühler' ? Thermometer : m.startsWith('Gerätezeit') ? Timer : CopyCheck);

/** "nachgetragen", "korrigiert", "offline erfasst", "Fühler", "Gerätezeit weicht ab" as icon plus word. */
export function EntryMarks({ e }: { e: Entry }) {
  const capture = captureMarks(e.capture);
  if (!e.late && !e.correctedByEntryId && !e.correctsEntryId && !capture.length) return null;
  return (
    <span className="rec-marks">
      {e.late && <span className="rec-mark" data-s="late"><Clock size={14} strokeWidth={2.5} aria-hidden />nachgetragen</span>}
      {e.correctedByEntryId && <span className="rec-mark"><PenLine size={14} strokeWidth={2.5} aria-hidden />korrigiert, gilt nicht mehr</span>}
      {e.correctsEntryId && <span className="rec-mark"><PenLine size={14} strokeWidth={2.5} aria-hidden />Korrektur</span>}
      {capture.map((m) => {
        const Icon = markIcon(m);
        return <span className="rec-mark" key={m}><Icon size={14} strokeWidth={2.5} aria-hidden />{m}</span>;
      })}
    </span>
  );
}

/** The free remark of the person capturing, one line in lists. */
export function EntryNote({ note }: { note: string | null }) {
  if (!note) return null;
  return <span className="rec-note"><MessageSquareText size={14} strokeWidth={2.5} aria-hidden />{note}</span>;
}
