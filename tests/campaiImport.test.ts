import { readFile } from 'node:fs/promises';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { suggestMapping, tableHeader } from '../src/shared/import.ts';
import { readXlsx, toCsv } from '../src/shared/xlsx.ts';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
const fixture = (name: string) => readFile(new URL(`./fixtures/campai/${name}`, import.meta.url), 'utf8');
const members = await fixture('mitglieder.csv');
const xlsx = await readFile(new URL('./fixtures/campai/mitglieder.xlsx', import.meta.url));

let admin: ReturnType<typeof client>;
let adminCookie: string;
let shirt: { id: string };
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  shirt = (await admin.post('/custom-fields', { key: 'shirt', label: 'T-Shirt-Größe', type: 'select', options: ['S', 'M', 'L'] })).body;
});

async function importMembers(content: string) {
  const p = await admin.post('/imports/members/preview', { content, preset: 'campai', fileName: 'campai.csv' });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const r = await admin.post('/imports/members', { content, preset: 'campai', planHash: p.body.planHash });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { preview: p.body, run: r.body };
}

describe('Campai headers', () => {
  it('maps English and German export columns, with and without the group row', () => {
    const m = suggestMapping(['ID', 'Membership number', 'Contact types', 'Termination date', 'Exit date', 'Termination reason', 'Departments', 'Tags', 'Debtor number', 'Payment method', 'SEPA mandate ID', 'Signature date', 'Language']);
    expect(m).toMatchObject({ ID: 'sourceId', 'Membership number': 'membershipNumber', 'Contact types': 'contactType', 'Termination date': 'noticeDate', 'Exit date': 'exitDate', 'Termination reason': 'exitReason', Departments: 'departments', Tags: 'tags', 'Debtor number': 'debtorNumber', 'Payment method': 'paymentMethod', 'SEPA mandate ID': 'mandateReference', 'Signature date': 'mandateDate', Language: null });
    const { headers, first } = tableHeader([['Allgemein', '', 'Person', '', 'Debitor'], ['Mitgliedsnummer', 'Kontaktarten', 'Vorname', 'Nachname', 'Debitorennummer'], ['1', 'Mitglied', 'A', 'B', '7']]);
    expect(first).toBe(2);
    expect(headers).toEqual(['Allgemein · Mitgliedsnummer', 'Allgemein · Kontaktarten', 'Person · Vorname', 'Person · Nachname', 'Debitor · Debitorennummer']);
    expect(Object.values(suggestMapping(headers))).toEqual(['membershipNumber', 'contactType', 'firstName', 'lastName', 'debtorNumber']);
    // "Organization · Name" is the company, "Common · Name" (the display name) is not the last name.
    expect(suggestMapping(['Common · Name', 'Organization · Name', 'Person · Last name'])).toEqual({ 'Common · Name': null, 'Organization · Name': 'companyName', 'Person · Last name': 'lastName' });
    // An ordinary first row is never taken for a group row.
    expect(tableHeader([['Vorname', 'Nachname'], ['A', 'B']]).first).toBe(1);
  });

  it('reads Campai XLSX: shared strings, entities, merged group row, date cells', async () => {
    const rows = await readXlsx(xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength));
    expect(rows[0]!.slice(0, 4)).toEqual(['Allgemein', '', '', 'Person']);
    expect(rows[2]).toEqual(['c-001', 'M-0001', 'Mitglied', 'Clara', 'Fink & Co', '1984-05-12', '2016-03-01', '', '20001', 'Lastschrift', 'DE73100100100000000111', 'CMP-M-0001', '2016-03-01', 'Ehrenamt, Newsletter']);
    expect(toCsv([['a;b', 'x"y', ' z'], ['1', '', '']])).toBe('"a;b";"x""y";" z"\r\n1;;');
  });
});

