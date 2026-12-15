/**
 * Pure rules of the device queue (design.md of haccp-wave-2, §5): limits, order, backoff, results, banners. No
 * IndexedDB, no network, so tests run them directly.
 */

export const MAX_ITEMS = 500;
export const MAX_PHOTO_BYTES = 150 * 1024 * 1024;
export const BATCH_SIZE = 50;
/** 1, 2, 5, 10 minutes after failed tries (5xx or no network), then 10 minutes. */
export const BACKOFF_MS = [60_000, 120_000, 300_000, 600_000] as const;
export const WARN_AGE_MS = 24 * 3_600_000;
export const ALARM_AGE_MS = 25 * 86_400_000;
export const CLOCK_WARN_MS = 120_000;

export type ItemState = 'pending' | 'sending' | 'conflict';
export type PhotoRef = { fieldKey: string; blobId: string; bytes: number; fileId?: string };

export interface QueueItem {
  clientId: string;
  orgId: string;
  userId: string;
  kind: 'entry' | 'skip';
  /** For a skip from the due in the bundle; the discard audit names it. */
  templateId: string;
  queuedAt: string;
  performedAt: string;
  entry?: { templateId: string; equipmentId?: string | null; dueId?: string | null; performedAt: string; values: Record<string, unknown>; correctiveAction?: { key?: string; text?: string; photoFileId?: string } | null; note?: string; siteId?: string };
  skip?: { dueId: string; reason: string };
  /** Station items only: the PIN encrypted with the device key, removed with the item. */
  performer?: { personId: string; pinCipher: ArrayBuffer; iv: Uint8Array };
  photos: PhotoRef[];
  state: ItemState;
  attempts: number;
  lastError?: { code: string; detail?: string };
  summary: { templateName: string; equipmentName: string | null; performerName: string | null };
}

export type SyncStatus = 'recorded' | 'duplicate' | 'obsolete' | 'conflict';

/** Room for one more item with these photo bytes? */
export function hasRoom(items: Pick<QueueItem, 'photos'>[], newPhotoBytes: number) {
  const bytes = items.reduce((s, i) => s + i.photos.reduce((t, p) => t + p.bytes, 0), 0);
  return items.length < MAX_ITEMS && bytes + newPhotoBytes <= MAX_PHOTO_BYTES;
}

/** The next request: this user's pending items, oldest measurement first, at most 50. */
export function nextBatch(items: QueueItem[], userId: string) {
  return items
    .filter((i) => i.state === 'pending' && i.userId === userId)
    .sort((a, b) => a.performedAt.localeCompare(b.performedAt) || a.queuedAt.localeCompare(b.queuedAt))
    .slice(0, BATCH_SIZE);
}

/** Wait after the n-th failed try in a row (n ≥ 1). */
export const backoffMs = (failures: number) => BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1]!;

/** What a server result does to an item: final results remove it, a conflict keeps it for a person to fix. */
export function applyResult(item: QueueItem, r: { status: SyncStatus; code?: string; detail?: string }): QueueItem | null {
  if (r.status !== 'conflict') return null;
  return { ...item, state: 'conflict', attempts: item.attempts + 1, lastError: { code: r.code ?? 'conflict', ...(r.detail ? { detail: r.detail } : {}) } };
}

/** Items left 'sending' by a closed tab go back to pending at start. */
export const resetSending = (item: QueueItem): QueueItem => (item.state === 'sending' ? { ...item, state: 'pending' } : item);

/** Counts and the age banner for Heute. */
export function queueSummary(items: QueueItem[], now = Date.now()) {
  const pending = items.filter((i) => i.state !== 'conflict');
  const oldest = pending.reduce<string | null>((m, i) => (m === null || i.queuedAt < m ? i.queuedAt : m), null);
  const age = oldest ? now - Date.parse(oldest) : 0;
  return {
    pending: pending.length,
    conflicts: items.length - pending.length,
    oldestPendingAt: oldest,
    banner: age > ALARM_AGE_MS ? ('alarm' as const) : age > WARN_AGE_MS ? ('warn' as const) : null,
  };
}
