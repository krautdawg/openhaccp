import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { processJobs } from '../src/server/jobs/worker.ts';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

async function group(name: string, shortCode: string) {
  return (await admin.post('/groups', { name, shortCode, kind: 'division', color: 'gruen' })).body.id as string;
}
/** A member of a second club, written directly (the test instance runs single-tenant). */
async function foreignMember() {
  const org = await ctx.db.insertInto('organization').values({ name: 'Anderer Verein' } as never).returning('id').executeTakeFirstOrThrow();
  const person = await ctx.db.insertInto('person').values({ organization_id: org.id, last_name: 'Fremd' } as never).returning('id').executeTakeFirstOrThrow();
  return (await ctx.db.insertInto('member').values({ organization_id: org.id, person_id: person.id, membership_number: '1', status: 'active', join_date: '2024-01-01' }).returning('id').executeTakeFirstOrThrow()).id;
}
async function member(lastName: string, groupIds: string[] = []) {
  const res = await admin.post('/members', { lastName, firstName: 'Max', joinDate: '2024-01-01', groupIds });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

describe('termination with consequences (M02)', () => {
  it('offers statutory and goodwill dates, reasons, and lists what ends', async () => {
    await admin.patch('/organization', { noticeWeeks: 12, exitAt: 'year_end', exitReasons: ['Umzug', 'Studium'] });
    const fb = await group('Fußball', 'FB');
    const m = await member('Braun', [fb]);
    const plan = await admin.post('/fee-plans', { name: 'Erwachsene', version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } });
    await admin.post(`/members/${m}/fee-assignments`, { feePlanId: plan.body.id, validFrom: '2024-01-01' });

    const p = await admin.get(`/members/${m}/termination-preview?noticeDate=2026-12-04`);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body).toMatchObject({ statutoryDate: '2027-12-31', goodwillDate: '2026-12-31', exitDate: '2027-12-31', reasons: ['Umzug', 'Studium'], rule: '12 Wochen Frist zum Jahresende' });
    expect(p.body.groups).toEqual([expect.objectContaining({ groupName: 'Fußball', validTo: null })]);
    expect(p.body.fees).toEqual([expect.objectContaining({ planName: 'Erwachsene', amountCents: 12000, intervalMonths: 12 })]);
    expect(p.body.paysFor).toEqual([]);

    // Inside the notice period the goodwill date is the statutory one: no second choice.
    expect((await admin.get(`/members/${m}/termination-preview?noticeDate=2026-09-01`)).body.goodwillDate).toBeNull();
  });

  it('ends the ticked lines only, and revoking restores the previous end dates exactly', async () => {
    const fb = await group('Fußball', 'FB');
    const vs = await group('Vorstand', 'VS');
    const m = await member('Braun', [fb]);
    // A board term that would end after the exit on its own.
    const board = await admin.post('/group-memberships', { memberId: m, groupId: vs, validFrom: '2024-01-01' });
    await admin.patch(`/group-memberships/${board.body.id}`, { validTo: '2030-06-30' });
    const plan = await admin.post('/fee-plans', { name: 'Erwachsene', version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } });
    await admin.post(`/members/${m}/fee-assignments`, { feePlanId: plan.body.id, validFrom: '2024-01-01' });

    const pre = (await admin.get(`/members/${m}/termination-preview?noticeDate=2026-12-04&exitDate=2029-12-31`)).body;
    const fbLine = pre.groups.find((g: { groupName: string }) => g.groupName === 'Fußball').id;
        const res = await admin.post(`/members/${m}/resign`, { noticeDate: '2026-12-04', exitDate: '2029-12-31', exitReason: 'Umzug', endGroupMembershipIds: [fbLine], endFeeAssignmentIds: [pre.fees[0].id] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const byGroup = (ms: { groupName: string; validTo: string | null }[], n: string) => ms.find((x) => x.groupName === n)!.validTo;
    expect(byGroup(res.body.memberships, 'Fußball')).toBe('2029-12-31');
    expect(byGroup(res.body.memberships, 'Vorstand')).toBe('2030-06-30');
    const feeRow = await ctx.db.selectFrom('fee_assignment').select('valid_to').where('member_id', '=', m).executeTakeFirstOrThrow();
    expect(feeRow.valid_to).toBe('2029-12-31');

    const back = await admin.post(`/members/${m}/withdraw-resignation`, {});
    expect(back.status).toBe(200);
    expect(back.body.status).toBe('active');
    expect(byGroup(back.body.memberships, 'Fußball')).toBeNull();
    expect(byGroup(back.body.memberships, 'Vorstand')).toBe('2030-06-30');
    expect((await ctx.db.selectFrom('fee_assignment').select('valid_to').where('member_id', '=', m).executeTakeFirstOrThrow()).valid_to).toBeNull();
    expect((await ctx.db.selectFrom('member').select('termination_ended').where('id', '=', m).executeTakeFirstOrThrow()).termination_ended).toBeNull();
  });

  it('restores a line with its own later end date after a revoke', async () => {
    const vs = await group('Vorstand', 'VS');
    const m = await member('Braun');
    const board = await admin.post('/group-memberships', { memberId: m, groupId: vs, validFrom: '2024-01-01' });
    await admin.patch(`/group-memberships/${board.body.id}`, { validTo: '2030-06-30' });
    // Without a list everything that runs past the exit ends (the behaviour before this change).
    await admin.post(`/members/${m}/resign`, { noticeDate: '2026-12-04', exitDate: '2029-12-31' });
    expect((await admin.get(`/members/${m}`)).body.memberships[0].validTo).toBe('2029-12-31');
    const audit = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'member.resigned').executeTakeFirstOrThrow();
    expect(audit.diff).toMatchObject({ endedGroups: 1, endedFees: 0 });
    await admin.post(`/members/${m}/withdraw-resignation`, {});
    expect((await admin.get(`/members/${m}`)).body.memberships[0].validTo).toBe('2030-06-30');
  });

  it('names the household members this person pays for', async () => {
    const parent = await member('Braun');
    const kid = await member('Braun-Kind');
    const personId = (await admin.get(`/members/${parent}`)).body.personId;
    const hh = await admin.post('/households', { name: 'Braun', payerPersonId: personId, memberIds: [parent, kid] });
    expect(hh.status, JSON.stringify(hh.body)).toBe(201);
    const p = await admin.get(`/members/${parent}/termination-preview?noticeDate=2026-12-04`);
    expect(p.body.paysFor).toEqual([expect.objectContaining({ id: kid })]);
  });

  it('hides money details from a division lead without the rights and keeps other clubs out', async () => {
    const fb = await group('Fußball', 'FB');
    const m = await member('Braun', [fb]);
    const lead = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Abteilungsleitung', [fb]) });
    const p = await lead.get(`/members/${m}/termination-preview?noticeDate=2026-12-04`);
    expect(p.status).toBe(200);
    expect(p.body.mandate).toBeNull();
    expect(p.body.fees).toEqual([]);

    expect((await admin.get(`/members/${await foreignMember()}/termination-preview?noticeDate=2026-12-04`)).status).toBe(404);
  });
});