describe('Campai member import', () => {
  it('imports members, a sponsor without membership, tags as segment groups, debtor numbers, mandate and custom field', async () => {
    const { preview } = await importMembers(members);
    expect(preview.counts).toEqual({ create: 5, update: 0, skip: 0, error: 1 });
    expect(preview.rows.find((r: { line: number }) => r.line === 6).messages).toContain('Nachname oder Firma fehlt.');
    expect(preview.newGroups).toEqual(expect.arrayContaining([{ name: 'Leichtathletik', kind: 'division' }, { name: 'Fußball', kind: 'division' }, { name: 'Vorstand', kind: 'team' }, { name: 'Ehrenamt', kind: 'segment' }, { name: 'Newsletter', kind: 'segment' }]));
    expect(preview.newGroups.map((g: { name: string }) => g.name)).not.toContain('Sponsor 2026');
    expect(preview.mapping['T-Shirt-Größe']).toBe(`custom:${shirt.id}`);

    const persons = await ctx.db.selectFrom('person').leftJoin('member', 'member.person_id', 'person.id').leftJoin('debtor', 'debtor.person_id', 'person.id')
      .select(['person.source_system', 'person.source_id', 'person.contact_type', 'person.gender', 'person.custom', 'person.company_name', 'member.status', 'member.exit_reason', 'member.notice_date', 'member.payment_method', 'debtor.number']).orderBy('person.source_id').execute();
    expect(persons.map((p) => [p.source_id, p.contact_type, p.status, p.number])).toEqual([
      ['c-001', 'member', 'active', 20001], ['c-002', 'member', 'former', 20002], ['c-003', 'member', 'former', null], ['c-004', 'sponsor', null, 20004], ['c-006', 'member', 'active', 20006],
    ]);
    expect(persons.every((p) => p.source_system === 'Campai')).toBe(true);
    expect(persons[0]).toMatchObject({ gender: 'female', custom: { [shirt.id]: 'M' }, payment_method: 'direct_debit' });
    expect(persons[1]).toMatchObject({ exit_reason: 'Umzug', notice_date: '2025-09-15', payment_method: 'transfer' });
    expect(persons[3]).toMatchObject({ company_name: 'Bäckerei Korn' });
    const mandate = await ctx.db.selectFrom('sepa_mandate').selectAll().executeTakeFirstOrThrow();
    expect(mandate).toMatchObject({ reference: 'CMP-M-0001', imported_from: 'Campai', first_collected: true });
    const tagged = await ctx.db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').select('club_group.name').where('club_group.kind', '=', 'segment').execute();
    // Jonas (former) had the tag too; his membership in it is closed with his exit.
    expect(tagged.map((g) => g.name).sort()).toEqual(['Ehrenamt', 'Newsletter', 'Newsletter']);
    // The counter continues above the numbers taken over.
    expect(Number((await ctx.db.selectFrom('number_sequence').select('next_value').where('kind', '=', 'debtor').executeTakeFirstOrThrow()).next_value)).toBe(20007);
  });

  it('matches by source id on a second run (also from XLSX) and rolls back the sponsor too', async () => {
    const { run } = await importMembers(members);
    const again = (await admin.post('/imports/members/preview', { content: members, preset: 'campai' })).body;
    expect(again.counts).toEqual({ create: 0, update: 5, skip: 0, error: 1 });
    const fromXlsx = toCsv(await readXlsx(xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength)));
    const second = await importMembers(fromXlsx);
    expect(second.preview.counts).toEqual({ create: 0, update: 2, skip: 0, error: 0 });
    expect((await ctx.db.selectFrom('person').select('last_name').where('source_id', '=', 'c-001').executeTakeFirstOrThrow()).last_name).toBe('Fink & Co');
    expect(await ctx.db.selectFrom('person').select('id').execute()).toHaveLength(5);
    const rb = await admin.post(`/imports/${run.id}/rollback`, {});
    expect(rb.status, JSON.stringify(rb.body)).toBe(200);
    expect(await ctx.db.selectFrom('person').select('id').execute()).toHaveLength(0);
  });

  it('takes Campai debtor exports through the mandate import', async () => {
    await importMembers(members);
    const content = await fixture('debitoren.csv');
    const p = await admin.post('/imports/mandates/preview', { content });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.counts).toMatchObject({ create: 1, error: 0 });
    expect((await admin.post('/imports/mandates', { content, planHash: p.body.planHash })).status).toBe(201);
    expect((await ctx.db.selectFrom('sepa_mandate').select(['reference', 'imported_from']).where('reference', '=', 'CMP-M-0006').executeTakeFirstOrThrow()).imported_from).toBe('Campai');
  });
});

