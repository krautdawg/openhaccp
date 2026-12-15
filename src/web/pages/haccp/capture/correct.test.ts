import { describe, expect, it } from 'vitest';
import type { Field } from '../../../../shared/haccp/fields.ts';
import { parseTemp } from '../../../components/kit/status.ts';
import { rawFromEntry } from './correct.ts';

const fields = [
  { key: 'temp', type: 'temperature', label: 'Temperatur' },
  { key: 'door', type: 'yes_no', label: 'Tür dicht' },
  { key: 'at', type: 'time', label: 'Uhrzeit' },
  { key: 'supplier', type: 'choice', label: 'Lieferant', source: 'suppliers' },
  { key: 'seal', type: 'yes_no', label: 'Dichtung', allowNa: true },
  { key: 'note', type: 'text', label: 'Bemerkung' },
] as Field[];

describe('rawFromEntry', () => {
  it('starts the correction with the values of the entry', () => {
    const raw = rawFromEntry(fields, { temp: 4.5, door: false, at: '07:30', supplier: { id: 's1', name: 'Metro' }, seal: { na: true, reason: 'Keine Dichtung' } }, 'de');
    expect(raw).toEqual({ temp: '4,5', door: false, at: '07:30', supplier: { id: 's1', name: 'Metro' }, seal: { na: true, reason: 'Keine Dichtung' } });
    expect(parseTemp(raw.temp as string)).toBe(4.5);
    expect(rawFromEntry(fields, { temp: -18 }, 'en')).toEqual({ temp: '-18' });
  });
});
