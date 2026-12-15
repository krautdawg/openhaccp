import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from './config.ts';
import { extensions, loadExtensions } from './extensions.ts';

const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));

/** Applies every migrations/*.sql file not yet recorded, each in its own transaction. */
/** Ledger of applied migrations; resets and test wipes must keep it. */
export const MIGRATIONS_TABLE = 'schema_migration';

export async function migrate(connectionString: string, log = console.log) {
  await loadExtensions();
  // Built-in migrations first, then each extension's folder in registration order (extensions.ts).
  const files: { name: string; path: string }[] = [];
  for (const folder of [dir, ...extensions.flatMap((e) => e.migrations ?? [])]) {
    for (const name of (await readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
      if (files.some((f) => f.name === name)) throw new Error(`migration ${name} exists twice (${folder})`);
      files.push({ name, path: join(folder, name) });
    }
  }
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    // One migrator at a time (two app containers starting together); taken before any DDL.
    await client.query('select pg_advisory_lock(727274)');
    await client.query(`create table if not exists ${MIGRATIONS_TABLE} (name text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await client.query<{ name: string }>(`select name from ${MIGRATIONS_TABLE}`)).rows.map((r) => r.name));
    for (const { name: file, path } of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path, 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query(`insert into ${MIGRATIONS_TABLE} (name) values ($1)`, [file]);
        await client.query('commit');
        log(`migrated ${file}`);
      } catch (err) {
        await client.query('rollback');
        throw new Error(`migration ${file} failed: ${(err as Error).message}`, { cause: err });
      }
    }
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await migrate(config.databaseUrl);
}
