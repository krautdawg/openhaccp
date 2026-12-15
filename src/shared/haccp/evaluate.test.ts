import { describe, expect, it } from 'vitest';
import { templateDefinition } from '../../shared/haccp/fields.ts';
import { durationMinutes, evaluate, normaliseValues, resolveLimits } from './evaluate.ts';

const def = templateDefinition.parse({
  schema: 1,
  fields: [
    { key: 'oil', type: 'choice', label: 'Fett', options: [{ key: 'ok', label: 'In Ordnung' }, { key: 'dark', label: 'Dunkel', deviation: true }] },
    { key: 'ph', type: 'number', label: 'pH-Wert', unit: 'pH', decimals: 1, min: 4, max: 7, basis: 'Testgrundlage', sourceUrl: 'https://example.org/ph' },
  ],
  rules: [],
  correctiveActions: [{ key: 'change', label: 'Fett gewechselt' }],
  legalBasis: 'VO (EG) 852/2004 Art. 5',
  sourceUrl: 'https://example.org/852',
});

describe('evaluate', () => {
  it('rounds numbers and refuses wrong types', () => {
    expect(normaliseValues(def, { ph: 5.26 }).values.ph).toBe(5.3);
    expect(normaliseValues(def, { ph: 'sauer' }).errors[0]!.field).toBe('values.ph');
  });
  it('flags a deviation option and a number outside its range', () => {
    const limits = resolveLimits(def, new Map(), null);
    expect(evaluate(def, limits, { oil: 'dark' }).outcome).toBe('deviation');
    expect(evaluate(def, limits, { oil: 'ok', ph: 7.5 }).outcome).toBe('deviation');
    expect(evaluate(def, limits, { oil: 'ok', ph: 6 }).outcome).toBe('ok');
  });
  it('counts a duration past midnight', () => {
    expect(durationMinutes('23:30', '00:45')).toBe(75);
  });
});
