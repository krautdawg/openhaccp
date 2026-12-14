import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { syncAllocations } from '../src/server/ledger/service.ts';
import { client, enrollTotp, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const read = (name: string, encoding: 'utf-8' | 'windows-1252') => new TextDecoder(encoding).decode(readFileSync(new URL(`./fixtures/datev/${name}`, import.meta.url)));
const chart = read('Kontenplan.csv', 'utf-8');
const batch = read('EXTF_Buchungsstapel_2026.csv', 'windows-1252');

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

const importChart = async (content = chart) => {
  const p = await admin.post('/ledger/accounts/import/preview', { fileName: 'Kontenplan.csv', content });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const r = await admin.post('/ledger/accounts/import', { fileName: 'Kontenplan.csv', content, planHash: p.body.planHash });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return p.body;
};
const importBatch = async (content = batch) => {
  const p = await admin.post('/ledger/imports/datev/preview', { fileName: 'EXTF.csv', content });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const r = await admin.post('/ledger/imports/datev', { fileName: 'EXTF.csv', content, planHash: p.body.planHash });
  return { preview: p.body, run: r };
};

describe('chart of accounts CSV', () => {
  it('previews new, changed, unchanged and conflicting accounts, writes only on confirm, and round-trips', async () => {
    const file = 'Konto;Bezeichnung;Art;DATEV-Konto\r\n4000;Beiträge;Einnahmen;4000\r\n4020;Kursbeiträge;Einnahmen;4020\r\n1100;Bank;Einnahmen;1800\r\n1000;Kasse;;\r\n4030;;Einnahmen;\r\n4040;Zu lang;Einnahmen;40400\r\n';
    const p = (await admin.post('/ledger/accounts/import/preview', { content: file })).body;
    const by = (n: string) => p.rows.find((r: { number: string }) => r.number === n);
    expect(by('4000')).toMatchObject({ action: 'update', changes: [{ field: 'Bezeichnung', before: 'Mitgliedsbeiträge', after: 'Beiträge' }, { field: 'DATEV-Konto', before: '—', after: '4000' }] });
    expect(by('4020').action).toBe('create');
    expect(by('1100').action).toBe('conflict');
    expect(by('1000').action).toBe('skip');
    expect(by('4030').action).toBe('error');
    expect(by('4040').messages.join(' ')).toMatch(/Sachkontenlänge 4/);
    expect(p.counts).toEqual({ create: 1, update: 1, skip: 1, conflict: 1, error: 2 });
    // Nothing written by the dry run.
    expect((await admin.get('/ledger/accounts')).body.find((a: { number: string }) => a.number === '4020')).toBeUndefined();
    // A stale plan is refused.
    expect((await admin.post('/ledger/accounts/import', { content: file, planHash: 'x' })).status).toBe(409);
    await admin.post('/ledger/accounts/import', { content: file, planHash: p.planHash });
    const accounts = (await admin.get('/ledger/accounts')).body as { number: string; name: string; kind: string; datevNumber: string | null }[];
    expect(accounts.find((a) => a.number === '4000')).toMatchObject({ name: 'Beiträge', datevNumber: '4000' });
    expect(accounts.find((a) => a.number === '4020')).toMatchObject({ kind: 'income', datevNumber: '4020' });
    expect(accounts.find((a) => a.number === '1100')).toMatchObject({ kind: 'money' });
    const events = await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'ledger.account%').execute();
    expect(events.map((e) => e.action).sort()).toEqual(['ledger.account_created', 'ledger.account_updated', 'ledger.accounts_imported']);

    const csv = await ctx.app.inject({ method: 'GET', url: '/api/v1/ledger/accounts.csv', headers: { cookie: adminCookie } });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toMatch(/^\uFEFFKonto;Bezeichnung;Art;Sphäre;DATEV-Konto;aktiv;ausgeblendet\r\n1000;"Kasse";Geldkonto;Ideeller Bereich;;ja;nein\r\n/);
    const again = (await admin.post('/ledger/accounts/import/preview', { content: csv.body })).body;
    expect(again.counts).toMatchObject({ create: 0, update: 0, conflict: 0, error: 0 });
  });

  it('never deletes accounts and retires through "aktiv"', async () => {
    await importChart('Konto;aktiv\r\n6900;nein\r\n');
    const accounts = (await admin.get('/ledger/accounts')).body as { number: string; retired: boolean }[];
    expect(accounts.find((a) => a.number === '6900')!.retired).toBe(true);
    expect(accounts.length).toBeGreaterThan(20);
  });
});

