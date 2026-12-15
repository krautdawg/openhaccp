import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FastifyPluginAsync } from 'fastify';
import type { Db } from './db.ts';
import type { JobContext } from './jobs/job.ts';
import type { LimitHooks } from './limits.ts';

/**
 * Extension points for a fork (for example a hosted edition), so it adds code without editing shared files.
 * A fork puts `src/cloud/server/index.ts` next to `src/server` with a default export of one ServerExtension (or an
 * array); it is loaded once at start, before migrations run and before the app is built. Nothing there: nothing changes.
 */
export interface ServerExtension {
  /** Shown in errors and logs. */
  name: string;
  /** Registered at the root after every built-in route (API routes under /api/v1 belong in the plugin's own prefix). */
  plugin?: FastifyPluginAsync;
  /** Extra kinds for the background job queue (resultPath: where the web app shows the result); the fork's migration widens `job_kind_check` to match. */
  jobs?: Record<string, { label: string; resultPath?: string; run: (ctx: JobContext) => Promise<{ fileId?: string; result?: unknown }> }>;
  /** Date-driven work, run with the hourly housekeeping of the server process. */
  hourly?: (db: Db) => Promise<unknown>;
  /** Absolute folders of extra `*.sql` migrations; they run after the built-in ones, file names must not repeat. */
  migrations?: string[];
  /** Called at start and when the app is built: throw an Error with a plain message to refuse a bad configuration. */
  checkConfig?: () => void;
  /** Quotas and read-only switch (limits.ts). */
  limits?: LimitHooks;
}

/** Registered extensions; tests push and remove entries directly. */
export const extensions: ServerExtension[] = [];

const FORK_ENTRY = fileURLToPath(new URL('../cloud/server/index.ts', import.meta.url));
let loaded: Promise<void> | undefined;

/** Loads the fork's entry point once, if it exists, and runs every config check. Safe to call many times. */
export function loadExtensions() {
  loaded ??= (async () => {
    if (!existsSync(FORK_ENTRY)) return;
    const mod = (await import(FORK_ENTRY)) as { default?: ServerExtension | ServerExtension[] };
    if (!mod.default) throw new Error(`${FORK_ENTRY} braucht einen default-Export (ServerExtension).`);
    extensions.push(...[mod.default].flat());
  })();
  return loaded.then(() => {
    for (const e of extensions) e.checkConfig?.();
  });
}
