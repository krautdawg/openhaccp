import { createHash } from 'node:crypto';
import { parseCsvLines, parseDate, suggestMapping, tableHeader } from '../../shared/import.ts';
import type { ImportedEvent } from './icsImport.ts';

/** Columns of an event list (Campai's event export and similar), English and German UI; exact Campai headers unconfirmed. */
const EVENT_TARGETS = {
  id: { synonyms: ['id', 'eventid', 'uid', 'terminid'] },
  title: { synonyms: ['title', 'titel', 'name', 'bezeichnung', 'event', 'veranstaltung', 'termin', 'eventname'] },
  start: { synonyms: ['start', 'startat', 'startsat', 'beginn', 'startdate', 'startdatum', 'von', 'datum', 'date', 'begin'] },
  startTime: { synonyms: ['starttime', 'startzeit', 'beginnzeit', 'uhrzeit', 'zeit', 'time', 'vonuhrzeit'] },
  end: { synonyms: ['end', 'endat', 'endsat', 'ende', 'enddate', 'enddatum', 'bis'] },
  endTime: { synonyms: ['endtime', 'endzeit', 'bisuhrzeit'] },
  location: { synonyms: ['location', 'ort', 'veranstaltungsort', 'place', 'venue', 'adresse', 'address'] },
  description: { synonyms: ['description', 'beschreibung', 'details', 'text', 'info'] },
} as const;
type Col = keyof typeof EVENT_TARGETS;

/** "2027-06-19 14:00", "19.06.2027 14:00", "2027-06-19T14:00:00" (+ a separate time) → wall clock; date only → all day. */
function wall(date: string | undefined, time: string | undefined): { wall: string; allDay: boolean } | null {
  if (!date) return null;
  const m = /^(.+?)(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?\s*(?:Uhr)?$/.exec(date.trim());
  const day = m ? parseDate(m[1]!) : null;
  if (!day) return null;
  const t = m![2] ? [m![2], m![3]] : time?.trim().match(/^(\d{1,2}):(\d{2})/)?.slice(1);
  if (!t) return { wall: `${day} 00:00:00`, allDay: true };
  if (Number(t[0]) > 23 || Number(t[1]) > 59) return null;
  return { wall: `${day} ${t[0]!.padStart(2, '0')}:${t[1]}:00`, allDay: false };
}

/** Events from a CSV event list, in the club's wall-clock time like ICS imports; rows without title or start are skipped. */
export function parseEventCsv(text: string): { events: ImportedEvent[]; skipped: { title: string; reason: string }[] } {
  const lines = parseCsvLines(text).map((l) => l.cells);
  const { headers, first } = tableHeader(lines);
  const mapping = suggestMapping<Col>(headers, EVENT_TARGETS);
  const events: ImportedEvent[] = [];
  const skipped: { title: string; reason: string }[] = [];
  for (const cells of lines.slice(first)) {
    const r: Partial<Record<Col, string>> = {};
    headers.forEach((h, j) => { const t = mapping[h]; if (t && cells[j]?.trim()) r[t] = cells[j]!.trim(); });
    const title = (r.title ?? '').slice(0, 200);
    const start = wall(r.start, r.startTime);
    const end = r.end || r.endTime ? wall(r.end ?? r.start, r.endTime) : null;
    if (!title) { skipped.push({ title: '(ohne Titel)', reason: 'ohne Titel' }); continue; }
    if (!start) { skipped.push({ title, reason: 'ohne gültigen Beginn' }); continue; }
    if ((r.end || r.endTime) && !end) { skipped.push({ title, reason: 'ohne gültiges Ende' }); continue; }
    const endsAt = start.allDay ? `${end && end.wall.slice(0, 10) > start.wall.slice(0, 10) ? end.wall.slice(0, 10) : start.wall.slice(0, 10)} 23:59:00` : end && end.wall > start.wall ? end.wall : start.wall;
    events.push({
      uid: `csv:${r.id ?? createHash('sha256').update(`${start.wall}|${title}`).digest('hex').slice(0, 32)}`.slice(0, 255),
      title, description: r.description?.slice(0, 5000) ?? null, location: r.location?.slice(0, 200) ?? null,
      startsAt: start.wall, endsAt, allDay: start.allDay, rrule: null, exdates: [], note: null,
    });
  }
  return { events, skipped };
}
