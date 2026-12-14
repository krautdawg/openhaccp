import { inflateRawSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addBusinessDays } from '../src/server/sepa/pain.ts';
import { client, lowerInvoiceHeldWhileWaiting, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let accountId: string;
const CID = 'DE98ZZZ09999999999';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  await admin.patch('/organization', { creditorId: CID, iban: 'DE89370400440532013000', street: 'Sportplatzweg 1', postalCode: '12345', city: 'Musterstadt', prenotificationDays: 1 });
  accountId = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
});

const member = async (lastName: string, membershipNumber?: string) => (await admin.post('/members', { lastName, firstName: 'Test', joinDate: '2020-01-01', ...(membershipNumber ? { membershipNumber } : {}) })).body as { id: string; personId: string; membershipNumber: string };
const issue = async (memberId: string, cents = 12000) => {
  const inv = await admin.post('/invoices', { memberId, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: cents }] });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const issued = await admin.post(`/invoices/${inv.body.id}/issue`, {});
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  return inv.body.id as string;
};
const debtorNumber = async (personId: string) => (await ctx.db.selectFrom('debtor').select('number').where('person_id', '=', personId).executeTakeFirst())?.number ?? null;
async function importMandates(content: string, source = 'Campai') {
  const p = await admin.post('/imports/mandates/preview', { content, source });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const r = await admin.post('/imports/mandates', { content, source, planHash: p.body.planHash });
  return { preview: p.body, run: r };
}

