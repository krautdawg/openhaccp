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
