import type { Db } from '../db.ts';

/**
 * Sensor processing (lane W3, design.md of haccp-wave-2, §4). Stub by W0: the silence check the notification loop
 * calls; token handling, reading validation and processing steps 1-4 follow in this folder.
 */
export async function checkSilentSources(db: Db, now = new Date()): Promise<{ opened: number }> {
  void db;
  void now;
  return { opened: 0 };
}