describe('Campai acceptance report', () => {
  const report = async () => admin.post('/imports/campai/report', {
    members: { fileName: 'mitglieder.csv', content: members }, mandates: { content: await fixture('debitoren.csv') },
    subscriptions: { content: await fixture('abos.csv') }, openItems: { content: await fixture('offene-posten.csv') },
  });

  it('compares counts and cents per entity and names what is missing', async () => {
    const before = await report();
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    const line = (b: { lines: { key: string }[] }, key: string) => b.lines.find((l) => l.key === key) as Record<string, unknown>;
    expect(line(before.body, 'members_active')).toMatchObject({ campaiCount: 3, ovCount: 0, missing: ['M-0001', 'M-0005', 'M-0006'] });
    expect(line(before.body, 'members_former')).toMatchObject({ campaiCount: 2, ovCount: 0 });
    expect(line(before.body, 'subscriptions')).toMatchObject({ campaiCount: 2, campaiCents: 12000 });
    expect(line(before.body, 'open_items')).toMatchObject({ campaiCount: 2, campaiCents: 8550, ovCents: 0 });
    // Nothing was written.
    expect(await ctx.db.selectFrom('person').select('id').execute()).toHaveLength(0);

    await importMembers(members);
    const after = (await report()).body;
    expect(line(after, 'members_active')).toMatchObject({ campaiCount: 3, ovCount: 2, missing: ['M-0005'] });
    expect(line(after, 'members_former')).toMatchObject({ campaiCount: 2, ovCount: 2, missing: [] });
    expect(line(after, 'debtors')).toMatchObject({ campaiCount: 4, ovCount: 4 });
    expect(line(after, 'mandates')).toMatchObject({ campaiCount: 2, ovCount: 1, missing: ['CMP-M-0006'] });
  });

  it('counts only the own club and needs whole-club member access', async () => {
    const org = await ctx.db.insertInto('organization').values({ name: 'Anderer Verein' } as never).returning('id').executeTakeFirstOrThrow();
    const person = await ctx.db.insertInto('person').values({ organization_id: org.id, last_name: 'Fremd' }).returning('id').executeTakeFirstOrThrow();
    await ctx.db.insertInto('member').values({ organization_id: org.id, person_id: person.id, membership_number: 'M-0001', status: 'active', join_date: '2020-01-01' }).execute();
    await ctx.db.insertInto('debtor').values({ organization_id: org.id, person_id: person.id, number: 20001 }).execute();
    const body = (await report()).body;
    expect(body.lines.find((l: { key: string }) => l.key === 'members_active').ovCount).toBe(0);
    expect(body.lines.find((l: { key: string }) => l.key === 'debtors').ovCount).toBe(0);
    // The other club's person with the same source id does not match either.
    await ctx.db.updateTable('person').set({ source_system: 'Campai', source_id: 'c-001' }).where('id', '=', person.id).execute();
    expect((await admin.post('/imports/members/preview', { content: members, preset: 'campai' })).body.counts.create).toBe(5);
    // The tax adviser may read imports and all members; a division lead may not.
    const adviser = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Steuerberatung', null) });
    expect((await adviser.post('/imports/campai/report', { members: { content: members } })).status).toBe(200);
    const lead = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Abteilungsleitung', null) });
    expect((await lead.post('/imports/campai/report', { members: { content: members } })).status).toBe(403);
  });
});

describe('event list import', () => {
  it('imports a Campai event CSV and skips it the second time', async () => {
    const cal = (await admin.post('/calendars', { name: 'Verein' })).body;
    const content = await fixture('termine.csv');
    const r = await admin.post(`/calendars/${cal.id}/import`, { content });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ imported: 3, duplicates: 0, notes: [{ title: '(ohne Titel)', note: 'ohne Titel' }] });
    const events = await ctx.db.selectFrom('event').select(['title', 'starts_at', 'ends_at', 'all_day', 'location']).orderBy('starts_at').execute();
    expect(events.map((e) => [e.title, String(e.starts_at).slice(0, 16), String(e.ends_at).slice(0, 16), e.all_day])).toEqual([
      ['Jahreshauptversammlung', '2027-03-12 19:00', '2027-03-12 21:00', false],
      ['Arbeitseinsatz', '2027-04-10 00:00', '2027-04-10 23:59', true],
      ['Sommerfest', '2027-06-19 14:00', '2027-06-19 22:00', false],
    ]);
    expect((await admin.post(`/calendars/${cal.id}/import`, { content })).body).toMatchObject({ imported: 0, duplicates: 3 });
  });
});
