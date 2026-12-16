import type { FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import { extensions } from './extensions.ts';

/** The countable things a quota can cover. */
export type Countable = 'site' | 'sensor_source' | 'file';

export interface LimitHooks {
  /** Before a site, sensor source or uploaded file is created; throw a Problem to refuse. `bytes` only for files. For sites and sources `db` is the inserting transaction. */
  assertCanAdd?: (ctx: { db: Db; organizationId: string; what: Countable; bytes?: number }) => Promise<void>;
  /**
   * Before every writing API request (not GET/HEAD/OPTIONS), after the actor is known; throw a Problem to refuse (for
   * example a read-only account). It decides itself which writes stay open (sign-in, exports).
   */
  writeGuard?: (req: FastifyRequest) => Promise<void>;
}

/** Asks every registered extension; no extension, no limit. */
export async function assertCanAdd(db: Db, organizationId: string, what: Countable, bytes?: number) {
  for (const e of extensions) await e.limits?.assertCanAdd?.({ db, organizationId, what, bytes });
}

/** Called once per writing API request from app.ts. */
export async function writeGuard(req: FastifyRequest) {
  for (const e of extensions) await e.limits?.writeGuard?.(req);
}
