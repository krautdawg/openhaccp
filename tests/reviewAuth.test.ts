import { readFile } from 'node:fs/promises';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { anonymise } from '../src/server/gdpr/service.ts';
import { client, enrollTotp, reset, setupClub, testApp, userWithRole } from './helpers.ts';

// Regressions for the pre-merge auth and privacy review: finance data only within each finance module's own scope.
const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let org: string;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

beforeEach(async () => {
  await reset(ctx.db);
  const s = await setupClub(ctx.app);
  adminCookie = s.cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  org = (await admin.get('/auth/me')).body.organization.id;
  await admin.patch('/organization', { creditorId: 'DE98ZZZ09999999999', iban: 'DE89370400440532013000', street: 'Sportplatzweg 1', postalCode: '12345', city: 'Musterstadt' });
});

const member = async (lastName: string, groupId?: string) => {
  const m = (await admin.post('/members', { lastName, firstName: 'Test', joinDate: '2020-01-01' })).body as { id: string; personId: string };
  if (groupId) expect((await admin.post('/group-memberships', { memberId: m.id, groupId, validFrom: '2020-01-01' })).status).toBe(201);
  return m;
};
const issue = async (memberId: string, cents = 12000) => {
  const inv = await admin.post('/invoices', { memberId, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: cents }] });
  expect((await admin.post(`/invoices/${inv.body.id}/issue`, {})).status).toBe(200);
};

