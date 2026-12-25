import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { Db } from '../../src/server/db.ts';
import { recordEntry, type EntryInput } from '../../src/server/haccp/entries.ts';
import { hashPin } from '../../src/server/haccp/pin.ts';
import { installPack } from '../../src/server/packs/install.ts';
import { testPack } from '../../src/server/packs/test-pack.ts';
import { loadGrants, type Actor } from '../../src/server/policy.ts';
import { client, setupOrganization, userWithRole, type testApp } from '../helpers.ts';

type Ctx = Awaited<ReturnType<typeof testApp>>;

/** The PIN of every fixture staff member (4 digits, not trivial). */
export const PIN = '4071';

/** A signed-in actor as the routes build it, for calling the engine directly. */
export async function actorOf(db: Db, userId: string): Promise<Actor> {
  const u = await db.selectFrom('app_user').select(['id', 'name', 'organization_id']).where('id', '=', userId).executeTakeFirstOrThrow();
  return { kind: 'user', id: u.id, userId: u.id, name: u.name, organizationId: u.organization_id, grants: await loadGrants(db, u.id) };
}

async function staffPerson(db: Db, org: string, firstName: string, lastName: string, initials: string, kitchenRole: 'owner' | 'kitchen_lead' | 'cook', linkUserId?: string) {
  const p = await db
    .insertInto('person')
    .values({ organization_id: org, first_name: firstName, last_name: lastName, is_staff: true, kitchen_role: kitchenRole, initials, pin_hash: await hashPin(PIN), pin_set_at: new Date() })
    .returning('id')
    .executeTakeFirstOrThrow();
  if (linkUserId) await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', linkUserId).execute();
  return p.id;
}

/**
 * A kitchen after setup: the test pack with two fridges (chilled, mince), one account per built-in role, staff persons
 * with PIN 4071 (owner, kitchen lead and staff linked to their accounts; one unlinked cook for the station).
 * Call after `reset(ctx.db)`.
 */
export async function haccpOrg(ctx: Ctx) {
  const { cookie: ownerCookie, me } = await setupOrganization(ctx.app, { organizationName: 'Imbiss am Markt' });
  const org: string = me.organization.id;
  const owner = await actorOf(ctx.db, me.id);
  await ctx.db.transaction().execute((tx) => installPack(tx, owner, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));

  const cookies = {
    owner: ownerCookie,
    lead: await userWithRole(ctx.app, ownerCookie, 'Küchenleitung', 'lead@example.org'),
    staff: await userWithRole(ctx.app, ownerCookie, 'Mitarbeiter:in', 'staff@example.org'),
    station: await userWithRole(ctx.app, ownerCookie, 'Station', 'station@example.org'),
    reader: await userWithRole(ctx.app, ownerCookie, 'Prüfer:in', 'reader@example.org'),
  };
  const userId = async (email: string) => (await ctx.db.selectFrom('app_user').select('id').where('email', '=', email).executeTakeFirstOrThrow()).id;
  const users = { owner: me.id as string, lead: await userId('lead@example.org'), staff: await userId('staff@example.org'), station: await userId('station@example.org'), reader: await userId('reader@example.org') };
  const persons = {
    owner: await staffPerson(ctx.db, org, 'Erika', 'Mustermann', 'EM', 'owner', users.owner),
    lead: await staffPerson(ctx.db, org, 'Lena', 'Leitner', 'LL', 'kitchen_lead', users.lead),
    staff: await staffPerson(ctx.db, org, 'Sami', 'Koch', 'SK', 'cook', users.staff),
    cook: await staffPerson(ctx.db, org, 'Ali', 'Demir', 'AD', 'cook'),
  };

  const tpl = await ctx.db.selectFrom('check_template').select(['id', 'key']).where('organization_id', '=', org).execute();
  const templates = Object.fromEntries(tpl.map((t) => [t.key, t.id])) as Record<'chill' | 'cooling' | 'goods_in' | 'cleaning_weekly', string>;
  const eq = await ctx.db.selectFrom('equipment').select(['id', 'name']).where('organization_id', '=', org).execute();
  const equipment = { fridge: eq.find((e) => e.name === 'Kühlschrank 1')!.id, mince: eq.find((e) => e.name === 'Fleischkühlung')!.id };

  /**
   * Records an entry as if the clock showed `at` (tests only: the API never lets anyone backdate). Defaults to the owner
   * and `performedAt = at`.
   */
  async function recordAt(at: Date | string, input: Partial<EntryInput> & Pick<EntryInput, 'templateId' | 'values'>, who: keyof typeof users = 'owner') {
    const when = new Date(at);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(when);
    try {
      return await recordEntry(ctx.db, await actorOf(ctx.db, users[who]), { performedAt: when.toISOString(), ...input });
    } finally {
      vi.useRealTimers();
    }
  }

  const as = (who: keyof typeof cookies) => client(ctx.app, { cookie: cookies[who] });
  return { org, cookies, users, persons, templates, equipment, recordAt, as, owner };
}

