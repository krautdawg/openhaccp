import type { Db } from '../db.ts';

/**
 * E-mail notifications (lane W3, design.md of haccp-wave-2, §7). Stubs by W0, wired into the five-minute loop of
 * src/server/index.ts: collect the triggers into the `notification` outbox, then send it.
 */
export async function runNotifications(db: Db, now = new Date()): Promise<{ queued: number }> {
  void db;
  void now;
  return { queued: 0 };
}

export async function sendNotifications(db: Db, now = new Date()): Promise<{ sent: number; failed: number }> {
  void db;
  void now;
  return { sent: 0, failed: 0 };
}
