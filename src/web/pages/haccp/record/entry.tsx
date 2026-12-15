import { Bot, Clock, CloudOff, CopyCheck, MessageSquareText, PenLine, Thermometer, Timer } from 'lucide-react';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import type { EvaluationCheck } from '../../../../shared/haccp/fields.ts';
import { captureMarks, CLOCK_SKEW_MARK_MS, formatMinutes, formatNumber, formatTemp } from '../../../../shared/haccp/format.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang } from '../../../lang/index.ts';

const loc = (lang: UiLang) => (lang === 'en' ? 'en-GB' : 'de-DE');

/** Shared bits of Protokoll and Abweichungen (lane L3). */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const dateTimeOf = (iso: string, lang: UiLang = 'de') => new Date(iso).toLocaleString(loc(lang), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Local calendar day of an instant, "YYYY-MM-DD". */
export const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA').format(new Date(iso));
export const dayHead = (day: string, lang: UiLang = 'de') => new Date(`${day}T12:00:00`).toLocaleDateString(loc(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** A judged value as text: "9,1 °C", "Ja", "135 Min.". */
export function checkValue(c: EvaluationCheck, lang: UiLang = 'de') {
  if (c.rule === 'max_duration' && typeof c.value === 'number') return formatMinutes(c.value, lang);
  if (typeof c.value === 'number') return c.unit === '°C' ? formatTemp(c.value, lang) : formatNumber(c.value, c.unit, 1, lang);
  if (typeof c.value === 'boolean') return text(lang, c.value ? 'haccp.rec.yes' : 'haccp.rec.no');
  return c.value === null ? '–' : String(c.value);
}

/** One line of what was measured, for lists: judged values first, otherwise the plain values. */
export function valuesLine(e: Entry, lang: UiLang = 'de') {
  if (e.evaluation.checks.length) return e.evaluation.checks.map((c) => `${c.label} ${checkValue(c, lang)}`).join(' · ');
  return Object.values(e.values)
    .map((v) => (typeof v === 'boolean' ? text(lang, v ? 'haccp.rec.yes' : 'haccp.rec.no') : typeof v === 'number' ? formatNumber(v, null, 1, lang) : v && typeof v === 'object' && 'name' in v ? String(v.name) : typeof v === 'string' && UUID.test(v) ? text(lang, 'haccp.rec.file') : String(v)))
    .filter(Boolean)
    .join(' · ');
}

/** Icons of the capture marks, in the order captureMarks (shared with CSV and PDF) gives the words. */
const markIcons = (c: Entry['capture']) =>
  c ? [c.mode === 'offline' && CloudOff, c.mode === 'sensor' && Thermometer, !!c.agent && Bot, typeof c.clockSkewMs === 'number' && Math.abs(c.clockSkewMs) > CLOCK_SKEW_MARK_MS && Timer, (c.dueConflict === 'done' || c.dueConflict === 'skipped') && CopyCheck].filter((i) => !!i) : [];

/** "nachgetragen", "korrigiert", "offline erfasst", "Fühler", "Gerätezeit weicht ab" as icon plus word. */
export function EntryMarks({ e }: { e: Entry }) {
  const tx = useText();
  const { lang } = useUiLang();
  const capture = captureMarks(e.capture, lang);
  const icons = markIcons(e.capture);
  if (!e.late && !e.correctedByEntryId && !e.correctsEntryId && !capture.length) return null;
  return (
    <span className="rec-marks">
      {e.late && <span className="rec-mark" data-s="late"><Clock size={14} strokeWidth={2.5} aria-hidden />{tx('haccp.rec.late')}</span>}
      {e.correctedByEntryId && <span className="rec-mark"><PenLine size={14} strokeWidth={2.5} aria-hidden />{tx('haccp.rec.superseded')}</span>}
      {e.correctsEntryId && <span className="rec-mark"><PenLine size={14} strokeWidth={2.5} aria-hidden />{tx('haccp.rec.correction')}</span>}
      {capture.map((m, i) => {
        const Icon = icons[i] ?? CopyCheck;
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
