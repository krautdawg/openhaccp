// npm run seed:accounts   creates the organisation, an admin (ADMIN_EMAIL/ADMIN_PASSWORD) and a staff user
//                         (TEST_EMAIL/TEST_PASSWORD); safe to run again. Passwords are never printed.
//                         SEED_DEMO_DATA=true also fills that organisation with the demo kitchen (once, while it has no equipment)
//                         and adds the wave-2 demo parts a demo kitchen is missing.
import { config } from './config.ts';
import { createDb } from './db.ts';
import { seedDemoContent } from './demo/seed.ts';
import { seedDemoWave2 } from './demo/wave2.ts';
import { migrate } from './migrate.ts';
import { accountsFromEnv, seedAccounts } from './seedAccounts.ts';

const db = createDb(config.databaseUrl);
try {
  if (config.multiTenant) throw new Error('Mit MULTI_TENANT legt der Betreiber Organisationen an (Operator-API).');
  if (config.demoMode) throw new Error('Mit DEMO_MODE lädt der Server die Demo selbst.');
  const accounts = accountsFromEnv(process.env);
  await migrate(config.databaseUrl);
  for (const line of await seedAccounts(db, accounts)) console.log(line);
  if (process.env.SEED_DEMO_DATA === 'true') {
    const org = await db.selectFrom('organization').select('id').orderBy('created_at').executeTakeFirstOrThrow();
    const r = await seedDemoContent(db, org.id);
    console.log(r.skipped ? 'Demo-Inhalte übersprungen: die Organisation hat schon Geräte' : `Demo-Inhalte geladen: ${r.entries} Einträge aus 14 Tagen`);
    // Adds what a demo kitchen seeded before is missing (areas, incident, finding, sensor, expiring document).
    const more = await seedDemoWave2(db, org.id);
    if (more.length) console.log(`Demo-Inhalte ergänzt: ${more.join(', ')}`);
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
