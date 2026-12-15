import { describe, expect, it } from 'vitest';
import { addMonths, kindStates } from './staffDue.ts';

const settings = { ifsg_instruction_months: 24, lmhv_refresh_months: null };

describe('staff record due dates', () => {
  it('clamps months to the end of the month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-12-15', 24)).toBe('2026-12-15');
  });
  it('makes the IfSG instruction due after 24 months and reports missing records', () => {
    const s = kindStates([{ kind: 'ifsg_instruction', done_on: '2024-12-15', next_due_on: null, exempt: false }], settings, '2026-12-15');
    expect(s.find((k) => k.kind === 'ifsg_instruction')!.state).toBe('due');
    expect(s.find((k) => k.kind === 'ifsg_certificate')!.state).toBe('missing');
  });
  it('never makes the LMHV training due again without a refresh interval', () => {
    const s = kindStates([{ kind: 'lmhv_training', done_on: '2020-01-01', next_due_on: null, exempt: false }], settings, '2026-12-15');
    expect(s.find((k) => k.kind === 'lmhv_training')!.state).toBe('ok');
  });
});