describe('mass edit (M09)', () => {
  it('takes the fee lock before the member lock, like fee runs and fee edits do', async () => {
    const m = await member('Lock');
    const plan = await admin.post('/fee-plans', { name: 'Erwachsene', version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } });
    await admin.post(`/members/${m}/fee-assignments`, { feePlanId: plan.body.id, validFrom: '2024-01-01' });
    const org = (await admin.get('/auth/me')).body.organization.id as string;
    // A fee run holds the fee lock; the resignation waits for it without holding the member row meanwhile.
    const { pending, memberFree } = await ctx.db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${`fees:${org}`}))`.execute(tx);
      const pending = admin.post(`/members/${m}/resign`, { noticeDate: '2026-12-04', exitDate: '2029-12-31', exitReason: 'Umzug' });
      for (let i = 0; i < 100; i++) {
        const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like '%pg_advisory_xact_lock%'`.execute(ctx.db);
        if (rows[0]!.n) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      const memberFree = await ctx.db.transaction().execute(async (t2) => {
        try {
          await sql`select id from member where id = ${m} for update nowait`.execute(t2);
          return true;
        } catch {
          return false;
        }
      });
      return { pending, memberFree };
    });
    expect(memberFree).toBe(true);
    expect((await pending).status).toBe(200);
  });

  it('changes a member listed twice in a bulk action once', async () => {
    const a = await member('Doppelt');
    await ctx.db.updateTable('member').set({ payment_method: 'direct_debit' }).where('id', '=', a).execute();
    const run = await admin.post('/members/bulk', { ids: [a, a], action: 'set_payment_method', paymentMethod: 'transfer' });
    expect(run.body).toMatchObject({ succeeded: 1, skipped: [] });
    expect(run.body.changes).toHaveLength(1);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'member.payment_method').where('entity_id', '=', a).execute()).toHaveLength(1);
  });

  it('previews a payment-method change per member without writing, then applies it with an audit event each', async () => {
    const a = await member('Becker');
    const b = await member('Braun');
    await admin.patch(`/members/${a}/payment-method`, { paymentMethod: 'direct_debit' });
    await admin.patch(`/members/${b}/payment-method`, { paymentMethod: 'transfer' });

    const dry = await admin.post('/members/bulk', { ids: [a, b], action: 'set_payment_method', paymentMethod: 'transfer', dryRun: true });
    expect(dry.status, JSON.stringify(dry.body)).toBe(200);
    expect(dry.body.changes).toEqual([expect.objectContaining({ id: a, name: 'Becker, Max', before: 'Lastschrift', after: 'Überweisung', from: 'direct_debit' })]);
    expect(dry.body.skipped).toEqual([expect.objectContaining({ id: b, reason: 'Hat diese Zahlweise schon.' })]);
    expect((await ctx.db.selectFrom('member').select('payment_method').where('id', '=', a).executeTakeFirstOrThrow()).payment_method).toBe('direct_debit');
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'member.bulk.set_payment_method').execute()).toHaveLength(0);

    const run = await admin.post('/members/bulk', { ids: [a], action: 'set_payment_method', paymentMethod: 'transfer' });
    expect(run.body.succeeded).toBe(1);
    expect((await ctx.db.selectFrom('member').select('payment_method').where('id', '=', a).executeTakeFirstOrThrow()).payment_method).toBe('transfer');
    const events = await ctx.db.selectFrom('audit_event').select(['action', 'entity_id']).where('action', 'in', ['member.payment_method', 'member.bulk.set_payment_method']).execute();
    expect(events.filter((e) => e.action === 'member.payment_method').map((e) => e.entity_id)).toContain(a);
    expect(events.some((e) => e.action === 'member.bulk.set_payment_method')).toBe(true);

    // Undo is the same action with the previous value.
    await admin.post('/members/bulk', { ids: [a], action: 'set_payment_method', paymentMethod: run.body.changes[0].from });
    expect((await ctx.db.selectFrom('member').select('payment_method').where('id', '=', a).executeTakeFirstOrThrow()).payment_method).toBe('direct_debit');
  });

  it('refuses payment-method changes without fee write rights and needs the right fields', async () => {
    const fb = await group('Fußball', 'FB');
    const a = await member('Becker', [fb]);
    const lead = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Abteilungsleitung', [fb]) });
    expect((await lead.post('/members/bulk', { ids: [a], action: 'set_payment_method', paymentMethod: 'cash', dryRun: true })).status).toBe(403);
    expect((await admin.post('/members/bulk', { ids: [a], action: 'set_payment_method' })).status).toBe(400);
    expect((await admin.post('/members/bulk', { ids: [a], action: 'add_to_group', date: '2026-01-01' })).status).toBe(400);
  });

  it('dry-runs a group change with before and after, and skips members of another club', async () => {
    const fb = await group('Fußball', 'FB');
    const a = await member('Becker');
    const foreign = await foreignMember();
    const dry = await admin.post('/members/bulk', { ids: [a, foreign], action: 'add_to_group', groupId: fb, date: '2026-12-04', dryRun: true });
    expect(dry.body.changes).toEqual([expect.objectContaining({ id: a, before: 'nicht in Fußball', after: 'in Fußball ab 04.12.2026' })]);
    expect(dry.body.skipped.map((s: { id: string }) => s.id)).toEqual([foreign]);
    expect(await ctx.db.selectFrom('group_membership').select('id').where('member_id', '=', a).execute()).toHaveLength(0);
  });
});

