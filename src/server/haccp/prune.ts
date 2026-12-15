import type { Db } from '../db.ts';

/** Housekeeping: notifications older than 90 days and sync receipts older than 30 days go (design.md §1, GDPR wiring). */
export async function pruneNotifyAndSync(db: Db, now = new Date()) {
  const n = await db.deleteFrom('notification').where('created_at', '<', new Date(now.getTime() - 90 * 86_400_000)).executeTakeFirst();
  const r = await db.deleteFrom('sync_receipt').where('created_at', '<', new Date(now.getTime() - 30 * 86_400_000)).executeTakeFirst();
  return { notifications: Number(n.numDeletedRows), receipts: Number(r.numDeletedRows) };
}
