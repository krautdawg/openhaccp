import { readFile } from 'node:fs/promises';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
const csv = await readFile(new URL('./fixtures/easyverein-members.csv', import.meta.url), 'utf8');

let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
});

/** Dry run first, then the import with the plan it returned (as the UI does). */
async function importCsv(content: string, extra: Record<string, unknown> = {}) {
  const p = await admin.post('/imports/members/preview', { content, ...extra });
  return admin.post('/imports/members', { content, ...extra, planHash: p.body.planHash });
}

describe('member import', () => {
  it('previews without writing, maps easyVerein headers and reports row errors', async () => {
    const p = await admin.post('/imports/members/preview', { content: csv, preset: 'easyverein', fileName: 'mitglieder.csv' });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.unmapped).toEqual(['Lieblingsfarbe']);
    expect(p.body.counts).toEqual({ create: 2, update: 0, skip: 0, error: 2 });
    expect(p.body.newGroups.map((g: { name: string }) => g.name).sort()).toEqual(['Fußball', 'Tennis', 'Vorstand']);
    expect(p.body.newGroups.every((g: { kind: string }) => g.kind === 'segment')).toBe(true);
    const dora = p.body.rows.find((r: { name: string }) => r.name.startsWith('Dachs'));
    expect(dora.messages).toEqual(expect.arrayContaining(['Geburtsdatum „30.02.1990“ ist kein Datum.', 'IBAN ist ungültig.']));
    expect((await admin.get('/members')).body.total).toBe(0);
  });

  it('imports members, groups and signed mandates, updates by number on a second run, and rolls back', async () => {
    const r = await importCsv(csv, { preset: 'easyverein' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const list = (await admin.get('/members?includeFormer=true&limit=50')).body.items as { name: string; status: string; membershipNumber: string }[];
    expect(list.map((m) => m.membershipNumber).sort()).toEqual(['1001', '1002']);
    expect(list.find((m) => m.membershipNumber === '1002')!.status).toBe('former');
    const mandate = await ctx.db.selectFrom('sepa_mandate').selectAll().executeTakeFirstOrThrow();
    expect(mandate).toMatchObject({ reference: 'M-1001', signed_on: '2015-04-01', status: 'active', account_holder: 'Anna Becker' });

    const again = await admin.post('/imports/members/preview', { content: csv.replace('Lindenallee 1', 'Lindenallee 9') });
    expect(again.body.counts).toMatchObject({ create: 0, update: 2 });
    const second = await importCsv(csv.replace('Lindenallee 1', 'Lindenallee 9'));
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const anna = (await admin.get('/members?q=becker')).body.items[0];
    expect((await admin.get(`/members/${anna.id}`)).body.street).toBe('Lindenallee 9');
    // The second run neither replaced the mandate nor duplicated memberships.
    expect(await ctx.db.selectFrom('sepa_mandate').select('reference').execute()).toEqual([{ reference: 'M-1001' }]);
    // A plan that changed after the dry run is refused.
    expect((await admin.post('/imports/members', { content: csv, planHash: 'stale' })).status).toBe(409);

    // The first run created the members; nothing depends on them yet except the second run's group rows.
    const runs = (await admin.get('/imports')).body as { id: string }[];
    const firstRun = runs[runs.length - 1]!;
    const rb = await admin.post(`/imports/${firstRun.id}/rollback`, {});
    expect(rb.status, JSON.stringify(rb.body)).toBe(200);
    expect((await admin.get('/members?includeFormer=true')).body.total).toBe(0);
    expect((await admin.get('/groups')).body).toHaveLength(0);
  });

  it('puts a column into an own field picked by hand, even where a built-in target claims the name (#165)', async () => {
    const field = (await admin.post('/custom-fields', { key: 'abteilung', label: 'Abteilung', type: 'text' })).body;
    const content = 'Mitgliedsnummer;Nachname;Eintrittsdatum;Abteilung\n7001;Aster;01.03.2020;Schach\n';
    // On its own, "Abteilung" is read as divisions; the hand-picked target wins over the suggestion.
    expect((await admin.post('/imports/members/preview', { content })).body.mapping.Abteilung).toBe('departments');
    const mapping = { Mitgliedsnummer: 'membershipNumber', Nachname: 'lastName', Eintrittsdatum: 'joinDate', Abteilung: `custom:${field.id}` };
    const p = await admin.post('/imports/members/preview', { content, mapping });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.mapping.Abteilung).toBe(`custom:${field.id}`);
    expect(p.body.newGroups).toEqual([]);
    const r = await admin.post('/imports/members', { content, mapping, planHash: p.body.planHash });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await ctx.db.selectFrom('person').select('custom').where('last_name', '=', 'Aster').executeTakeFirstOrThrow()).custom).toEqual({ [field.id]: 'Schach' });
    // A second run updates the value on the member that is already there, instead of creating a second one.
    const again = 'Mitgliedsnummer;Nachname;Eintrittsdatum;Abteilung\n7001;Aster;01.03.2020;Tischtennis\n';
    const p2 = await admin.post('/imports/members/preview', { content: again, mapping });
    expect(p2.body.counts).toEqual({ create: 0, update: 1, skip: 0, error: 0 });
    expect((await admin.post('/imports/members', { content: again, mapping, planHash: p2.body.planHash })).status).toBe(201);
    expect((await ctx.db.selectFrom('person').select('custom').where('last_name', '=', 'Aster').executeTakeFirstOrThrow()).custom).toEqual({ [field.id]: 'Tischtennis' });
    // A field that is archived or gone is refused, not silently dropped.
    await admin.patch(`/custom-fields/${field.id}`, { archived: true });
    expect((await admin.post('/imports/members/preview', { content, mapping })).status).toBe(400);
  });

  it('checks the type of a hand-picked own field in the dry run (#165)', async () => {
    const size = (await admin.post('/custom-fields', { key: 'groesse', label: 'Trikotgröße', type: 'select', options: ['S', 'M', 'L'] })).body;
    const born = (await admin.post('/custom-fields', { key: 'erstmals', label: 'Erstmals dabei', type: 'date' })).body;
    const content = 'Nachname;Eintrittsdatum;Größe;Seit\nPasst;01.03.2020;M;01.03.2020\nPasstNicht;01.03.2020;XXL;irgendwann\n';
    const mapping = { Nachname: 'lastName', Eintrittsdatum: 'joinDate', 'Größe': `custom:${size.id}`, Seit: `custom:${born.id}` };
    const p = await admin.post('/imports/members/preview', { content, mapping });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.counts).toEqual({ create: 1, update: 0, skip: 0, error: 1 });
    // Values outside the options are a row error: a mapping of source values to options is still missing.
    const bad = p.body.rows.find((r: { name: string }) => r.name.startsWith('PasstNicht'));
    expect(bad.messages).toEqual(expect.arrayContaining([expect.stringContaining('XXL'), expect.stringContaining('irgendwann')]));
    expect((await admin.post('/imports/members', { content, mapping, planHash: p.body.planHash })).status).toBe(201);
    const rows = await ctx.db.selectFrom('person').select(['last_name', 'custom']).where('last_name', 'in', ['Passt', 'PasstNicht']).execute();
    expect(rows).toEqual([{ last_name: 'Passt', custom: { [size.id]: 'M', [born.id]: '2020-03-01' } }]);
  });

  it('refuses a rollback once invoices exist', async () => {
    const r = await importCsv(csv);
    const anna = (await admin.get('/members?q=becker')).body.items[0];
    const d = await admin.post('/invoices', { memberId: anna.id, lines: [{ text: 'Beitrag', unitCents: 1000 }] });
    expect(d.status).toBe(201);
    const rb = await admin.post(`/imports/${r.body.id}/rollback`, {});
    expect(rb.status).toBe(409);
    expect(rb.body.detail).toContain('Rechnungen');
  });

  it('reports rows the database would reject instead of failing the file', async () => {
    const bad = 'Mitgliedsnummer;Vorname;Nachname;Eintrittsdatum;Austrittsdatum;Gruppen\n5001;Ada;Alt;01.01.2020;01.01.2019;\n5002;Bo;Bald;01.01.2020;31.12.2099;Chor\n5003;Cy;Chor;01.01.2020;;Chor';
    const r = await importCsv(bad);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.counts).toMatchObject({ create: 2, error: 1 });
    expect(r.body.rows[0].messages).toEqual(['Austritt liegt vor dem Eintritt.']);
    // Re-importing a member with a future exit date (closed membership) works.
    const again = await importCsv(bad.replace('31.12.2099', '30.12.2099'));
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.counts).toMatchObject({ update: 2 });
  });

  it('Codex review #8: namesakes are a conflict, the confirmation binds the plan, mandate dates follow the manual rules', async () => {
    for (let i = 0; i < 2; i++) await admin.post('/members', { firstName: 'Max', lastName: 'Muster', birthDate: '2000-01-01', joinDate: '2020-01-01' });
    const twin = await admin.post('/imports/members/preview', { content: 'Nachname;Vorname;Geburtsdatum;Eintritt\nMuster;Max;01.01.2000;01.01.2020', matchKey: 'name_birth' });
    expect(twin.status, JSON.stringify(twin.body)).toBe(200);
    expect(twin.body.rows[0]).toMatchObject({ action: 'error', messages: [expect.stringContaining('Mehrere Mitglieder')] });

    const content = 'Nachname;Vorname;Eintritt;Mitgliedsnummer;IBAN;Mandatsdatum\nNeu;Nina;01.01.2024;N-1;;\nZukunft;Zoe;01.01.2024;N-2;DE02120300000000202051;01.01.2099';
    const p = await admin.post('/imports/members/preview', { content, matchKey: 'number' });
    expect(p.body.rows.find((r: { name: string }) => r.name.startsWith('Zukunft')).messages).toContain('Das Mandat ist auf einen Tag in der Zukunft datiert.');
    // Someone creates the member the dry run wanted to create: confirming the old plan is refused.
    await admin.post('/members', { firstName: 'Nina', lastName: 'Neu', joinDate: '2024-01-01', membershipNumber: 'N-1' });
    const run = await admin.post('/imports/members', { content, matchKey: 'number', planHash: p.body.planHash });
    expect(run.status).toBe(409);
  });
});
