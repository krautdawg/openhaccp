import { describe, expect, it } from 'vitest';
import type { DueView } from '../../../../shared/haccp/checks.ts';
import { groupDues, groupOf, limitText, roundsOf, splitByArea, statusOf, when } from './today.ts';
import { translate } from '../../../i18n/index.ts';

const due = (over: Partial<DueView>): DueView => ({
  id: crypto.randomUUID(), templateId: crypto.randomUUID(), templateName: 'Kühltemperatur', category: 'chill', equipmentId: null, equipmentName: null,
  dueOn: '2026-12-15', slot: 'day', windowStart: '2026-12-14T23:00:00.000Z', windowEnd: '2026-12-15T23:00:00.000Z', status: 'open',
  entryId: null, outcome: null, late: null, skipReason: null, followUpOfDeviationId: null, limits: [], siteId: null, areaId: null, origin: 'plan', note: null, postponedFrom: null, postponeReason: null, ...over,
});

describe('Heute helpers', () => {
  it('groups slots by time of day', () => {
    expect(['07:00', '10:59', '11:00', '14:30', '15:00', 'day', 'week'].map(groupOf)).toEqual(['morning', 'morning', 'midday', 'midday', 'evening', 'day', 'week']);
  });

  it('puts open tickets first, nearest deadline first, and keeps settled ones', () => {
    const late = due({ slot: '07:00', windowEnd: '2026-12-15T10:00:00.000Z' });
    const soon = due({ slot: '07:00', windowEnd: '2026-12-15T08:00:00.000Z' });
    const done = due({ slot: '06:00', windowEnd: '2026-12-15T07:00:00.000Z', status: 'done', outcome: 'ok' });
    const [g] = groupDues([done, late, soon]);
    expect(g!.items.map((d) => d.id)).toEqual([soon.id, late.id, done.id]);
  });

  it('words deadlines, limits and statuses', () => {
    expect(when(due({ slot: '07:00', windowEnd: '2026-12-15T08:00:00.000Z' }), 'Europe/Berlin')).toEqual({ big: '07:00', until: 'bis 09:00' });
    expect(when(due({ slot: 'week', windowEnd: '2026-12-20T23:00:00.000Z' }), 'Europe/Berlin').until).toBe('bis So., 20.12.');
    expect(limitText({ min: null, max: 7, unit: '°C' })).toBe('höchstens 7 °C');
    expect(limitText({ min: -1.5, max: 2, unit: '°C' })).toBe('zwischen -1,5 °C und 2 °C');
    expect(statusOf(due({ status: 'missed' }))).toEqual({ status: 'overdue', label: 'Versäumt' });
    expect(statusOf(due({ status: 'done', outcome: 'deviation' }))).toEqual({ status: 'deviation', label: 'Abweichung' });
    expect(limitText({ min: null, max: -18, unit: '°C' }, (k, v) => translate('ar', k, v), 'ar')).toContain('-18 °C');
  });
});

describe('areas and rounds', () => {
  it('puts dues under their areas in the site order, the rest by time of day', () => {
    const a = { id: crypto.randomUUID(), name: 'Spülküche', completable: 1 };
    const b = { id: crypto.randomUUID(), name: 'Kühlraum', completable: 0 };
    const inB = due({ areaId: b.id });
    const loose = due({ slot: '07:00' });
    const month = due({ slot: 'month', windowEnd: '2026-12-31T23:00:00.000Z' });
    const { byArea, rest } = splitByArea([inB, month, loose], [a, b]);
    expect(byArea.map((g) => g.area.name)).toEqual(['Kühlraum']);
    // Without an area: one rail by deadline, no time-of-day groups.
    expect(rest).toEqual([{ key: 'none', items: [loose, month] }]);
    expect(splitByArea([loose, month], []).rest.map((g) => g.key)).toEqual(['morning', 'month']);
  });

  it('offers a round for a template with two open units', () => {
    const limits = [{ field: 'temp', min: null, max: 7, unit: '°C', profile: null, profileVersion: null, profileLabel: null, basis: 'x', sourceUrl: 'https://x' }];
    const t = crypto.randomUUID();
    const one = due({ templateId: t, equipmentId: crypto.randomUUID(), limits });
    const two = due({ templateId: t, equipmentId: crypto.randomUUID(), limits });
    expect(roundsOf([one])).toEqual([]);
    expect(roundsOf([one, two, due({ templateId: t, equipmentId: crypto.randomUUID(), limits, status: 'done' })])[0]!.dues).toEqual([one, two]);
  });
});
