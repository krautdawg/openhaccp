import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { MIGRATIONS_TABLE } from '../migrate.ts';
import { DEMO_LOGIN, DEMO_SEED_KEY } from './login.ts';

export { DEMO_LOGIN };

const ORG = 'Musterorganisation Lindenhof';

/** Deterministic pseudo-random numbers, so every reset produces the same data. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Emma', 'Felix', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Karla', 'Leon', 'Mia', 'Noah', 'Olivia', 'Paul', 'Rosa', 'Samuel', 'Tilda', 'Ugur', 'Vera', 'Wim', 'Yasmin', 'Zoe', 'Ayşe', 'Jörg', 'Malte', 'Nele', 'Ole', 'Pia', 'Quentin', 'Lotta', 'Emil', 'Frieda', 'Henri', 'Lina', 'Mats', 'Sophie', 'Theo', 'Elif'];
const LAST = ['Becker', 'Braun', 'Demir', 'Fischer', 'Hartmann', 'Hoffmann', 'Jung', 'Kaiser', 'Keller', 'Koch', 'Kowalski', 'Krause', 'Lange', 'Lehmann', 'Meyer', 'Neumann', 'Nowak', 'Otto', 'Peters', 'Richter', 'Schäfer', 'Schmidt', 'Schneider', 'Schulz', 'Vogel', 'Wagner', 'Weber', 'Wolf', 'Yılmaz', 'Zimmermann'];
const STREETS = ['Lindenallee', 'Am Markt', 'Ringstraße', 'Gartenweg', 'Hauptstraße', 'Schulstraße', 'Mühlenweg', 'Birkenhof'];

/** Empties every table (demo instances only). Audit rows are append-only, so triggers are bypassed for this one statement. */
export async function wipe(db: Db) {
  const tables = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${tables.rows.map((r) => `"${r.t}"`).join(', ')} cascade`).execute(tx);
  });
}

/**
 * Seeds the demo organisation through the public API, so every record passes the same rules as manual entry.
 * Refuses when the instance holds a real organisation. A product extends this with its own demo records.
 */
export async function seedDemo(db: Db, opts: { reset?: boolean; persons?: number } = {}) {
  const org = await db.selectFrom('organization').select(['id', 'is_demo']).executeTakeFirst();
  if (org && !org.is_demo) throw new Error('Diese Instanz enthält echte Daten. Die Demo wird hier nicht geladen.');
  if (org && !opts.reset) throw new Error('Die Demo ist schon geladen. Zum Zurücksetzen: --reset');
  if (org) await wipe(db);

  const app = await buildApp(db, { serveWeb: false, authRateLimit: 1_000_000, demoSeed: true });
  await app.ready();
  try {
    // The key marks the organisation as demo inside the setup transaction; in demo mode nobody else may run setup.
    const setup = await app.inject({ method: 'POST', url: '/api/v1/setup', headers: { 'x-demo-seed': DEMO_SEED_KEY }, payload: { organizationName: ORG, name: 'Erika Mustermann', ...DEMO_LOGIN } });
    if (setup.statusCode !== 201 && setup.statusCode !== 200) throw new Error(`Setup fehlgeschlagen: ${setup.body}`);
    const cookie = String(setup.headers['set-cookie']).split(';')[0]!;
    const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown) => {
      const r = await app.inject({ method, url: `/api/v1${url}`, headers: { cookie, ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}), ...(method === 'PATCH' ? { 'if-match': '*' } : {}) }, ...(method === 'GET' ? {} : { payload: (payload ?? {}) as object }) });
      if (r.statusCode >= 400) throw new Error(`${method} ${url}: ${r.statusCode} ${r.body}`);
      return r.body ? r.json() : null;
    };
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    await call('PATCH', '/organization', { street: 'Am Markt 1', postalCode: '12345', city: 'Lindenhof', email: 'verwaltung@lindenhof.example', mailFromName: ORG });
    const field = await call('POST', '/custom-fields', { key: 'kategorie', label: 'Kategorie', type: 'select', options: ['A', 'B', 'C'] });

    const r = rng(1921);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
    const persons: string[] = [];
    for (let i = 0; i < (opts.persons ?? 40); i++) {
      const firstName = pick(FIRST);
      const lastName = pick(LAST);
      const p = await call('POST', '/persons', {
        firstName, lastName,
        birthDate: `${1945 + Math.floor(r() * 60)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`,
        email: r() < 0.85 ? `${firstName}.${lastName}.${i}@example.org`.toLowerCase().normalize('NFD').replace(/[^a-z0-9.@-]/g, '') : null,
        phone: r() < 0.5 ? `0171 ${String(1000000 + Math.floor(r() * 8999999))}` : null,
        street: `${pick(STREETS)} ${1 + Math.floor(r() * 80)}`, postalCode: '12345', city: 'Lindenhof',
        custom: { [field.id]: pick(['A', 'B', 'C']) },
      });
      persons.push(p.id);
    }
    await call('POST', `/persons/${persons[persons.length - 1]}/archive`, {});

    await call('POST', '/folders', { name: 'Vorlagen' });
    await call('POST', '/folders', { name: 'Protokolle' });
    await call('POST', '/tasks', { title: 'Adressen prüfen', dueOn: today, personId: persons[0] });
    await call('POST', '/tasks', { title: 'Protokoll ablegen', note: 'Im Ordner Protokolle.' });
    return { persons: persons.length };
  } finally {
    await app.close();
  }
}