/**
 * Dates the plan of `org` back to `since`. `ensureDue` skips windows that closed before a check was assigned, so a test
 * that asks for the dues of a fixed day needs a plan older than that day.
 */
export async function planSince(db: Db, org: string, since: Date) {
  await db.updateTable('check_template').set({ created_at: since }).where('organization_id', '=', org).execute();
  await db.updateTable('check_template_equipment').set({ created_at: since }).where('organization_id', '=', org).execute();
}

/** The plaintext token of the fixture sensor (tests only; the app shows a token once and keeps its hash). */
export const SENSOR_TOKEN = 'ohs_testsens0_abcdefghijklmnopqrstuvwxyz012345';

/**
 * Wave 2 on top of `haccpOrg`: a second site ("Filiale Bahnhof") with its own fridge, an area "Kühlraum" holding both
 * fridges of the main site, the station bound to the main site in German and Turkish, and a sensor on "Kühlschrank 1".
 */
export async function wave2Org(ctx: Ctx) {
  const base = await haccpOrg(ctx);
  const { org } = base;
  const main = (await ctx.db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirstOrThrow()).default_site_id!;
  const branch = (await ctx.db.insertInto('site').values({ organization_id: org, name: 'Filiale Bahnhof', position: 1 }).returning('id').executeTakeFirstOrThrow()).id;
  const coldRoom = (await ctx.db.insertInto('area').values({ organization_id: org, site_id: main, name: 'Kühlraum', color: 'blue' }).returning('id').executeTakeFirstOrThrow()).id;
  await ctx.db.updateTable('equipment').set({ area_id: coldRoom }).where('id', 'in', [base.equipment.fridge, base.equipment.mince]).execute();
  const chilledProfile = (await ctx.db.selectFrom('equipment').select('limit_profile_key').where('id', '=', base.equipment.fridge).executeTakeFirstOrThrow()).limit_profile_key;
  const branchFridge = (await ctx.db
    .insertInto('equipment')
    .values({ organization_id: org, site_id: branch, name: 'Kühlschrank Bahnhof', kind: 'fridge', limit_profile_key: chilledProfile })
    .returning('id')
    .executeTakeFirstOrThrow()).id;
  await ctx.db.insertInto('check_template_equipment').values({ organization_id: org, template_id: base.templates.chill, equipment_id: branchFridge }).execute();
  await ctx.db.insertInto('station_profile').values({ user_id: base.users.station, organization_id: org, site_id: main, default_language: 'de', languages: ['de', 'tr'] }).execute();
  const sensor = (await ctx.db
    .insertInto('sensor_source')
    .values({
      organization_id: org, name: 'Kühlschrank 1', equipment_id: base.equipment.fridge, template_id: base.templates.chill, field_key: 'temp',
      token_prefix: 'testsens', token_hash: createHash('sha256').update(SENSOR_TOKEN).digest('hex'), created_by: base.users.owner,
    })
    .returning('id')
    .executeTakeFirstOrThrow()).id;
  const audit = (await ctx.db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'internal_audit').executeTakeFirstOrThrow()).id;
  return { ...base, sites: { main, branch }, areas: { coldRoom }, branchFridge, sensor, auditTemplate: audit };
}
