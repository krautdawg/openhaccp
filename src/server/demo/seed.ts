import { sql } from 'kysely';
import { ALLERGENS, type AllergenKey } from '../../shared/haccp/labels.ts';
import { audit } from '../audit.ts';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { addDays, orgDay, orgTimeZone, regenerateDue, zonedInstant } from '../haccp/due.ts';
import { recordEntry, type EntryInput } from '../haccp/entries.ts';
import { hashPin } from '../haccp/pin.ts';
import { MIGRATIONS_TABLE } from '../migrate.ts';
import { imbissPack } from '../packs/imbiss.ts';
import { installPack } from '../packs/install.ts';
import { loadGrants, type Actor } from '../policy.ts';
import { createStaffUser } from '../seedAccounts.ts';
import { DEMO_LOGIN, DEMO_SEED_KEY, DEMO_STAFF_LOGIN } from './login.ts';
import { seedDemoWave2 } from './wave2.ts';

export { DEMO_LOGIN };

const ORG = 'Demo-Imbiss';

/** Empties every table (demo instances only). Audit rows are append-only, so triggers are bypassed for this one statement. */
export async function wipe(db: Db) {
  const tables = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${tables.rows.map((r) => `"${r.t}"`).join(', ')} cascade`).execute(tx);
  });
}

/**
 * Seeds the public demo: the organisation „Demo-Imbiss“ through the public setup API, then its kitchen content with
 * `seedDemoContent`. Refuses when the instance holds a real organisation.
 */
export async function seedDemo(db: Db, opts: { reset?: boolean } = {}) {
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
    const r = await app.inject({ method: 'PATCH', url: '/api/v1/organization', headers: { cookie, 'if-match': '*' }, payload: { street: 'Marktplatz 3', postalCode: '12345', city: 'Musterstadt', email: 'kontakt@demo-imbiss.example', mailFromName: ORG } });
    if (r.statusCode >= 400) throw new Error(`PATCH /organization: ${r.statusCode} ${r.body}`);
    const organizationId: string = setup.json().organization.id;
    const content = await seedDemoContent(db, organizationId);
    // The second public login belongs to the cook, so it records checks under her name.
    const cook = await db.selectFrom('person').select(['id', 'first_name', 'last_name']).where('organization_id', '=', organizationId).where('kitchen_role', '=', 'cook').executeTakeFirstOrThrow();
    await db.transaction().execute((tx) => createStaffUser(tx, organizationId, { ...DEMO_STAFF_LOGIN, name: `${cook.first_name} ${cook.last_name}` }, cook.id));
    await seedDemoWave2(db, organizationId);
    // `persons` is the team size, for the CLI message.
    return { organizationId, persons: 4, ...content };
  } finally {
    await app.close();
  }
}

const PIN = { owner: '4071', lead: '2580', cook: '3916', helper: '7352' } as const;

/**
 * shortcut: runs `fn` with the process clock moved to `at`, so the engine's single write path (`recordEntry`) stamps
 * `recorded_at` on a past day without a back door in the API. Only for this seed, which runs before the server
 * listens (CLI or account seeding); upgrade to a `now` argument on `recordEntry` if the seed ever runs next to requests.
 */
async function at<T>(when: Date, fn: () => Promise<T>): Promise<T> {
  const Real = Date;
  const offset = when.getTime() - Real.now();
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [Real.now() + offset], newTarget) as object,
    get: (target, p, receiver) => (p === 'now' ? () => Real.now() + offset : Reflect.get(target, p, receiver)),
  });
  try {
    return await fn();
  } finally {
    globalThis.Date = Real;
  }
}

const allergens = (contains: Partial<Record<AllergenKey, string>>) => Object.fromEntries(ALLERGENS.map((k) => [k, contains[k] ? { contains: true, source: contains[k] } : { contains: false }]));

/**
 * Fills an organisation with a plausible Imbiss kitchen: the Imbiss pack with equipment, four staff with PINs (the
 * oldest admin account linked to the owner), a station account „Tablet Küche“, suppliers, dishes with allergens, the
 * released HACCP concept, staff records, and 14 days of entries with an open and a closed deviation, one late and one
 * corrected entry; the chain stays intact. Does nothing when the organisation already has equipment.
 */
export async function seedDemoContent(db: Db, organizationId: string): Promise<{ skipped: boolean; entries: number }> {
  const org = organizationId;
  if (await db.selectFrom('equipment').select('id').where('organization_id', '=', org).executeTakeFirst()) return { skipped: true, entries: 0 };
  const admin = await db
    .selectFrom('app_user as u')
    .innerJoin('role_grant as g', 'g.user_id', 'u.id')
    .innerJoin('role as r', 'r.id', 'g.role_id')
    .select(['u.id', 'u.name', 'u.person_id'])
    .where('u.organization_id', '=', org)
    .where('r.builtin_key', '=', 'admin')
    .orderBy('u.created_at')
    .executeTakeFirstOrThrow();
  const owner: Actor = { kind: 'user', id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
  const tz = await orgTimeZone(db, org);
  const today = await orgDay(db, org);
  const now = Date.now();

  // ---------- Plan, team, suppliers, dishes, concept (one transaction) ----------
  const ids = await db.transaction().execute(async (tx) => {
    await installPack(tx, owner, imbissPack, { businessType: 'imbiss', equipment: [...imbissPack.equipmentSuggestions, { kind: 'display_cabinet', name: 'Hackfleisch-Theke', limitProfileKey: 'mince' }] });
    const eq = Object.fromEntries((await tx.selectFrom('equipment').select(['id', 'name']).where('organization_id', '=', org).execute()).map((e) => [e.name, e.id]));
    const tpl = Object.fromEntries((await tx.selectFrom('check_template').select(['id', 'key']).where('organization_id', '=', org).execute()).map((t) => [t.key, t.id]));
    await tx.insertInto('check_template_equipment').values({ organization_id: org, template_id: tpl.mince_chill!, equipment_id: eq['Hackfleisch-Theke']! }).execute();

    const person = async (firstName: string, lastName: string, initials: string, kitchenRole: 'owner' | 'kitchen_lead' | 'cook' | 'helper', pin: string, employedFrom: string) => {
      const p = await tx.insertInto('person').values({ organization_id: org, first_name: firstName, last_name: lastName, is_staff: true, kitchen_role: kitchenRole, initials, employed_from: employedFrom, pin_hash: await hashPin(pin), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, owner, { action: 'staff.updated', entityType: 'person', entityId: p.id, diff: { name: [null, `${firstName} ${lastName}`], kitchenRole: [null, kitchenRole] } });
      await audit(tx, org, owner, { action: 'staff.pin_set', entityType: 'person', entityId: p.id });
      return p.id;
    };
    let ownerPerson = admin.person_id;
    if (ownerPerson) await tx.updateTable('person').set({ is_staff: true, kitchen_role: 'owner', pin_hash: await hashPin(PIN.owner), pin_set_at: new Date() }).where('id', '=', ownerPerson).execute();
    else {
      const [first, ...rest] = admin.name.trim().split(/\s+/);
      const last = rest.length ? rest.join(' ') : first!;
      ownerPerson = await person(rest.length ? first! : 'Inhaber:in', last, `${(rest.length ? first! : 'I')[0]}${last[0]}`.toUpperCase(), 'owner', PIN.owner, addDays(today, -900));
      await tx.updateTable('app_user').set({ person_id: ownerPerson }).where('id', '=', admin.id).execute();
    }
    const persons = {
      owner: ownerPerson,
      lead: await person('Mehmet', 'Yıldız', 'MY', 'kitchen_lead', PIN.lead, addDays(today, -700)),
      cook: await person('Lena', 'Hoffmann', 'LH', 'cook', PIN.cook, addDays(today, -400)),
      helper: await person('Jonas', 'Weber', 'JW', 'helper', PIN.helper, addDays(today, -60)),
    };

    // The shared tablet in the kitchen: a station account without password (the owner sets one under Zugänge).
    const stationRole = await tx.selectFrom('role').select('id').where('organization_id', '=', org).where('builtin_key', '=', 'station').executeTakeFirstOrThrow();
    const tablet = await tx.insertInto('app_user').values({ organization_id: org, email: `tablet.${org.slice(0, 8)}@demo-imbiss.example`, name: 'Tablet Küche', password_hash: null }).returning('id').executeTakeFirstOrThrow();
    await tx.insertInto('role_grant').values({ organization_id: org, user_id: tablet.id, role_id: stationRole.id }).execute();
    await audit(tx, org, owner, { action: 'user.created', entityType: 'app_user', entityId: tablet.id });

    const records: { person: string; kind: 'ifsg_certificate' | 'ifsg_instruction' | 'lmhv_training'; done: number; issuer?: string; topics?: string; minutes?: number }[] = [
      { person: persons.lead, kind: 'ifsg_certificate', done: -700, issuer: 'Gesundheitsamt Musterstadt' },
      { person: persons.lead, kind: 'ifsg_instruction', done: -120 },
      { person: persons.lead, kind: 'lmhv_training', done: -200, issuer: 'Erika Mustermann', topics: 'Personalhygiene, Temperaturen, Reinigung, Allergene', minutes: 90 },
      { person: persons.cook, kind: 'ifsg_certificate', done: -400, issuer: 'Gesundheitsamt Musterstadt' },
      // Due in about three weeks: shows up under Team as „bald fällig“.
      { person: persons.cook, kind: 'ifsg_instruction', done: -710 },
      { person: persons.cook, kind: 'lmhv_training', done: -200, issuer: 'Erika Mustermann', topics: 'Personalhygiene, Temperaturen, Reinigung, Allergene', minutes: 90 },
      { person: persons.helper, kind: 'ifsg_certificate', done: -75, issuer: 'Gesundheitsamt Musterstadt' },
      { person: persons.helper, kind: 'ifsg_instruction', done: -58 },
    ];
    for (const r of records) {
      const row = await tx.insertInto('staff_record').values({ organization_id: org, person_id: r.person, kind: r.kind, done_on: addDays(today, r.done), issuer: r.issuer ?? null, topics: r.topics ?? null, duration_minutes: r.minutes ?? null, created_by: admin.id }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, owner, { action: 'staff_record.created', entityType: 'staff_record', entityId: row.id, diff: { kind: [null, r.kind] } });
    }

    const suppliers: Record<string, string> = {};
    for (const s of [
      { name: 'Großmarkt Nord', street: 'Am Großmarkt 12', postal_code: '12345', city: 'Musterstadt', products: 'Gemüse, Salat, Brot, Trockenware', phone: '0123 45670' },
      { name: 'Fleischerei Brandt', street: 'Schlachthofweg 4', postal_code: '12346', city: 'Musterstadt', products: 'Dönerspieße, Hackfleisch, Bratwurst', approval_number: 'DE XX 00000 EG', contact_name: 'Frau Brandt' },
      { name: 'Frische Krüger', street: 'Industriestraße 9', postal_code: '12347', city: 'Nachbarort', products: 'Milchprodukte, Soßen, Tiefkühlware' },
    ]) {
      const row = await tx.insertInto('supplier').values({ organization_id: org, ...s }).returning('id').executeTakeFirstOrThrow();
      suppliers[s.name] = row.id;
      await audit(tx, org, owner, { action: 'supplier.created', entityType: 'supplier', entityId: row.id, diff: { name: [null, s.name] } });
    }

    const dishes: [string, string, Partial<Record<AllergenKey, string>>][] = [
      ['Döner im Brot', 'Döner', { gluten: 'Fladenbrot (Weizen)', milk: 'Joghurtsoße', sesame: 'Sesam auf dem Brot' }],
      ['Dürüm', 'Döner', { gluten: 'Yufka (Weizen)', milk: 'Joghurtsoße' }],
      ['Falafel-Teller', 'Vegetarisch', { sesame: 'Tahin', gluten: 'Fladenbrot (Weizen)' }],
      ['Currywurst', 'Grill', { mustard: 'Currysoße', celery: 'Bratwurst' }],
      ['Pommes', 'Beilagen', {}],
    ];
    for (const [position, [name, category, contains]] of dishes.entries()) {
      const d = await tx.insertInto('dish').values({ organization_id: org, name, category, position }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('dish_version').values({ organization_id: org, dish_id: d.id, version: 1, allergens: JSON.stringify(allergens(contains)), valid_from: addDays(today, -30), responsible: admin.name, created_by: admin.id }).execute();
      await audit(tx, org, owner, { action: 'dish.created', entityType: 'dish', entityId: d.id, diff: { name: [null, name] } });
    }

    // The pack left a concept draft; the owner described the business and released it two weeks ago.
    const draft = await tx
      .updateTable('haccp_concept_version')
      .set({ scope_note: 'Imbiss mit Döner, Falafel, Grill und Pommes; etwa 150 Gäste am Tag, Abholung und Verzehr vor Ort. Fleisch kommt fertig gespießt von der Fleischerei.', change_note: 'Erste Fassung', status: 'released', released_at: new Date(now - 14 * 86_400_000), released_by: admin.id, valid_from: addDays(today, -14) })
      .where('organization_id', '=', org)
      .where('status', '=', 'draft')
      .returning('id')
      .executeTakeFirst();
    if (draft) await audit(tx, org, owner, { action: 'haccp_concept.released', entityType: 'haccp_concept', entityId: draft.id, diff: { version: [null, 1] } });
    await tx.updateTable('haccp_settings').set({ onboarded_at: new Date() }).where('organization_id', '=', org).execute();

    return { eq, tpl, persons, suppliers, tabletId: tablet.id };
  });
  await regenerateDue(db, org);

  // ---------- 14 days of entries, in the order they were saved (the chain follows recorded_at) ----------
  const station: Actor = { kind: 'user', id: ids.tabletId, userId: ids.tabletId, name: 'Tablet Küche', organizationId: org, grants: await loadGrants(db, ids.tabletId) };
  type Who = Exclude<keyof typeof PIN, 'owner'>;
  type Ev = { recordAt: Date; who: Who; input: Omit<EntryInput, 'performedAt'> & { performedAt: Date }; correction?: () => { entryId: string; reason: string }; keep?: string };
  const events: Ev[] = [];
  const saved: Record<string, string> = {};
  let n = 0;
  const jitter = () => ((n = (n * 37 + 11) % 97), n / 97);
  const t = (day: string, hhmm: string, plusMin = 0) => new Date(zonedInstant(day, hhmm, tz).getTime() + plusMin * 60_000);
  const add = (day: string, hhmm: string, who: Who, templateKey: string, values: Record<string, unknown>, more: Partial<Ev> & { equipment?: string; correctiveAction?: { key: string } } = {}) => {
    const performedAt = t(day, hhmm, Math.round(jitter() * 20));
    events.push({ recordAt: new Date(performedAt.getTime() + 60_000 + Math.round(jitter() * 120_000)), who, input: { templateId: ids.tpl[templateKey]!, equipmentId: more.equipment ? ids.eq[more.equipment]! : null, values, performedAt, correctiveAction: more.correctiveAction ?? null }, ...more });
  };
  const temp = (base: number, spread: number) => Math.round((base + (jitter() - 0.5) * spread) * 10) / 10;
  const crew: Who[] = ['lead', 'cook', 'helper'];

  for (let d = -13; d <= 0; d++) {
    const day = addDays(today, d);
    const morning = crew[(d + 20) % 3]!;
    const evening = crew[(d + 21) % 3]!;
    if (d === -4) add(day, '09:05', morning, 'chill', { temp: 4.3, door_ok: true }, { equipment: 'Kühlschrank 1', keep: 'typo' });
    else add(day, '09:05', morning, 'chill', { temp: temp(4.2, 2), door_ok: true }, { equipment: 'Kühlschrank 1' });
    if (d === -6) {
      add(day, '09:08', morning, 'chill', { temp: 9.4, door_ok: false }, { equipment: 'Kühlschrank 2', correctiveAction: { key: 'move' }, keep: 'closed' });
      add(day, '09:50', morning, 'chill', { temp: 5.8, door_ok: true }, { equipment: 'Kühlschrank 2' });
    } else add(day, '09:08', morning, 'chill', { temp: temp(4.6, 2), door_ok: true }, { equipment: 'Kühlschrank 2' });
    add(day, '09:12', morning, 'freeze', { temp: temp(-20, 3), ice_ok: true }, { equipment: 'Tiefkühler' });
    add(day, '10:00', morning, 'mince_chill', { temp: temp(1.3, 1), made_today: true }, { equipment: 'Hackfleisch-Theke' });
    if (d === -1) add(day, '10:20', 'lead', 'frying_oil', { polar: 26, set_temp: 170, sensory_ok: false, oil: 'changed' }, { equipment: 'Fritteuse', correctiveAction: { key: 'changed' }, keep: 'open' });
    else add(day, '10:20', morning, 'frying_oil', { polar: Math.round(8 + ((d + 13) % 5) * 3.5), set_temp: 170, sensory_ok: true, oil: (d + 13) % 5 === 0 ? 'changed' : 'kept' }, { equipment: 'Fritteuse' });
    if (d % 3 === 0) add(day, '08:30', 'lead', 'goods_in', { supplier: { id: ids.suppliers['Fleischerei Brandt']!, name: 'Fleischerei Brandt' }, products: '2 Dönerspieße, 5 kg Hackfleisch', temp_chilled: temp(3, 1.5), packaging_ok: true, dates_ok: true });
    add(day, '12:10', 'lead', 'core_temp', { dish: 'Dönerspieß Kalb', temp: temp(78, 6), thin_slices: true });
    add(day, '12:30', 'cook', 'hot_holding', { dish: 'Reis und Bulgur', temp: temp(71, 4), ready_time: '11:15', check_time: '12:30' });
    add(day, '19:00', 'cook', 'hot_holding', { dish: 'Reis und Bulgur', temp: temp(69, 4), ready_time: '17:30', check_time: '19:00' });
    if (d === -3) {
      // Cleaned at 22:30, saved the next morning: the app marks it „nachgetragen“.
      add(day, '22:30', evening, 'cleaning_daily', { surfaces: true, skewer_area: true, boards_knives: true, sink_floor: true, waste: true, note: 'Am nächsten Morgen eingetragen' });
      events.at(-1)!.recordAt = t(addDays(day, 1), '08:40');
    } else add(day, '22:30', evening, 'cleaning_daily', { surfaces: true, skewer_area: true, boards_knives: true, sink_floor: true, waste: true });
  }
  // The typo of four days ago, corrected the same morning.
  const typo = events.find((e) => e.keep === 'typo')!;
  events.push({ recordAt: new Date(typo.recordAt.getTime() + 25 * 60_000), who: typo.who, input: { ...typo.input, values: { temp: 3.4, door_ok: true } }, correction: () => ({ entryId: saved.typo!, reason: 'Tippfehler: 4,3 statt 3,4 eingegeben' }) });

  // Weekly and monthly checks of the last two weeks.
  for (let d = -13; d <= 0; d++) {
    const day = addDays(today, d);
    const wd = ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    if (wd === 1) {
      add(day, '15:00', 'lead', 'cleaning_weekly', { fridges_inside: true, hood_filter: true, shelves: true, walls_doors: true });
      add(day, '15:30', 'lead', 'pests', { areas: 'Lager, Küche, Köderstellen 1 bis 4', finding: 'none' });
    }
    if (day.endsWith('-01')) add(day, '08:00', 'lead', 'calibration', { method: 'ice_water', reading: 0.2, within_tolerance: true }, { equipment: 'Einstichthermometer' });
  }

  const pending = events.filter((e) => e.recordAt.getTime() < now - 60_000).sort((a, b) => a.recordAt.getTime() - b.recordAt.getTime());
  const dues = await db.selectFrom('check_due').select(['id', 'template_id', 'equipment_id', 'window_start', 'window_end']).where('organization_id', '=', org).where('due_on', '=', today).where('status', '=', 'open').execute();
  for (const e of pending) {
    const perf = e.input.performedAt;
    const due = dues.find((x) => x.template_id === e.input.templateId && x.equipment_id === (e.input.equipmentId ?? null) && x.window_start <= perf && perf < x.window_end && e.recordAt < x.window_end);
    if (due) dues.splice(dues.indexOf(due), 1);
    const input: EntryInput = { ...e.input, performedAt: perf.toISOString(), dueId: e.correction ? null : (due?.id ?? null), performer: { personId: ids.persons[e.who], pin: PIN[e.who] } };
    const r = await at(e.recordAt, () => recordEntry(db, station, input, e.correction?.()));
    if (e.keep) saved[e.keep] = r.entry.id;
    if (e.keep === 'closed' && r.deviationId) {
      await db.transaction().execute(async (tx) => {
        await tx.updateTable('deviation').set({ status: 'closed', closed_at: new Date(e.recordAt.getTime() + 3 * 3_600_000), closed_by: admin.id, close_note: 'Türdichtung getauscht, Nachmessung 5,8 °C in Ordnung. Ware war unter 10 °C und wurde verbraucht.' }).where('id', '=', r.deviationId!).execute();
        await audit(tx, org, owner, { action: 'deviation.closed', entityType: 'deviation', entityId: r.deviationId! });
      });
    }
  }
  return { skipped: false, entries: pending.length };
}
