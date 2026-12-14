import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('GET /overview/counts', () => {
  it('counts waiting work, set-up gaps and only this club', async () => {
    const { cookie } = await setupClub(ctx.app);
    const admin = client(ctx.app, { cookie });
    let c = (await admin.get('/overview/counts')).body;
    expect(c).toMatchObject({ invoicesOverdue: { count: 0, openCents: 0 }, bankUnmatched: 0, feeRunPreview: null, applications: 0, applicants: 0, myTasks: 0 });
    expect(c.setup).toEqual({ mfa: true, clubDetails: false, groups: false, members: false, users: false });
    expect(c.missing).toEqual({ bankAccount: true, creditorId: true });

    await admin.patch('/organization', { creditorId: 'DE98ZZZ09999999999' });
    const accountId = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
    const csv = `Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag
03.11.2026;Unbekannt eins;Jemand;DE02120300000000202051;12,00
04.11.2026;Unbekannt zwei;Jemand;DE02120300000000202051;-7,50
`;
    expect((await admin.post(`/bank-accounts/${accountId}/imports`, { format: 'csv', content: csv })).status).toBe(201);

    const m = (await admin.post('/members', { lastName: 'Hoffmann', firstName: 'Clara', joinDate: '2024-01-01' })).body;
    for (const [due, cents] of [['2020-01-31', 3000], ['2020-02-29', 4500], ['2099-01-01', 9900]] as const) {
      const inv = await admin.post('/invoices', { memberId: m.id, dueDate: due, lines: [{ text: 'Beitrag', unitCents: cents }] });
      const issued = await admin.post(`/invoices/${inv.body.id}/issue`, { issueDate: '2020-01-01' });
      expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    }
    await admin.post('/tasks', { title: 'Hallenschlüssel abholen', assigneeUserId: (await admin.get('/auth/me')).body.id });

    // Another club's movement must not count here.
    const other = await sql<{ id: string }>`insert into organization (name) values ('Anderer Verein') returning id`.execute(ctx.db);
    const otherOrg = other.rows[0]!.id;
    const otherAccount = await sql<{ id: string }>`insert into bank_account (organization_id, name, iban, opening_date) values (${otherOrg}, 'X', 'DE02120300000000202051', '2026-01-01') returning id`.execute(ctx.db);
    await sql`insert into bank_transaction (organization_id, bank_account_id, booking_date, amount_cents, dedupe_key) values (${otherOrg}, ${otherAccount.rows[0]!.id}, '2026-11-01', 100, 'x')`.execute(ctx.db);

    c = (await admin.get('/overview/counts')).body;
    expect(c.invoicesOverdue).toEqual({ count: 2, openCents: 7500 });
    expect(c.bankUnmatched).toBe(2);
    expect(c.myTasks).toBe(1);
    expect(c.setup.members).toBe(true);
    expect(c.missing).toEqual({ bankAccount: false, creditorId: false });
  });

  it('reports a fee-run preview with the members that carry warnings', async () => {
    const { cookie } = await setupClub(ctx.app);
    const admin = client(ctx.app, { cookie });
    const org = (await admin.get('/auth/me')).body.organization.id;
    const preview = { members: [{ memberId: 'a', lines: [], warnings: ['Kein Mandat'] }, { memberId: 'b', lines: [], warnings: [] }, { memberId: 'c', lines: [] }] };
    await sql`insert into fee_run (organization_id, until, issue_date, due_date, input_hash, preview) values (${org}, '2026-12-31', '2026-12-01', '2026-12-15', 'x', ${JSON.stringify(preview)}::jsonb)`.execute(ctx.db);
    const c = (await admin.get('/overview/counts')).body;
    expect(c.feeRunPreview).toMatchObject({ until: '2026-12-31', warnings: 1 });
  });

  it('gives a group-scoped user no counts for modules it may not read club-wide', async () => {
    const { cookie } = await setupClub(ctx.app);
    const admin = client(ctx.app, { cookie });
    const group = (await admin.post('/groups', { name: 'Tennis', shortCode: 'TE' })).body;
    const lead = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Abteilungsleitung', [group.id]) });
    const r = await lead.get('/overview/counts');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ invoicesOverdue: null, bankUnmatched: null, feeRunPreview: null, applications: null, applicants: null, myTasks: 0 });
    expect(r.body.missing).toEqual({ bankAccount: null, creditorId: null });
    expect(r.body.setup.users).toBeNull();
  });
});
