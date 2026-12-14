import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, addMonthsKeepDay, todayIn } from '../src/shared/dates.ts';
import { anonymise } from '../src/server/gdpr/service.ts';
import { prunePoliceChecks } from '../src/server/members/policeChecks.ts';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

const today = todayIn('Europe/Berlin');
const yearsAgo = (n: number) => addMonthsKeepDay(today, -12 * n);

async function club() {
  const { cookie } = await setupClub(ctx.app);
  const admin = client(ctx.app, { cookie });
  const youth = (await admin.post('/groups', { name: 'Übungsleitung Jugend', shortCode: 'ULJ', requiresPoliceCheck: true })).body;
  const adults = (await admin.post('/groups', { name: 'Senioren', shortCode: 'SEN' })).body;
  const member = async (lastName: string, groupId?: string, validFrom = '2020-01-01', validTo: string | null = null) => {
    const m = (await admin.post('/members', { lastName, firstName: 'Alex', joinDate: '2020-01-01' })).body;
    if (groupId) expect((await admin.post('/group-memberships', { memberId: m.id, groupId, validFrom, validTo })).status).toBe(201);
    return m as { id: string; personId: string };
  };
  return { cookie, admin, youth, adults, member };
}

describe('police checks (§ 72a SGB VIII)', () => {
  it('flags required persons, records an inspection with a default due date and derives the status', async () => {
    const { admin, youth, member } = await club();
    expect(youth.requiresPoliceCheck).toBe(true);
    const t = await member('Trainer', youth.id);
    await member('Spieler');

    let list = (await admin.get('/police-checks')).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ memberId: t.id, status: 'missing', requiredBy: ['Übungsleitung Jugend'] });
    expect((await admin.get('/overview/counts')).body.policeChecks).toEqual({ missing: 1, overdue: 0, entry: 0, due: 0 });
    expect((await admin.get(`/members/${t.id}`)).body.warnings).toContain('Erweitertes Führungszeugnis fehlt (nötig in Übungsleitung Jugend).');

    // Only the listed fields are stored: anything else a client sends is dropped.
    const issued = addDays(today, -20);
    const r = await admin.post(`/members/${t.id}/police-checks`, { inspectedOn: today, issuedOn: issued, inspectedBy: 'Jugendwartin', relevantEntry: false, content: 'Kein Eintrag', file: 'x' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.validUntil).toBe(addMonthsKeepDay(issued, 60));
    expect(Object.keys(r.body)).not.toContain('content');
    expect((await admin.get('/police-checks')).body[0].status).toBe('valid');
    expect((await admin.get('/overview/counts')).body.policeChecks).toEqual({ missing: 0, overdue: 0, entry: 0, due: 0 });
    expect((await admin.get(`/members/${t.id}`)).body.warnings.join(' ')).not.toContain('Führungszeugnis');

    // A newer inspection decides; due soon, overdue and a relevant entry.
    await admin.post(`/members/${t.id}/police-checks`, { inspectedOn: addDays(today, -1), issuedOn: yearsAgo(5), inspectedBy: 'Vorstand', relevantEntry: false, validUntil: addDays(today, 30) });
    expect((await admin.get('/police-checks')).body[0].status).toBe('valid'); // older inspection date: the first record still decides
    await admin.post(`/members/${t.id}/police-checks`, { inspectedOn: today, issuedOn: yearsAgo(5), inspectedBy: 'Vorstand', relevantEntry: false, validUntil: addDays(today, 30) });
    list = (await admin.get('/police-checks?status=due')).body;
    expect(list).toHaveLength(1);
    expect((await admin.get('/overview/counts')).body.policeChecks.due).toBe(1);
    const detail = (await admin.get(`/members/${t.id}/police-checks`)).body;
    expect(detail).toMatchObject({ status: 'due', requiredBy: ['Übungsleitung Jugend'], validYears: 5 });
    expect(detail.records).toHaveLength(3);
    for (const rec of detail.records) expect((await admin.del(`/members/${t.id}/police-checks/${rec.id}`)).status).toBe(204);
    await admin.post(`/members/${t.id}/police-checks`, { inspectedOn: today, issuedOn: today, inspectedBy: 'Vorstand', relevantEntry: true });
    expect((await admin.get('/police-checks')).body[0].status).toBe('entry');
    expect((await admin.get('/overview/counts')).body.policeChecks.entry).toBe(1);
  });

  it('validates dates and uses the club validity', async () => {
    const { admin, youth, member } = await club();
    const t = await member('Trainer', youth.id);
    const post = (b: Record<string, unknown>) => admin.post(`/members/${t.id}/police-checks`, { inspectedBy: 'Vorstand', relevantEntry: false, ...b });
    expect((await post({ inspectedOn: addDays(today, 1), issuedOn: today })).body.errors[0].field).toBe('inspectedOn');
    expect((await post({ inspectedOn: addDays(today, -5), issuedOn: today })).body.errors[0].field).toBe('issuedOn');
    expect((await post({ inspectedOn: today, issuedOn: today, validUntil: today })).body.errors[0].field).toBe('validUntil');
    expect((await admin.put('/police-checks/settings', { validYears: 11 })).status).toBe(400);
    expect((await admin.put('/police-checks/settings', { validYears: 3 })).status).toBe(200);
    expect((await post({ inspectedOn: today, issuedOn: today })).body.validUntil).toBe(addMonthsKeepDay(today, 36));
    // A record past its due date is overdue.
    const old = await member('Alt', youth.id);
    expect((await admin.post(`/members/${old.id}/police-checks`, { inspectedOn: yearsAgo(6), issuedOn: yearsAgo(6), inspectedBy: 'Vorstand', relevantEntry: false, validUntil: yearsAgo(1) })).status).toBe(201);
    expect((await admin.get('/police-checks?status=overdue')).body.map((r: { memberId: string }) => r.memberId)).toEqual([old.id]);
    expect((await admin.get('/overview/counts')).body.policeChecks.overdue).toBe(1);
  });

  it('is hidden from roles without the proofs right and limited to a scoped grant', async () => {
    const { cookie, admin, youth, adults, member } = await club();
    const t = await member('Trainer', youth.id);
    const s = await member('Senior', adults.id);
    await admin.post(`/members/${s.id}/police-checks`, { inspectedOn: today, issuedOn: today, inspectedBy: 'Vorstand', relevantEntry: false });

    const treasurer = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Kassenwart') });
    expect((await treasurer.get('/police-checks')).status).toBe(403);
    expect((await treasurer.get(`/members/${t.id}/police-checks`)).status).toBe(403);
    expect((await treasurer.get('/overview/counts')).body.policeChecks).toBeNull();
    expect((await treasurer.get(`/members/${t.id}`)).body.warnings.join(' ')).not.toContain('Führungszeugnis');
    // Not on the member timeline either.
    expect((await treasurer.get(`/members/${s.id}`)).body.timeline.map((e: { action: string }) => e.action)).not.toContain('police_check.recorded');

    const roles = (await admin.get('/roles')).body as { permissions: Record<string, string> }[];
    const role = (await admin.post('/roles', { name: 'Jugendwart', permissions: { ...Object.fromEntries(Object.keys(roles[0]!.permissions).map((k) => [k, 'none'])), members: 'read', proofs: 'write' } })).body;
    const created = await admin.post('/users', { name: 'Jugendwart', email: 'jugend@example.org', grants: [{ roleId: role.id, scopeGroupIds: [youth.id] }] });
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const warden = client(ctx.app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
    expect((await warden.get('/police-checks')).body.map((r: { memberId: string }) => r.memberId)).toEqual([t.id]);
    expect((await warden.post(`/members/${t.id}/police-checks`, { inspectedOn: today, issuedOn: today, inspectedBy: 'Jugendwart', relevantEntry: false })).status).toBe(201);
    expect((await warden.post(`/members/${s.id}/police-checks`, { inspectedOn: today, issuedOn: today, inspectedBy: 'Jugendwart', relevantEntry: false })).status).toBe(404);
    expect((await warden.put('/police-checks/settings', { validYears: 2 })).status).toBe(403);
    // Counts only for club-wide readers.
    expect((await warden.get('/overview/counts')).body.policeChecks).toBeNull();
  });

  it('keeps clubs apart', async () => {
    const { admin, youth, member } = await club();
    await member('Trainer', youth.id);
    const org = (await sql<{ id: string }>`insert into organization (name) values ('Anderer Verein') returning id`.execute(ctx.db)).rows[0]!.id;
    const person = (await sql<{ id: string }>`insert into person (organization_id, last_name) values (${org}, 'Fremd') returning id`.execute(ctx.db)).rows[0]!.id;
    await sql`insert into police_check (organization_id, person_id, inspected_on, issued_on, inspected_by, relevant_entry, valid_until) values (${org}, ${person}, ${today}, ${today}, 'X', true, ${addDays(today, 10)})`.execute(ctx.db);
    const list = (await admin.get('/police-checks')).body;
    expect(list.map((r: { name: string }) => r.name)).toEqual(['Trainer, Alex']);
    expect((await admin.get('/overview/counts')).body.policeChecks).toEqual({ missing: 1, overdue: 0, entry: 0, due: 0 });
  });

  it('keeps records only while a requiring spell runs, then three months after it or the inspection, and deletes on anonymisation', async () => {
    const { admin, youth, adults, member } = await club();
    const camp = (await admin.post('/groups', { name: 'Ferienlager', shortCode: 'FLG', requiresPoliceCheck: true })).body;
    const left = await member('Ehemals', youth.id, '2020-01-01', addDays(addMonthsKeepDay(today, -3), -2));
    const recent = await member('Kürzlich', youth.id, '2020-01-01', addMonthsKeepDay(today, -2));
    const active = await member('Aktiv', youth.id);
    const helper = await member('Helfer', adults.id);
    const switched = await member('Abgeschaltet', camp.id);
    const upcoming = await member('Bald', youth.id, addDays(today, 30));
    const record = (m: { id: string }, on: string) => admin.post(`/members/${m.id}/police-checks`, { inspectedOn: on, issuedOn: on, inspectedBy: 'Vorstand', relevantEntry: false });
    for (const m of [left, recent, active, helper, switched, upcoming]) expect((await record(m, yearsAgo(1))).status).toBe(201);
    // Not (yet) in a requiring group, but inspected recently: the board has three months to add them.
    const newcomer = await member('Neu', adults.id);
    expect((await record(newcomer, addDays(today, -10))).status).toBe(201);
    // The camp no longer requires the check: its spell stops counting.
    expect((await admin.patch(`/groups/${camp.id}`, { requiresPoliceCheck: false })).status).toBe(200);

    expect(await prunePoliceChecks(ctx.db)).toBe(3);
    const kept = (await ctx.db.selectFrom('police_check').select('person_id').execute()).map((r) => r.person_id).sort();
    expect(kept).toEqual([recent.personId, active.personId, upcoming.personId, newcomer.personId].sort());
    expect(await ctx.db.selectFrom('audit_event').select('entity_id').where('action', '=', 'police_check.expired').execute()).toHaveLength(3);
    expect(await prunePoliceChecks(ctx.db)).toBe(0);

    const org = (await admin.get('/auth/me')).body.organization.id;
    await ctx.db.transaction().execute((tx) => anonymise(tx, org, active.personId));
    expect(await ctx.db.selectFrom('police_check').select('id').where('person_id', '=', active.personId).execute()).toHaveLength(0);
  });
});