describe('bulk fee assignment (#171)', () => {
  const plan = async (name: string) => (await admin.post('/fee-plans', { name, version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } })).body.id as string;

  it('assigns a main fee to many members, skips conflicts with a reason, audits each and can be undone', async () => {
    const adults = await plan('Erwachsene');
    const old = await plan('Alt');
    const [a, b, c, d] = [await member('Becker'), await member('Braun'), await member('Clausen'), await member('Dorn')];
    await admin.post(`/members/${d}/fee-assignments`, { feePlanId: old, validFrom: '2024-01-01' });

    const dry = await admin.post('/members/bulk', { ids: [a, b, c, d], action: 'assign_fee', feePlanId: adults, date: '2027-01-01', dryRun: true });
    expect(dry.status, JSON.stringify(dry.body)).toBe(200);
    expect(dry.body.changes.map((x: { id: string }) => x.id)).toEqual([a, b, c]);
    expect(dry.body.changes[0]).toMatchObject({ before: 'ohne diesen Beitrag', after: 'Erwachsene ab 01.01.2027' });
    expect(dry.body.skipped).toEqual([{ id: d, reason: 'Hat zu diesem Datum schon einen Hauptbeitrag.' }]);
    expect(await ctx.db.selectFrom('fee_assignment').select('id').where('fee_plan_id', '=', adults).execute()).toHaveLength(0);

    const run = await admin.post('/members/bulk', { ids: [a, b, c, d], action: 'assign_fee', feePlanId: adults, date: '2027-01-01' });
    expect(run.body.succeeded).toBe(3);
    const rows = await ctx.db.selectFrom('fee_assignment').select(['member_id', 'is_main', 'valid_from', 'valid_to']).where('fee_plan_id', '=', adults).execute();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.is_main && r.valid_from === '2027-01-01' && r.valid_to === null)).toBe(true);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'member.fee_assigned').where('entity_id', 'in', [a, b, c]).execute()).toHaveLength(3);

    // Running it again changes nothing: everyone has the fee already.
    const again = await admin.post('/members/bulk', { ids: [a, b, c], action: 'assign_fee', feePlanId: adults, date: '2027-06-01', dryRun: true });
    expect(again.body.changes).toHaveLength(0);
    expect(new Set(again.body.skipped.map((s: { reason: string }) => s.reason))).toEqual(new Set(['Hat diesen Beitrag zu diesem Datum schon.']));

    // Undo deletes the new assignments by the ids the result names.
    for (const x of run.body.changes) expect((await admin.del(`/fee-assignments/${x.from}`)).status).toBe(204);
    expect(await ctx.db.selectFrom('fee_assignment').select('id').where('fee_plan_id', '=', adults).execute()).toHaveLength(0);
  });

  it('adds an extra fee next to a main fee, and refuses retired plans, missing fields and members without fee rights', async () => {
    const fb = await group('Fußball', 'FB');
    const adults = await plan('Erwachsene');
    const extra = await plan('Hallennutzung');
    const a = await member('Becker', [fb]);
    await admin.post(`/members/${a}/fee-assignments`, { feePlanId: adults, validFrom: '2024-01-01' });

    const run = await admin.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: extra, isMain: false, date: '2027-01-01' });
    expect(run.body.succeeded).toBe(1);
    expect(run.body.changes[0].after).toBe('Hallennutzung (zusätzlich) ab 01.01.2027');

    await admin.post(`/fee-plans/${extra}/retire`, {});
    expect((await admin.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: extra, isMain: false, date: '2028-01-01' })).status).toBe(409);
    expect((await admin.post('/members/bulk', { ids: [a], action: 'assign_fee', date: '2027-01-01' })).status).toBe(400);
    expect((await admin.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: adults })).status).toBe(400);
    const lead = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Abteilungsleitung', [fb]) });
    expect((await lead.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: adults, date: '2027-01-01', dryRun: true })).status).toBe(403);
  });
});

