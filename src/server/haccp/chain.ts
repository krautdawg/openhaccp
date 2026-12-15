import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { canonicalJson, entryPayload, type ChainRow } from './canonical.ts';

export const GENESIS = '0'.repeat(64);

/** sha256_hex(prev_hash + "\n" + canonical) */
export const chainHash = (prevHash: string, row: ChainRow) => createHash('sha256').update(`${prevHash}\n${canonicalJson(entryPayload(row))}`).digest('hex');

/**
 * Takes the organisation's chain lock for this transaction and returns the next seq and the hash to chain onto.
 * Every entry write goes through here, so two entries never get the same seq or prev_hash.
 */
export async function lockChainHead(tx: Db, organizationId: string) {
  await sql`select pg_advisory_xact_lock(hashtext(${`haccp-chain:${organizationId}`}))`.execute(tx);
  const head = await tx.selectFrom('check_entry').select(['seq', 'hash']).where('organization_id', '=', organizationId).orderBy('seq', 'desc').limit(1).executeTakeFirst();
  return head ? { seq: Number(head.seq) + 1, prevHash: head.hash } : { seq: 1, prevHash: GENESIS };
}

export interface ChainVerification {
  ok: boolean;
  count: number;
  headSeq: number | null;
  headHash: string | null;
  brokenAtSeq: number | null;
  reason: string | null;
  verifiedAt: string;
}

/** Recomputes the whole chain in pages of 1000: a gap in seq, a wrong prev_hash or a changed row breaks it. */
export async function verifyChain(db: Db, organizationId: string): Promise<ChainVerification> {
  let prev = GENESIS;
  let expected = 1;
  let count = 0;
  const broken = (seq: number, reason: string): ChainVerification => ({ ok: false, count, headSeq: count ? expected - 1 : null, headHash: count ? prev : null, brokenAtSeq: seq, reason, verifiedAt: new Date().toISOString() });
  for (;;) {
    const rows = await db.selectFrom('check_entry').selectAll().where('organization_id', '=', organizationId).where('seq', '>=', expected).orderBy('seq').limit(1000).execute();
    for (const r of rows) {
      const seq = Number(r.seq);
      if (seq !== expected) return broken(expected, `Eintrag Nr. ${expected} fehlt.`);
      if (r.prev_hash !== prev) return broken(seq, `Eintrag Nr. ${seq} verweist nicht auf den vorigen Eintrag.`);
      if (chainHash(prev, r) !== r.hash) return broken(seq, `Eintrag Nr. ${seq} wurde nach dem Speichern verändert.`);
      prev = r.hash;
      expected++;
      count++;
    }
    if (rows.length < 1000) break;
  }
  return { ok: true, count, headSeq: count ? expected - 1 : null, headHash: count ? prev : null, brokenAtSeq: null, reason: null, verifiedAt: new Date().toISOString() };
}