/** A user holding custom roles, each with its own permissions and optional group scope. */
async function userWith(email: string, grants: { perms: Record<string, string>; scope?: string[] }[], enroll = true) {
  const keys = Object.keys(((await admin.get('/roles')).body as { permissions: Record<string, string> }[])[0]!.permissions);
  const roles = [];
  for (const [i, g] of grants.entries()) {
    const r = await admin.post('/roles', { name: `${email} ${i}`, permissions: { ...Object.fromEntries(keys.map((k) => [k, 'none'])), ...g.perms } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    roles.push({ roleId: r.body.id, scopeGroupIds: g.scope ?? null });
  }
  const created = await admin.post('/users', { name: email, email, grants: roles });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
  const cookie = `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
  if (enroll && res.json().mfa?.required) await enrollTotp(ctx.app, cookie);
  return client(ctx.app, { cookie });
}

describe('member list money columns', () => {
  it('shows each finance column only inside that module’s scope and with the second factor', async () => {
    const a = (await admin.post('/groups', { name: 'Fußball', shortCode: 'FB' })).body;
    const b = (await admin.post('/groups', { name: 'Tennis', shortCode: 'TN' })).body;
    const ma = await member('Inside', a.id);
    const mb = await member('Outside', b.id);
    await issue(ma.id, 12000);
    await issue(mb.id, 5000);
    // All members readable, finance only for group A.
    const u = await userWith('kasse-a@example.org', [{ perms: { members: 'read' } }, { perms: { fees: 'read', sepa: 'read', invoices: 'read' }, scope: [a.id] }]);
    const list = (await u.get('/members?limit=50')).body;
    const row = (id: string) => list.items.find((x: { id: string }) => x.id === id);
    expect(row(ma.id)).toMatchObject({ openCents: 12000, mandate: 'none' });
    expect(row(mb.id)).toBeDefined();
    for (const k of ['openCents', 'mandate', 'feePlan', 'paymentMethod']) expect(row(mb.id)).not.toHaveProperty(k);
    expect(list.openTotalCents).toBe(12000);
    // A parent inside the scope who pays for a child outside it does not reveal the child's invoices.
    const parent = await member('Parent', a.id);
    expect((await admin.post('/households', { name: 'Familie', payerPersonId: parent.personId, memberIds: [parent.id, mb.id] })).status).toBe(201);
    // As a fee run does: the child's invoice addressed to the household payer.
    const draft = (await admin.post('/invoices', { memberId: mb.id, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: 3000 }] })).body;
    await ctx.db.updateTable('invoice').set({ recipient_person_id: parent.personId }).where('id', '=', draft.id).execute();
    expect((await admin.post(`/invoices/${draft.id}/issue`, {})).status).toBe(200);
    const again = (await u.get('/members?limit=50')).body;
    expect(again.items.find((x: { id: string }) => x.id === parent.id).openCents).toBe(0);
    expect(again.openTotalCents).toBe(12000);
    expect((await u.get('/members?openBalance=true')).body.items.map((x: { id: string }) => x.id)).toEqual([ma.id]);
    // A money facet answers only inside the module scope too.
    expect((await u.get('/members?openBalance=true')).body.items.map((x: { id: string }) => x.id)).toEqual([ma.id]);
    // Admin (club-wide) sees both.
    expect((await admin.get('/members?limit=50')).body.openTotalCents).toBe(20000); // the household invoice counts once, though it shows on child and payer rows

    // Finance write obliges TOTP; without it, no finance columns and no money facets.
    const noTotp = await userWith('kasse-ohne@example.org', [{ perms: { members: 'read', invoices: 'write' } }], false);
    const plain = (await noTotp.get('/members?limit=50')).body;
    expect(plain.items).toHaveLength(3);
    expect(plain.items[0]).not.toHaveProperty('openCents');
    expect(plain.openTotalCents).toBeUndefined();
    expect((await noTotp.get('/members?openBalance=true')).status).toBe(403);
  });
});

describe('payer statement', () => {
  it('needs club-wide invoice access, since it shows the whole payer account', async () => {
    const a = (await admin.post('/groups', { name: 'Fußball', shortCode: 'FB' })).body;
    const child = await member('Kind', a.id);
    await issue(child.id);
    const scoped = await userWith('abt@example.org', [{ perms: { members: 'read', fees: 'read', invoices: 'read' }, scope: [a.id] }]);
    expect((await scoped.get(`/members/${child.id}/statement`)).status).toBe(403);
    expect((await scoped.get(`/members/${child.id}/statement.pdf`)).status).toBe(403);
    const treasurer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Kassenwart') });
    expect((await treasurer.get(`/members/${child.id}/statement`)).body.balanceCents).toBe(12000);
  });

  it('lists only household members inside the fees scope', async () => {
    const a = (await admin.post('/groups', { name: 'Fußball', shortCode: 'FB' })).body;
    const b = (await admin.post('/groups', { name: 'Tennis', shortCode: 'TN' })).body;
    const parent = await member('Eltern');
    const inA = await member('KindA', a.id);
    const inB = await member('KindB', b.id);
    expect((await admin.post('/households', { name: 'Familie', payerPersonId: parent.personId, memberIds: [parent.id, inA.id, inB.id] })).status).toBe(201);
    const ids = (r: { body: { paysFor: { memberId: string }[] } }) => r.body.paysFor.map((x) => x.memberId).sort();
    const scoped = await userWith('abt-fees@example.org', [{ perms: { members: 'read', fees: 'read' }, scope: [a.id] }]);
    expect(ids(await scoped.get(`/members/${inA.id}/payer`))).toEqual([inA.id]);
    expect((await scoped.get(`/members/${inB.id}/payer`)).status).toBe(404);
    expect(ids(await admin.get(`/members/${inA.id}/payer`))).toEqual([parent.id, inA.id, inB.id].sort());
  });
});

describe('import rollback and Campai report', () => {
  const head = 'Mitgliedsnummer;Debitornummer;Kontoinhaber;IBAN;BIC;Mandatsreferenz;Unterschriftsdatum;Gläubiger-ID;Sequenz;Mandatsstatus;Letzte Lastschrift';

  it('needs SEPA rights to roll back a run that created mandates', async () => {
    await admin.post('/members', { lastName: 'Alt', firstName: 'Ada', joinDate: '2020-01-01', membershipNumber: '1' });
    const content = `${head}\n1;10001;Ada Alt;DE02120300000000202051;;CAMPAI-0001;14.03.2019;;RCUR;aktiv;`;
    const p = await admin.post('/imports/mandates/preview', { content, source: 'Campai' });
    const run = (await admin.post('/imports/mandates', { content, source: 'Campai', planHash: p.body.planHash })).body;
    const importer = await userWith('import@example.org', [{ perms: { imports: 'write', members: 'write' } }]);
    const denied = await importer.post(`/imports/${run.id}/rollback`, {});
    expect(denied.status).toBe(403);
    expect(await ctx.db.selectFrom('sepa_mandate').select('id').execute()).toHaveLength(1);
    // Another club's run is not found, whatever the rights.
    const other = await ctx.db.insertInto('organization').values({ name: 'Anderer Verein' } as never).returning('id').executeTakeFirstOrThrow();
    const foreign = await ctx.db.insertInto('import_run').values({ organization_id: other.id, kind: 'mandates', counts: '{}', file_sha256: 'x' } as never).returning('id').executeTakeFirstOrThrow();
    expect((await admin.post(`/imports/${foreign.id}/rollback`, {})).status).toBe(404);
    expect((await admin.post(`/imports/${run.id}/rollback`, {})).status).toBe(200);
    expect(await ctx.db.selectFrom('sepa_mandate').select('id').execute()).toHaveLength(0);
  });

  it('reads mandates, fee assignments and open invoices in the report only with those rights', async () => {
    const fixture = (name: string) => readFile(new URL(`./fixtures/campai/${name}`, import.meta.url), 'utf8');
    const members = await fixture('mitglieder.csv');
    const importer = await userWith('import-read@example.org', [{ perms: { imports: 'read', members: 'read' } }]);
    expect((await importer.post('/imports/campai/report', { members: { content: members } })).status).toBe(403);
    expect((await importer.post('/imports/campai/report', { openItems: { content: await fixture('offene-posten.csv') } })).status).toBe(403);
    expect((await importer.post('/imports/campai/report', { subscriptions: { content: await fixture('abos.csv') } })).status).toBe(403);
    const withSepa = await userWith('import-sepa@example.org', [{ perms: { imports: 'read', members: 'read', sepa: 'read' } }]);
    expect((await withSepa.post('/imports/campai/report', { members: { content: members } })).status).toBe(200);
    expect((await withSepa.post('/imports/campai/report', { openItems: { content: await fixture('offene-posten.csv') } })).status).toBe(403);
  });
});

describe('anonymisation and the audit log', () => {
  it('deletes payer rules, the import source and police check records, and scrubs their audit values', async () => {
    const youth = (await admin.post('/groups', { name: 'Jugend', shortCode: 'JUG', requiresPoliceCheck: true })).body;
    const m = await member('Muster', youth.id);
    const check = await admin.post(`/members/${m.id}/police-checks`, { inspectedOn: today(), issuedOn: today(), inspectedBy: 'Vorstand', relevantEntry: false });
    expect(check.status).toBe(201);
    const rule = await admin.post('/bank-rules', { name: 'Zahlungen für Test Muster', counterpartyContains: 'Muster', personId: m.personId });
    expect(rule.status, JSON.stringify(rule.body)).toBe(201);
    await ctx.db.updateTable('person').set({ source_system: 'Campai', source_id: 'c-1' }).where('id', '=', m.personId).execute();

    await ctx.db.transaction().execute((tx) => anonymise(tx, org, m.personId));
    expect(await ctx.db.selectFrom('bank_rule').select('id').execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('person').select(['source_system', 'source_id']).where('id', '=', m.personId).executeTakeFirstOrThrow()).toEqual({ source_system: null, source_id: null });
    const diffs = await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', 'in', [rule.body.id, check.body.id]).execute();
    expect(diffs.length).toBeGreaterThanOrEqual(2);
    for (const d of diffs) expect(d.diff).toBeNull();
    // A rule for an anonymised person is refused.
    expect((await admin.post('/bank-rules', { name: 'Neu', counterpartyContains: 'Muster', personId: m.personId })).status).toBe(400);
  });

  it('hides police check events from audit readers without club-wide proofs access', async () => {
    const youth = (await admin.post('/groups', { name: 'Jugend', shortCode: 'JUG', requiresPoliceCheck: true })).body;
    const m = await member('Trainer', youth.id);
    expect((await admin.post(`/members/${m.id}/police-checks`, { inspectedOn: today(), issuedOn: today(), inspectedBy: 'Vorstand', relevantEntry: false })).status).toBe(201);
    const events = async (c: ReturnType<typeof client>) => (await c.get('/audit-events?limit=200')).body.items.filter((e: { entityType: string }) => e.entityType === 'police_check');
    expect(await events(admin)).toHaveLength(1);
    const treasurer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Kassenwart') });
    expect(await events(treasurer)).toHaveLength(0);
    expect((await treasurer.get('/audit-events?entityType=police_check')).body.items).toHaveLength(0);
    const scoped = await userWith('jw@example.org', [{ perms: { audit: 'read' } }, { perms: { proofs: 'read', members: 'read' }, scope: [youth.id] }]);
    expect(await events(scoped)).toHaveLength(0);
  });

  it('scrubs the audit trail of payer rules deleted before the anonymisation', async () => {
    const m = await member('Gelöscht');
    const rule = await admin.post('/bank-rules', { name: 'Zahlungen für Test Gelöscht', counterpartyContains: 'Geloescht', personId: m.personId });
    expect((await admin.del(`/bank-rules/${rule.body.id}`)).status).toBe(204);
    const other = await member('Bleibt');
    const kept = await admin.post('/bank-rules', { name: 'Zahlungen für Test Bleibt', counterpartyContains: 'Bleibt', personId: other.personId });
    await ctx.db.transaction().execute((tx) => anonymise(tx, org, m.personId));
    const diffs = await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', '=', rule.body.id).execute();
    expect(diffs).toHaveLength(2);
    for (const d of diffs) expect(d.diff).toBeNull();
    expect((await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', '=', kept.body.id).executeTakeFirstOrThrow()).diff).not.toBeNull();
  });
});