describe('debtor numbers', () => {
  it('assigns a fixed number from 10000 with the first issued invoice, one per payer, and keeps it', async () => {
    const a = await member('Becker');
    const b = await member('Schulz');
    const draft = await admin.post('/invoices', { memberId: a.id, lines: [{ text: 'Beitrag', unitCents: 1000 }] });
    expect(draft.status).toBe(201);
    expect(await debtorNumber(a.personId)).toBeNull(); // a draft is no receivable yet
    await issue(b.id);
    await admin.post(`/invoices/${draft.body.id}/issue`, {});
    await issue(a.id);
    expect(await debtorNumber(b.personId)).toBe(10000);
    expect(await debtorNumber(a.personId)).toBe(10001);
    // The household payer is the debtor of the whole household.
    const kid = await member('Becker-Kind');
    await admin.post('/households', { name: 'Becker', payerPersonId: a.personId, memberIds: [a.id, kid.id] });
    const payer = (await admin.get(`/members/${kid.id}/payer`)).body;
    expect(payer).toMatchObject({ payer: { personId: a.personId, debtorNumber: 10001, self: false, memberId: a.id, contactType: 'member' }, household: { name: 'Becker' } });
    expect(payer.paysFor.map((x: { memberId: string }) => x.memberId).sort()).toEqual([a.id, kid.id].sort());
  });

  it('keeps imported numbers and continues the counter above them, never reusing one', async () => {
    const a = await member('Alt', '1');
    const b = await member('Bald', '2');
    const c = await member('Chor', '3');
    const { run } = await importMandates('Mitgliedsnummer;Debitornummer\n1;10500\n2;10007\n');
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect(run.body.counts).toMatchObject({ update: 2 });
    expect(await debtorNumber(a.personId)).toBe(10500);
    await issue(c.id);
    expect(await debtorNumber(c.personId)).toBe(10501);
    // Duplicates and changes are refused in the dry run.
    const again = await admin.post('/imports/mandates/preview', { content: 'Mitgliedsnummer;Debitornummer\n1;10600\n3;10007\n2;10007\n' });
    expect(again.body.rows.map((r: { action: string; messages: string[] }) => [r.action, r.messages[0]])).toEqual([
      ['error', 'Hat schon die Debitornummer 10500; sie bleibt fest.'],
      ['error', 'Debitornummer 10007 gehört schon einer anderen Person als Mitglied 3.'],
      ['skip', 'Nichts zu übernehmen.'],
    ]);
    // Deleting a payer does not free its number.
    await ctx.db.deleteFrom('debtor').where('person_id', '=', b.personId).execute();
    const d = await member('Dachs', '4');
    await issue(d.id);
    expect(await debtorNumber(d.personId)).toBe(10502);
  });

  it('refuses a number that leaves no room, and never burns a number for a payer who got one while waiting', async () => {
    await member('Alt', '1');
    const big = await admin.post('/imports/mandates/preview', { content: 'Mitgliedsnummer;Debitornummer\n1;100000000\n' });
    expect(big.body.rows[0]).toMatchObject({ action: 'error', messages: ['Debitornummer 100000000 ist zu groß: Übernommen werden höchstens acht Ziffern, damit neue Debitornummern frei bleiben.'] });
    expect((await admin.post('/imports/mandates/preview', { content: 'Mitgliedsnummer;Debitornummer\n1;99999999\n' })).body.rows[0].action).toBe('update');

    // Two assignments for the same person: the second waits for the counter and must not move it again.
    const p = await member('Bald', '2');
    const org = (await admin.get('/auth/me')).body.organization.id as string;
    const counter = async () => (await sql<{ v: number }>`select next_value as v from number_sequence where organization_id = ${org} and kind = 'debtor'`.execute(ctx.db)).rows[0]?.v;
    const { second } = await ctx.db.transaction().execute(async (tx) => {
      await sql`select ov_assign_debtor_number(${org}::uuid, ${p.personId}::uuid)`.execute(tx);
      const second = sql<{ n: number }>`select ov_assign_debtor_number(${org}::uuid, ${p.personId}::uuid) as n`.execute(ctx.db);
      for (let i = 0; i < 100; i++) {
        const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like '%ov_assign_debtor_number%'`.execute(ctx.db);
        if (rows[0]!.n) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      return { second };
    });
    expect((await second).rows[0]!.n).toBe(10000);
    expect(await counter()).toBe(10001);
  });
});

const head = 'Mitgliedsnummer;Debitornummer;Kontoinhaber;IBAN;BIC;Mandatsreferenz;Unterschriftsdatum;Gläubiger-ID;Sequenz;Mandatsstatus;Letzte Lastschrift';

describe('mandate import', () => {
  it('refuses what a bank would reject and never duplicates or replaces a mandate', async () => {
    const a = await member('Alt', '1');
    await member('Bald', '2');
    await member('Chor', '3');
    await member('Dachs', '4');
    await admin.post(`/members/${a.id}/mandates`, { signedOn: '2024-01-15', accountHolder: 'Ada Alt', iban: 'DE02120300000000202051' });
    const csv = [
      head,
      `1;;Ada Alt;DE75512108001245126199;;CAMPAI-1;01.02.2019;${CID};RCUR;aktiv;`,
      `2;;Bo Bald;DE75512108001245126198;;CAMPAI-2;01.02.2019;;;;`,
      `3;;Cy Chor;DE75512108001245126199;;CAMPAI_3;01.02.2019;;;;`,
      `4;;Dee Dachs;DE75512108001245126199;;CAMPAI-4;01.02.2019;DE98ZZZ09999999998;;;`,
      `4;;Dee Dachs;DE75512108001245126199;;CAMPAI-4;01.02.2019;DE09ZZZ00000000001;;;`,
      `4;;Dee Dachs;DE75512108001245126199;;CAMPAI-5;01.02.2019;;bald;;`,
      `9;;Nie Mand;DE75512108001245126199;;CAMPAI-9;01.02.2019;;;;`,
    ].join('\n');
    const p = (await admin.post('/imports/mandates/preview', { content: csv })).body;
    const msg = (line: number) => p.rows.find((r: { line: number }) => r.line === line).messages.join(' ');
    expect(p.counts, JSON.stringify(p.rows)).toEqual({ create: 0, update: 0, skip: 0, error: 7 });
    expect(msg(2)).toContain('Hat schon ein gültiges Mandat (1-1)');
    expect(msg(3)).toContain('IBAN ist ungültig.');
    expect(msg(4)).toContain('SEPA-Zeichensatzes');
    expect(msg(5)).toContain('Gläubiger-ID „DE98ZZZ09999999998“ ist ungültig.');
    expect(msg(6)).toContain(`zieht mit ${CID} ein`);
    expect(msg(7)).toContain('Sequenz „bald“ ist unbekannt');
    expect(msg(8)).toContain('Kein Mitglied mit Nummer 9.');

    const dup = [head, '2;;Bo Bald;DE75512108001245126199;;CAMPAI-2;01.02.2019;;;;', '3;;Cy Chor;DE75512108001245126199;;CAMPAI-2;01.02.2019;;;;', '3;;Cy Chor;DE75512108001245126199;;1-1;01.02.2019;;;;'].join('\n');
    const d = (await admin.post('/imports/mandates/preview', { content: dup })).body;
    expect(d.rows.map((r: { action: string }) => r.action)).toEqual(['create', 'error', 'error']);
    expect(d.rows[1].messages[0]).toContain('kommt in der Datei doppelt vor');
    expect(d.rows[2].messages[0]).toContain('gibt es schon');
  });

  it('continues imported mandates as RCUR with the exact reference, date and creditor ID in pain.008, and never collects final or pending ones', async () => {
    const [a, b, c, d] = [await member('Alt', '1'), await member('Bald', '2'), await member('Chor', '3'), await member('Dachs', '4')];
    const csv = [
      head,
      `1;10001;Ada Alt;DE02120300000000202051;;CAMPAI/0001 (A);14.03.2019;${CID};Folgelastschrift;aktiv;03.02.2025`,
      `2;10002;Bo Bald;DE75512108001245126199;;CAMPAI-0002;01.06.2026;;FRST;aktiv;`,
      `3;10003;Cy Chor;DE75512108001245126199;;CAMPAI-0003;01.06.2018;;RCUR;final;01.01.2026`,
      `4;10004;Dee Dachs;DE75512108001245126199;;CAMPAI-0004;01.06.2018;;;Unterschrift fehlt;`,
    ].join('\n');
    const { preview, run } = await importMandates(csv);
    expect(preview.counts).toEqual({ create: 4, update: 0, skip: 0, error: 0 });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const ma = (await admin.get(`/members/${a.id}/mandates`)).body[0];
    expect(ma).toMatchObject({ reference: 'CAMPAI/0001 (A)', signedOn: '2019-03-14', status: 'active', firstCollected: true, lastCollectedOn: '2025-02-03', importedFrom: 'Campai' });
    expect((await admin.get(`/members/${b.id}/mandates`)).body[0]).toMatchObject({ firstCollected: false, status: 'active' });
    expect((await admin.get(`/members/${c.id}/mandates`)).body[0]).toMatchObject({ status: 'final' });
    expect((await admin.get(`/members/${a.id}`)).body.warnings).not.toContain('Zahlt per Lastschrift, aber es gibt kein gültiges Mandat.');

    // Invoices announce the mandate; then one debit run.
    for (const m of [c, d]) await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'direct_debit' });
    for (const m of [a, b, c, d]) await issue(m.id);
    const cands = (await admin.get('/collection-runs/candidates')).body as { recipientName: string; readiness: string; invoiceId: string; memberId: string }[];
    const ready = (id: string) => cands.find((x) => x.memberId === id)!.readiness;
    expect([ready(a.id), ready(b.id), ready(c.id), ready(d.id)]).toEqual(['ok', 'ok', 'no_mandate', 'no_mandate']);
    const r = await admin.post('/collection-runs', { bankAccountId: accountId, collectionDate: addBusinessDays(today(), 3), invoiceIds: cands.filter((x) => x.readiness === 'ok').map((x) => x.invoiceId) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.files.map((f: { sequenceType: string }) => f.sequenceType)).toEqual(['RCUR']);
    const xml = (await ctx.app.inject({ url: `/api/v1/collection-runs/${r.body.id}/files/1`, headers: { cookie: adminCookie } })).body;
    expect(xml).toContain('<SeqTp>RCUR</SeqTp>');
    expect(xml).not.toMatch(/FRST|FNAL|OOFF/);
    expect(xml).toContain('<MndtId>CAMPAI/0001 (A)</MndtId><DtOfSgntr>2019-03-14</DtOfSgntr>');
    expect(xml).toContain('<MndtId>CAMPAI-0002</MndtId><DtOfSgntr>2026-06-01</DtOfSgntr>');
    expect(xml).toContain(`<Id>${CID}</Id>`);
    expect(xml).not.toContain('CAMPAI-0003');

    // A rollback is refused once a debit used an imported mandate; debtor numbers stay either way.
    const rb = await admin.post(`/imports/${run.body.id}/rollback`, {});
    expect(rb.status).toBe(409);
    expect(rb.body.detail).toContain('Lastschriften');
    expect(await debtorNumber(a.personId)).toBe(10001);

    // Releasing the local run falls back to the imported history, not to "never used".
    expect((await admin.post(`/collection-runs/${r.body.id}/release`, { reason: 'Falsches Datum', confirmNotSubmitted: true })).status).toBe(200);
    expect((await admin.get(`/members/${a.id}/mandates`)).body[0]).toMatchObject({ firstCollected: true, lastCollectedOn: '2025-02-03' });
    expect((await admin.get(`/members/${b.id}/mandates`)).body[0]).toMatchObject({ firstCollected: false, lastCollectedOn: null });
  });

  it('locks the invoices of a collection run in id order', async () => {
    const [a, b] = [await member('Eins', '1'), await member('Zwei', '2')];
    for (const m of [a, b]) {
      await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'direct_debit' });
      await admin.post(`/members/${m.id}/mandates`, { signedOn: '2024-01-15', accountHolder: 'Test', iban: 'DE02120300000000202051' });
    }
    const ids: [string, string] = [await issue(a.id), await issue(b.id)];
    const { held, result } = await lowerInvoiceHeldWhileWaiting(ctx.db, ids, (order) => admin.post('/collection-runs', { bankAccountId: accountId, collectionDate: addBusinessDays(today(), 5), invoiceIds: order }));
    expect(held).toBe(true);
    expect((result as { status: number; body: unknown }).status, JSON.stringify((result as { body: unknown }).body)).toBe(201);
  });

  it('needs sepa write and the right to see IBANs, and stays inside the club', async () => {
    const adviser = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Steuerberatung', null) });
    expect((await adviser.post('/imports/mandates/preview', { content: `${head}\n1;;;;;;;;;;` })).status).toBe(403);
    // Another club's member number does not match.
    const org = await ctx.db.insertInto('organization').values({ name: 'Anderer Verein' } as never).returning('id').executeTakeFirstOrThrow();
    const person = await ctx.db.insertInto('person').values({ organization_id: org.id, last_name: 'Fremd' }).returning('id').executeTakeFirstOrThrow();
    await ctx.db.insertInto('member').values({ organization_id: org.id, person_id: person.id, membership_number: '77', status: 'active', join_date: '2020-01-01' }).execute();
    const p = (await admin.post('/imports/mandates/preview', { content: `${head}\n77;;X Y;DE02120300000000202051;;R-77;01.01.2020;;;;` })).body;
    expect(p.rows[0].messages).toContain('Kein Mitglied mit Nummer 77.');
  });
});

describe('account statement', () => {
  it('lists invoices and payments with a running balance, as JSON and PDF', async () => {
    const a = await member('Alt');
    const inv = await issue(a.id, 12000);
    await issue(a.id, 3000);
    await admin.post(`/invoices/${inv}/payments`, { amountCents: 5000, bookedOn: today(), method: 'transfer' });
    const s = (await admin.get(`/members/${a.id}/statement`)).body;
    expect(s.debtorNumber).toBe(10000);
    expect(s.lines.map((l: { debitCents: number; creditCents: number }) => l.debitCents - l.creditCents).sort()).toEqual([-5000, 3000, 12000].sort());
    expect(s.balanceCents).toBe(10000);
    const pdf = await ctx.app.inject({ url: `/api/v1/members/${a.id}/statement.pdf`, headers: { cookie: adminCookie } });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    // Without invoice rights no statement.
    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Trainer:in', null, 'ul@example.org') });
    expect((await trainer.get(`/members/${a.id}/statement`)).status).toBe(403);
  });

  it('puts the debtor number into the DATEV export of payments', async () => {
    const a = await member('Alt');
    const inv = await issue(a.id, 12000);
    await admin.post(`/invoices/${inv}/payments`, { amountCents: 12000, bookedOn: today(), method: 'transfer' });
    await admin.put('/ledger/datev-settings', { consultant: 1001, client: 1, accountLength: 4, fiscalYearStartMonth: 1 });
    const accounts = (await admin.get('/ledger/accounts')).body as { id: string; number: string }[];
    for (const x of accounts) await admin.patch(`/ledger/accounts/${x.id}`, { datevNumber: x.number.padStart(4, '0').slice(0, 4) });
    const ex = await admin.post('/ledger/exports/datev', { from: `${today().slice(0, 4)}-01-01`, to: today(), mode: 'full' });
    expect(ex.status, JSON.stringify(ex.body)).toBe(201);
    const zip = (await ctx.app.inject({ url: `/api/v1/ledger/exports/${ex.body.id}/file`, headers: { cookie: adminCookie } })).rawPayload;
    const size = zip.readUInt32LE(18);
    const csv = new TextDecoder('windows-1252').decode(inflateRawSync(zip.subarray(30 + zip.readUInt16LE(26), 30 + zip.readUInt16LE(26) + size)));
    expect(csv).toContain(';"Debitor";"10000";');
  });
});
