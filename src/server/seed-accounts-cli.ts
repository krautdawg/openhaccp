// npm run seed:accounts   creates the organisation, an admin (ADMIN_EMAIL/ADMIN_PASSWORD) and a staff user
//                         (TEST_EMAIL/TEST_PASSWORD); safe to run again. Passwords are never printed.
import { config } from './config.ts';
import { createDb } from './db.ts';
import { migrate } from './migrate.ts';
import { accountsFromEnv, seedAccounts } from './seedAccounts.ts';

const db = createDb(config.databaseUrl);
try {
  if (config.multiTenant) throw new Error('Mit MULTI_TENANT legt der Betreiber Organisationen an (Operator-API).');
  const accounts = accountsFromEnv(process.env);
  await migrate(config.databaseUrl);
  for (const line of await seedAccounts(db, accounts)) console.log(line);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