describe('bulk fee assignment rights (#171)', () => {
  const plan = async (name: string) => (await admin.post('/fee-plans', { name, version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } })).body.id as string;

  it('lets the treasurer (members read, fees write) assign fees, but not change groups', async () => {
    const fb = await group('Fußball', 'FB');
    const adults = await plan('Erwachsene');
    const a = await member('Becker');
    const kasse = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Kassenwart') });
    const run = await kasse.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: adults, date: '2027-01-01' });
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect(run.body.succeeded).toBe(1);
    expect((await kasse.post('/members/bulk', { ids: [a], action: 'add_to_group', groupId: fb, date: '2027-01-01', dryRun: true })).status).toBe(403);
  });

  it('refuses a fee writer without a second factor, and a plan of another club', async () => {
    const adults = await plan('Erwachsene');
    const a = await member('Becker');
    const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
    const created = await admin.post('/users', { name: 'Ohne Faktor', email: 'ohne@example.org', grants: [{ roleId: roles.find((r) => r.name === 'Kassenwart')!.id, scopeGroupIds: null }] });
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const noTotp = client(ctx.app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
    const refused = await noTotp.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: adults, date: '2027-01-01', dryRun: true });
    expect(refused.status).toBe(403);
    expect(refused.body.type).toContain('totp-required');

    const org = await ctx.db.insertInto('organization').values({ name: 'Anderer Verein' } as never).returning('id').executeTakeFirstOrThrow();
    const foreign = await ctx.db.insertInto('fee_plan').values({ organization_id: org.id, name: 'Fremd', line_text: 'Fremd' } as never).returning('id').executeTakeFirstOrThrow();
    expect((await admin.post('/members/bulk', { ids: [a], action: 'assign_fee', feePlanId: foreign.id, date: '2027-01-01', dryRun: true })).status).toBe(404);
  });

  it('stops a queued assignment job when the second factor was reset meanwhile', async () => {
    const adults = await plan('Erwachsene');
    const person = await ctx.db.selectFrom('organization').select('id as organization_id').executeTakeFirstOrThrow();
    const ids: string[] = [];
    for (let i = 0; i < 101; i++) {
      const p = await ctx.db.insertInto('person').values({ organization_id: person.organization_id, last_name: `Job${i}` } as never).returning('id').executeTakeFirstOrThrow();
      ids.push((await ctx.db.insertInto('member').values({ organization_id: person.organization_id, person_id: p.id, membership_number: `J${i}`, status: 'active', join_date: '2024-01-01' }).returning('id').executeTakeFirstOrThrow()).id);
    }
    const kasse = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Kassenwart') });
    const queued = await kasse.post('/members/bulk', { ids, action: 'assign_fee', feePlanId: adults, date: '2027-01-01' });
    expect(queued.status, JSON.stringify(queued.body)).toBe(202);
    await ctx.db.updateTable('app_user').set({ totp_enabled_at: null }).where('email', '=', 'kassenwart@example.org').execute();
    await processJobs(ctx.db);
    const job = await ctx.db.selectFrom('job').select(['status', 'error']).where('id', '=', queued.body.id).executeTakeFirstOrThrow();
    expect(job.status).toBe('failed');
    expect(await ctx.db.selectFrom('fee_assignment').select('id').where('fee_plan_id', '=', adults).execute()).toHaveLength(0);
  });

  it('treats an assignment ending on the start date as overlapping, one ending the day before as free', async () => {
    const adults = await plan('Erwachsene');
    const [a, b] = [await member('Becker'), await member('Braun')];
    await admin.post(`/members/${a}/fee-assignments`, { feePlanId: adults, validFrom: '2024-01-01', validTo: '2026-12-31' });
    await admin.post(`/members/${b}/fee-assignments`, { feePlanId: adults, validFrom: '2024-01-01', validTo: '2027-01-01' });
    const run = await admin.post('/members/bulk', { ids: [a, b], action: 'assign_fee', feePlanId: adults, date: '2027-01-01' });
    expect(run.body.changes.map((c: { id: string }) => c.id)).toEqual([a]);
    expect(run.body.skipped.map((c: { id: string }) => c.id)).toEqual([b]);
  });
});

describe('member list money columns', () => {
  it('adds fee, payment, mandate and open amount only with the matching rights', async () => {
    const fb = await group('Fußball', 'FB');
    const a = await member('Becker', [fb]);
    await admin.patch(`/members/${a}/payment-method`, { paymentMethod: 'direct_debit' });
    const plan = await admin.post('/fee-plans', { name: 'Erwachsene', version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } });
    await admin.post(`/members/${a}/fee-assignments`, { feePlanId: plan.body.id, validFrom: '2024-01-01' });

    const list = await admin.get('/members');
    expect(list.body.items[0]).toMatchObject({ feePlan: 'Erwachsene', paymentMethod: 'direct_debit', mandate: 'none', openCents: 0 });
    expect(list.body.openTotalCents).toBe(0);

    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Trainer:in', [fb]) });
    const t = await trainer.get('/members');
    expect(t.body.items[0]).not.toHaveProperty('feePlan');
    expect(t.body.items[0]).not.toHaveProperty('openCents');
    expect(t.body).not.toHaveProperty('openTotalCents');
  });
});
