import { buildApp } from './app.ts';
import { config } from './config.ts';
import { assertDataKey } from './crypto.ts';
import { verifyDataKey } from './keyCheck.ts';
import { createDb } from './db.ts';
import { sweepFiles } from './files/store.ts';
import { startMailWorker } from './mail/worker.ts';
import { pruneJobs, startJobWorker } from './jobs/worker.ts';
import { pruneWebhookDeliveries, startWebhookWorker } from './webhooks/worker.ts';
import { migrate } from './migrate.ts';
import { endOidcMfaSessions } from './auth/session.ts';
import { replayErasures } from './gdpr/service.ts';
import { pruneIdempotencyKeys } from './http/idempotency.ts';
import { generateDueForAll } from './haccp/due.ts';
import { pruneNotifyAndSync } from './haccp/prune.ts';
import { runNotifications, sendNotifications } from './notify/index.ts';
import { installCommonForAll } from './packs/install.ts';
import { extensions } from './extensions.ts';

assertDataKey();
// Every start applies pending migrations first (one migrator at a time, see migrate.ts): a deploy needs no manual step.
await migrate(config.databaseUrl);
const db = createDb(config.databaseUrl);
try {
  await verifyDataKey(db);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
const app = await buildApp(db, { logger: true });
const ended = await endOidcMfaSessions(db);
if (ended) app.log.warn(`${ended} sessions ended: OIDC_TRUST_MFA is off`);
// A restored older backup must not bring erased persons back: replay the erasure log before accepting requests.
const replayed = await replayErasures(db, app.log).catch((err: Error) => {
  app.log.fatal(err.message);
  process.exit(1);
});
if (replayed) app.log.warn(`${replayed} erased persons anonymised again after a restore`);
// Public demo: refuse to run demo mode on real data (it would swallow mail and lock accounts), load the demo
// before accepting requests, and reset it on a schedule.
if (config.demoMode) {
  const org = await db.selectFrom('organization').select('is_demo').executeTakeFirst();
  if (org && !org.is_demo) {
    app.log.fatal('DEMO_MODE=true, but this instance holds a real organisation. Remove DEMO_MODE to start.');
    process.exit(1);
  }
  const { seedDemo } = await import('./demo/seed.ts');
  const { markDemoReset, resetDemoIfDue } = await import('./demo/reset.ts');
  if (!org) {
    await seedDemo(db);
    await markDemoReset(db);
  }
  // The last reset is stored, so restarts cannot postpone the next one; checked at start and every ten minutes.
  const check = () => void resetDemoIfDue(db, config.demoResetHours).then((done) => done && app.log.info('demo reset'), (err) => app.log.error(err));
  check();
  setInterval(check, 10 * 60_000).unref();
}

await app.listen({ port: config.port, host: '0.0.0.0' });

// Onboarded organisations from before wave 2 get the common templates (Vorfall melden, Betriebsbegehung) once.
await installCommonForAll(db).then((n) => n && app.log.info(`common templates installed for ${n} organisations`), (err) => app.log.error(err));

// Housekeeping, hourly. A product adds its own date-driven work here.
const refresh = () =>
  Promise.all([
    sweepFiles(db).then((n) => n && app.log.info(`${n} unused files removed`)),
    pruneIdempotencyKeys(db),
    pruneWebhookDeliveries(db),
    pruneJobs(db),
    // Notifications after 90 days, sync receipts after 30 days.
    pruneNotifyAndSync(db),
    // Today's dues for every organisation, then open dues whose window closed become missed.
    generateDueForAll(db).then((r) => r.missed && app.log.info(`${r.missed} dues missed`)),
    // Date-driven work of extensions (extensions.ts).
    ...extensions.map((e) => e.hourly?.(db)),
  ]).catch((err) => app.log.error(err));
await refresh();
setInterval(refresh, 60 * 60 * 1000).unref();
// E-mail notifications every five minutes: collect triggers into the outbox, then send it (design.md §7).
const notify = () => runNotifications(db).then(() => sendNotifications(db)).catch((err) => app.log.error(err));
void notify();
setInterval(notify, 5 * 60 * 1000).unref();
startMailWorker(db, config.publicUrl, (err) => app.log.error(err));
startJobWorker(db, (err) => app.log.error(err));
startWebhookWorker(db, (err) => app.log.error(err));
