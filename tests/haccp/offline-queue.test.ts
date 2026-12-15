import { describe, expect, it } from 'vitest';
import { applyResult, BATCH_SIZE, backoffMs, hasRoom, MAX_ITEMS, MAX_PHOTO_BYTES, nextBatch, queueSummary, resetSending, type QueueItem } from '../../src/web/offline/queue.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const at = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
let n = 0;
const item = (over: Partial<QueueItem> = {}): QueueItem => ({
  clientId: `c${++n}`,
  orgId: 'o',
  userId: 'u1',
  kind: 'entry',
  templateId: 't',
  queuedAt: at(5),
  performedAt: at(5),
  photos: [],
  state: 'pending',
  attempts: 0,
  summary: { templateName: 'Kühltemperatur', equipmentName: 'Kühlschrank 1', performerName: null },
  ...over,
});

describe('device queue rules', () => {
  it('sends the oldest measurement first, only pending items of the signed-in user, 50 at a time', () => {
    const a = item({ performedAt: at(10) });
    const b = item({ performedAt: at(30) });
    const other = item({ userId: 'u2', performedAt: at(60) });
    const refused = item({ state: 'conflict', performedAt: at(90) });
    expect(nextBatch([a, b, other, refused], 'u1').map((i) => i.clientId)).toEqual([b.clientId, a.clientId]);
    expect(nextBatch(Array.from({ length: 70 }, () => item()), 'u1')).toHaveLength(BATCH_SIZE);
  });

  it('backs off 1, 2, 5, 10 minutes and stays at 10', () => {
    expect([1, 2, 3, 4, 9].map(backoffMs)).toEqual([60_000, 120_000, 300_000, 600_000, 600_000]);
  });

  it('refuses beyond 500 items or 150 MB of photos', () => {
    expect(hasRoom(Array.from({ length: MAX_ITEMS - 1 }, () => item()), 0)).toBe(true);
    expect(hasRoom(Array.from({ length: MAX_ITEMS }, () => item()), 0)).toBe(false);
    const big = item({ photos: [{ fieldKey: 'f', blobId: 'b', bytes: MAX_PHOTO_BYTES - 10 }] });
    expect(hasRoom([big], 10)).toBe(true);
    expect(hasRoom([big], 11)).toBe(false);
  });

  it('removes items on final results and keeps conflicts with their code', () => {
    const i = item();
    expect(applyResult(i, { status: 'recorded' })).toBeNull();
    expect(applyResult(i, { status: 'duplicate' })).toBeNull();
    expect(applyResult(i, { status: 'obsolete' })).toBeNull();
    expect(applyResult(i, { status: 'conflict', code: 'pin-invalid' })).toMatchObject({ state: 'conflict', attempts: 1, lastError: { code: 'pin-invalid' } });
    expect(resetSending(item({ state: 'sending' })).state).toBe('pending');
    expect(resetSending(item({ state: 'conflict' })).state).toBe('conflict');
  });

  it('counts pending and conflicts and warns after 24 hours, alarms after 25 days', () => {
    const s = queueSummary([item({ queuedAt: at(60) }), item({ state: 'conflict' })], NOW);
    expect(s).toMatchObject({ pending: 1, conflicts: 1, oldestPendingAt: at(60), banner: null });
    expect(queueSummary([item({ queuedAt: at(25 * 60) })], NOW).banner).toBe('warn');
    expect(queueSummary([item({ queuedAt: at(26 * 24 * 60) })], NOW).banner).toBe('alarm');
    expect(queueSummary([], NOW)).toMatchObject({ pending: 0, oldestPendingAt: null, banner: null });
  });
});
