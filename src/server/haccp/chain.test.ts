import { describe, expect, it } from 'vitest';
import type { ChainRow } from './canonical.ts';
import { chainHash, GENESIS } from './chain.ts';

const row: ChainRow = {
  id: '01900000-0000-7000-8000-000000000001', organization_id: '01900000-0000-7000-8000-000000000002', seq: 1,
  template_id: '01900000-0000-7000-8000-000000000003', template_version_id: '01900000-0000-7000-8000-000000000004',
  equipment_id: null, due_id: null, performed_at: new Date('2026-12-15T07:42:10.123Z'), recorded_at: new Date('2026-12-15T07:42:11.000Z'),
  performed_by_person_id: '01900000-0000-7000-8000-000000000005', recorded_by_user_id: null, via: 'api',
  values: { temp: 5.2 }, evaluation: { outcome: 'ok', checks: [], missingRequired: [] }, outcome: 'ok', corrective_action: null,
  late: false, corrects_entry_id: null, correction_reason: null,
};

describe('hash chain', () => {
  it('is deterministic, depends on the previous hash and on every value', () => {
    const h = chainHash(GENESIS, row);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(chainHash(GENESIS, { ...row })).toBe(h);
    expect(chainHash('1'.repeat(64), row)).not.toBe(h);
    expect(chainHash(GENESIS, { ...row, values: { temp: 5.3 } })).not.toBe(h);
  });
});