describe('DATEV Buchungsstapel import', () => {
  it('books opening balances and the current year so balances and EÜR are right, with per-line errors', async () => {
    await importChart();
    const { preview, run } = await importBatch();
    expect(preview.header).toMatchObject({ from: '2026-01-01', to: '2026-02-28' });
    expect(preview.counts).toEqual({ create: 6, skip: 0, error: 1 });
    expect(preview.newAccount).toBe('9000 Saldenvorträge');
    expect(preview.rows.find((r: { line: number }) => r.line === 8).messages.join(' ')).toMatch(/Konto 4711 gibt es im Kontenplan nicht/);
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect(run.body).toMatchObject({ entryCount: 6, rolledBackAt: null, closed: false });

    const entries = (await admin.get('/ledger/entries?from=2026-01-01&to=2026-12-31')).body as { source: string; lines: { accountNumber: string; debitCents: number; creditCents: number; sphere: string }[] }[];
    expect(entries.every((e) => e.source === 'import')).toBe(true);
    const balances = (await admin.get('/ledger/reports/balances?from=2026-01-01&to=2026-12-31')).body as { number: string; closingCents: number }[];
    const bal = (n: string) => balances.find((b) => b.number === n)!.closingCents;
    expect(bal('1100')).toBe(180000 + 11900 - 60000 + 480000);
    expect(bal('1000')).toBe(20000 + 23800);
    expect(bal('9000')).toBe(-200000);
    const euer = (await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body;
    expect(euer.totals).toEqual({ incomeCents: 10000 + 480000 + 20000, expenseCents: 60000, resultCents: 450000 });
    expect(euer.vat.outputCents).toBe(1900 + 3800);
    expect(euer.spheres.find((s: { sphere: string }) => s.sphere === 'zweck').incomeCents).toBe(10000);
    expect(euer.spheres.find((s: { sphere: string }) => s.sphere === 'wirtschaft').incomeCents).toBe(20000);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'import.datev').execute()).toHaveLength(1);
    // The member import does not list or roll back ledger runs.
    expect((await admin.get('/imports')).body).toEqual([]);
    expect((await admin.post(`/imports/${run.body.id}/rollback`, {})).status).toBe(404);
  });

  it('imports the same file only once, and again after a rollback', async () => {
    await importChart();
    const first = await importBatch();
    const again = (await admin.post('/ledger/imports/datev/preview', { content: batch })).body;
    expect(again.counts).toEqual({ create: 0, skip: 6, error: 1 });
    expect(again.alreadyImportedAt).not.toBeNull();
    expect((await admin.post('/ledger/imports/datev', { content: batch, planHash: again.planHash })).status).toBe(409);

    const back = await admin.post(`/ledger/imports/${first.run.body.id}/rollback`, {});
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.rolledBackAt).not.toBeNull();
    const euer = (await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body;
    expect(euer.totals.incomeCents).toBe(0);
    const entries = (await admin.get('/ledger/entries?from=2026-01-01&to=2026-12-31')).body as { source: string }[];
    expect(entries.filter((e) => e.source === 'reversal')).toHaveLength(6);
    expect((await admin.post(`/ledger/imports/${first.run.body.id}/rollback`, {})).status).toBe(409);

    const third = await importBatch();
    expect(third.preview.counts.create).toBe(6);
    expect(third.preview.newAccount).toBeNull(); // 9000 exists since the first run
    expect(third.run.status).toBe(201);
  });

  it('books debtor payments on the cash basis: on the matching open invoice, else to Geldtransit; flags bank statement overlap', async () => {
    await importChart();
    const member = async (lastName: string) => (await admin.post('/members', { lastName, firstName: 'Alex', joinDate: '2020-01-01' })).body as { id: string; personId: string };
    const invoice = async (memberId: string, cents: number) => {
      const inv = await admin.post('/invoices', { memberId, lines: [{ text: 'Beitrag', unitCents: cents }] });
      return (await admin.post(`/invoices/${inv.body.id}/issue`, {})).body as { id: string; number: string };
    };
    const anna = await member('Anna');
    const carl = await member('Carl');
    const annaInvoice = await invoice(anna.id, 5000);
    await invoice(carl.id, 3000);
    const debtorOf = async (personId: string) => (await ctx.db.selectFrom('debtor').select('number').where('person_id', '=', personId).executeTakeFirstOrThrow()).number;
    const [a, c] = [await debtorOf(anna.personId), await debtorOf(carl.personId)];
    // A bank statement for the club account is already read in for 15.02.
    const bank = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
    expect((await admin.post(`/bank-accounts/${bank}/imports`, { format: 'csv', content: 'Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag\n15.02.2026;Beitrag;Anna Alex;;50,00' })).status).toBe(201);

    const file = [
      '"EXTF";700;21;"Buchungsstapel";13;;;;;;1;1;20260101;4;20260101;20261231',
      'Umsatz;Soll/Haben-Kennzeichen;WKZ Umsatz;Konto;Gegenkonto;BU-Schlüssel;Belegdatum;Buchungstext',
      `50,00;S;EUR;1800;${a};;1502;Beitrag Anna`, // matches Anna's open invoice
      `20,00;H;EUR;${c};1800;;1602;Teilzahlung Carl`, // Carl owes 30 €: no exact match
      '15,00;S;EUR;1800;69999;;1702;Unbekannt', // no such payer
      `50,00;S;EUR;${a};4000;;0101;Rechnung Anna`, // the receivable itself
      `50,00;S;EUR;1800;${a};;1802;Nochmal Anna`, // her invoice is already taken by line 3
    ].join('\r\n');
    const { preview, run } = await importBatch(file);
    const line = (n: number) => preview.rows.find((r: { line: number }) => r.line === n) as { action: string; messages: string[]; text: string };
    expect(preview.counts).toEqual({ create: 3, skip: 1, error: 1 });
    expect(line(3)).toMatchObject({ action: 'create', text: `Beitrag Anna · Debitor ${a} (Anna, Alex)` });
    expect(line(3).messages.join(' ')).toMatch(new RegExp(`Zahlung auf Rechnung ${annaInvoice.number}.*Kontoauszug vom 15\\.02\\.2026 bis 15\\.02\\.2026`));
    expect(line(4).messages.join(' ')).toMatch(/Keine offene Rechnung von .* über diesen Betrag: auf 1360 Geldtransit/);
    expect(line(5)).toMatchObject({ action: 'error' });
    expect(line(5).messages.join(' ')).toMatch(/Debitor 69999 hat in OpenVerein keine Zahler:in/);
    expect(line(6)).toMatchObject({ action: 'skip' });
    expect(line(6).messages.join(' ')).toMatch(/Forderung an Debitor/);
    expect(line(7).messages.join(' ')).toMatch(/Geldtransit/);
    expect(preview.bankOverlap).toBe(1);
    expect(run.status, JSON.stringify(run.body)).toBe(201);

    const paid = async () => (await admin.get(`/invoices/${annaInvoice.id}`)).body as { status: string };
    expect(await paid()).toMatchObject({ status: 'paid' });
    // The import's entry carries the money; the allocation posts nothing of its own.
    const org = (await admin.get('/auth/me')).body.organization.id;
    expect(await syncAllocations(ctx.db, org)).toBe(0);
    const euer = (await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body;
    expect(euer.totals.incomeCents).toBe(5000);
    const balances = (await admin.get('/ledger/reports/balances?from=2026-01-01&to=2026-12-31')).body as { number: string; closingCents: number }[];
    expect(balances.find((b) => b.number === '1100')!.closingCents).toBe(12000);
    expect(balances.find((b) => b.number === '1360')!.closingCents).toBe(-7000);
    const allocation = await ctx.db.selectFrom('allocation').select(['id', 'import_run_id']).where('invoice_id', '=', annaInvoice.id).executeTakeFirstOrThrow();
    expect(allocation.import_run_id).toBe(run.body.id);
    expect((await admin.post(`/allocations/${allocation.id}/reverse`, {})).status).toBe(409);
    // Same file again: nothing new, the invoice is not paid twice.
    expect((await admin.post('/ledger/imports/datev/preview', { content: file })).body.counts).toEqual({ create: 0, skip: 4, error: 1 });

    expect((await admin.post(`/ledger/imports/${run.body.id}/rollback`, {})).status).toBe(200);
    expect(await paid()).toMatchObject({ status: 'open' });
    expect(await syncAllocations(ctx.db, org)).toBe(0);
    expect((await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body.totals.incomeCents).toBe(0);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'invoice.payment_reversed').execute()).toHaveLength(1);
  });

  it('rechecks matched invoices under lock and reverses an import payment together with its journal entry, also after the period is closed', async () => {
    await importChart();
    const m = (await admin.post('/members', { lastName: 'Anna', firstName: 'Alex', joinDate: '2020-01-01' })).body as { id: string; personId: string };
    const draft = await admin.post('/invoices', { memberId: m.id, lines: [{ text: 'Beitrag', unitCents: 5000 }] });
    const inv = (await admin.post(`/invoices/${draft.body.id}/issue`, {})).body as { id: string };
    const debtor = (await ctx.db.selectFrom('debtor').select('number').where('person_id', '=', m.personId).executeTakeFirstOrThrow()).number;
    const file = ['"EXTF";700;21;"Buchungsstapel";13;;;;;;1;1;20260101;4;20260101;20261231', 'Umsatz;Soll/Haben-Kennzeichen;WKZ Umsatz;Konto;Gegenkonto;BU-Schlüssel;Belegdatum;Buchungstext', `50,00;S;EUR;1800;${debtor};;1502;Beitrag Anna`, '20,00;S;EUR;1800;4000;;1602;Spende Bäckerei'].join('\r\n');
    const preview = await admin.post('/ledger/imports/datev/preview', { content: file });
    expect(preview.body.counts.create).toBe(2);

    // The invoice is paid elsewhere while the import waits for its lock: the import refuses instead of paying twice.
    const { pending } = await ctx.db.transaction().execute(async (tx) => {
      await tx.selectFrom('invoice').select('id').where('id', '=', inv.id).forUpdate().execute();
      const pending = admin.post('/ledger/imports/datev', { content: file, planHash: preview.body.planHash });
      for (let i = 0; i < 100; i++) {
        const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%from "invoice"%for update%'`.execute(ctx.db);
        if (rows[0]!.n) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await tx.updateTable('invoice').set({ paid_cents: 5000, status: 'paid' }).where('id', '=', inv.id).execute();
      return { pending };
    });
    const raced = await pending;
    expect(raced.status, JSON.stringify(raced.body)).toBe(409);
    expect(JSON.stringify(raced.body)).toContain('Starte den Probelauf neu.');

    // Undo the race; now the import pays the invoice.
    await ctx.db.updateTable('invoice').set({ paid_cents: 0, status: 'open' }).where('id', '=', inv.id).execute();
    const again = await admin.post('/ledger/imports/datev/preview', { content: file });
    const run = await admin.post('/ledger/imports/datev', { content: file, planHash: again.body.planHash });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    expect((await admin.get(`/members/${m.id}/statement`)).body.balanceCents).toBe(0);
    const entries = await ctx.db.selectFrom('journal_entry').select(['id', 'text']).where('source', '=', 'import').where('source_id', '=', run.body.id).execute();
    const entry = (t: string) => entries.find((e) => e.text.startsWith(t))!.id;

    // After the period is closed the run cannot be rolled back, but its payment entry can still be reversed in the
    // open period: the reversal takes the invoice payment back with it.
    expect((await admin.post('/ledger/lock', { lockDate: '2026-03-31' })).status).toBe(200);
    expect((await admin.post(`/ledger/imports/${run.body.id}/rollback`, {})).status).toBe(409);
    // Taking back an invoice payment needs invoice rights for the whole club, not for a group.
    const group = (await admin.post('/groups', { name: 'Fußball', shortCode: 'FB', kind: 'division', color: 'gruen' })).body.id;
    const keys = Object.keys(((await admin.get('/roles')).body as { permissions: Record<string, string> }[])[0]!.permissions);
    const role = async (name: string, perms: Record<string, string>) => (await admin.post('/roles', { name, permissions: { ...Object.fromEntries(keys.map((k) => [k, 'none'])), ...perms } })).body.id;
    const invited = await admin.post('/users', { name: 'Kasse', email: 'kasse@example.org', grants: [{ roleId: await role('Buchhaltung', { ledger: 'write' }), scopeGroupIds: null }, { roleId: await role('Rechnungen FB', { invoices: 'write' }), scopeGroupIds: [group] }] });
    const accepted = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const kasseCookie = `ov_session=${accepted.cookies.find((c) => c.name === 'ov_session')!.value}`;
    if (accepted.json().mfa?.required) await enrollTotp(ctx.app, kasseCookie);
    expect((await client(ctx.app, { cookie: kasseCookie }).post(`/ledger/entries/${entry('Beitrag Anna')}/reverse`, {})).status).toBe(403);

    const reverse = await admin.post(`/ledger/entries/${entry('Beitrag Anna')}/reverse`, {});
    expect(reverse.status, JSON.stringify(reverse.body)).toBe(201);
    expect((await admin.get(`/invoices/${inv.id}`)).body).toMatchObject({ status: 'open' });
    expect((await admin.get(`/members/${m.id}/statement`)).body.balanceCents).toBe(5000);
    expect(await ctx.db.selectFrom('allocation').select('status').where('invoice_id', '=', inv.id).execute()).toEqual([{ status: 'reversed' }]);
    expect((await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'invoice.payment_reversed').where('entity_id', '=', inv.id).execute())).toHaveLength(1);
    expect((await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body.totals.incomeCents).toBe(2000);
    // The batch's other entries reverse one by one as before.
    expect((await admin.post(`/ledger/entries/${entry('Spende Bäckerei')}/reverse`, {})).status).toBe(201);
  });

  it('never writes into the closed period and refuses a rollback once the period is closed', async () => {
    await importChart();
    expect((await admin.post('/ledger/lock', { lockDate: '2026-01-15' })).status).toBe(200);
    const { preview, run } = await importBatch();
    expect(preview.counts).toEqual({ create: 3, skip: 0, error: 4 });
    expect(preview.rows.filter((r: { messages: string[] }) => r.messages.some((m) => /abgeschlossenen Zeitraum \(bis 15\.01\.2026\)/.test(m)))).toHaveLength(3);
    expect(run.status).toBe(201);
    expect((await admin.post('/ledger/lock', { lockDate: '2026-01-31' })).status).toBe(200);
    expect((await admin.get('/ledger/imports')).body[0].closed).toBe(true);
    const back = await admin.post(`/ledger/imports/${run.body.id}/rollback`, {});
    expect(back.status).toBe(409);
    expect(back.body.detail).toMatch(/2 Buchungen liegen im abgeschlossenen Zeitraum/);
  });

  it('rejects files that are not a booking batch and needs ledger write rights club-wide', async () => {
    expect((await admin.post('/ledger/imports/datev/preview', { content: chart })).status).toBe(400);
    const auditor = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Kassenprüfung') });
    expect((await auditor.get('/ledger/imports')).status).toBe(200);
    expect((await auditor.post('/ledger/imports/datev/preview', { content: batch })).status).toBe(403);
    expect((await auditor.post('/ledger/accounts/import/preview', { content: chart })).status).toBe(403);
  });

  it('keeps clubs apart', async () => {
    await importChart();
    const { run } = await importBatch();
    const { createClub } = await import('../src/server/routes/auth.ts');
    const { hashPassword } = await import('../src/server/auth/password.ts');
    await ctx.db.transaction().execute((tx) => hashPassword('ein-sehr-langes-passwort').then((passwordHash) => createClub(tx, { name: 'Anderer Verein', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremd Admin', passwordHash } })));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    await enrollTotp(ctx.app, cookie);
    const other = client(ctx.app, { cookie });
    expect((await other.get('/ledger/imports')).body).toEqual([]);
    expect((await other.post(`/ledger/imports/${run.body.id}/rollback`, {})).status).toBe(404);
    // The other club has no DATEV numbers yet: its dry run finds none of the accounts and imports nothing silently.
    const p = (await other.post('/ledger/imports/datev/preview', { content: batch })).body;
    expect(p.counts.skip).toBe(0);
    expect(p.counts.error).toBeGreaterThan(0);
  });
});
