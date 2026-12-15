import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, ensureDue, isoWeekdayOf, orgDay } from '../../src/server/haccp/due.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from '../helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

describe('onboarding', () => {
  let cookie: string;
  let org: string;
  let owner: ReturnType<typeof client>;
  beforeEach(async () => {
    await reset(ctx.db);
    const s = await setupOrganization(ctx.app, { organizationName: 'Imbiss am Markt' });
    cookie = s.cookie;
    org = s.me.organization.id;
    owner = client(ctx.app, { cookie });
  });

  it('Imbiss in five minutes: type, two fridges, a freezer, a fryer, Monday closed → Tuesday shows their checks', async () => {
    const start = await owner.get('/onboarding');
    expect(start.body).toMatchObject({ businessType: null, onboardedAt: null, steps: { businessType: false, equipment: false, closedDays: false } });

    const r = await owner.post('/packs/imbiss/install', {
      businessType: 'imbiss',
      equipment: [
        { name: 'Kühlschrank 1', kind: 'fridge', limitProfileKey: 'chilled' },
        { name: 'Kühlschrank 2', kind: 'fridge', limitProfileKey: 'chilled' },
        { name: 'Tiefkühler', kind: 'freezer', limitProfileKey: 'frozen' },
        { name: 'Fritteuse', kind: 'fryer' },
      ],
    });
    expect(r.status).toBe(200);
    // Closed days belong to the plan (lane L1); the wizard calls POST /plan/closed-days. Same row here.
    await ctx.db.insertInto('closed_day').values({ organization_id: org, kind: 'weekly', weekday: 1 }).execute();

    const mid = await owner.get('/onboarding');
    expect(mid.body).toMatchObject({ businessType: 'imbiss', onboardedAt: null, steps: { businessType: true, equipment: true, closedDays: true } });

    let day = addDays(await orgDay(ctx.db, org), 1);
    while (isoWeekdayOf(day) !== 1) day = addDays(day, 1);
    await ensureDue(ctx.db, org, day);
    // Nothing falls due on the closed Monday; the weekly checks move to Tuesday.
    expect(await ctx.db.selectFrom('check_due').select('id').where('organization_id', '=', org).where('due_on', '=', day).execute()).toEqual([]);
    await ensureDue(ctx.db, org, addDays(day, 1));
    const dues = await ctx.db
      .selectFrom('check_due as d')
      .innerJoin('check_template as t', 't.id', 'd.template_id')
      .leftJoin('equipment as e', 'e.id', 'd.equipment_id')
      .select(['t.key', 'e.name'])
      .where('d.organization_id', '=', org)
      .where('d.due_on', '=', addDays(day, 1))
      .execute();
    const tiles = dues.filter((d) => d.name).map((d) => `${d.key}:${d.name}`).sort();
    expect(tiles).toEqual(['chill:Kühlschrank 1', 'chill:Kühlschrank 2', 'freeze:Tiefkühler', 'frying_oil:Fritteuse']);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('organization_id', '=', org).where('action', '=', 'pack.installed').execute()).toHaveLength(1);
  });

  it('completes once, tells the overview, and only for plan writers', async () => {
    expect((await owner.get('/overview/counts')).body.setup.haccp).toBe(false);
    const staff = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Mitarbeiter:in', 'koch@example.org') });
    expect((await staff.get('/onboarding')).status).toBe(200);
    expect((await staff.post('/onboarding/complete', {})).status).toBe(403);

    const done = await owner.post('/onboarding/complete', {});
    expect(done.status).toBe(200);
    expect(done.body.onboardedAt).toBeTruthy();
    const again = await owner.post('/onboarding/complete', {});
    expect(again.body.onboardedAt).toBe(done.body.onboardedAt);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('organization_id', '=', org).where('action', '=', 'haccp_settings.updated').execute()).toHaveLength(1);
    expect((await owner.get('/overview/counts')).body.setup.haccp).toBe(true);
    // The owner who finished the wizard can record checks: the account has a team person now.
    expect((await owner.get('/auth/me')).body.staffPersonId).toBeTruthy();
  });
});
