import { readFile } from 'node:fs/promises';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { netxpRules } from '../src/shared/import.ts';
import { assignmentConflicts } from '../src/server/imports/fees.ts';
import { client, enrollTotp, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
// Netxp „Liste exportieren“ with all columns: the pilot club's sample (test data) plus a former member whose number was given out again.
const csv = await readFile(new URL('./fixtures/netxp/mitglieder.csv', import.meta.url), 'utf8');
const easy = await readFile(new URL('./fixtures/easyverein-members.csv', import.meta.url), 'utf8');

let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
});

async function importMembers(content = csv) {
  const p = await admin.post('/imports/members/preview', { content, preset: 'netxp' });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const r = await admin.post('/imports/members', { content, preset: 'netxp', planHash: p.body.planHash });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { preview: p.body, run: r.body };
}

const member = (sourceId: string) => ctx.db.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select(['member.id', 'member.membership_number', 'member.status', 'member.exit_reason', 'member.payment_method', 'person.note']).where('person.source_id', '=', sourceId).executeTakeFirstOrThrow();

describe('netxpRules', () => {
  const ctxRules = { today: '2026-12-14', duplicateNumbers: new Set(['7']) };
  const rule = (cells: Record<string, string>, row: Record<string, string> = {}) => netxpRules((n) => cells[n] ?? '', { lastName: 'X', joinDate: '01.01.2000', ...row }, ctxRules);

  it('needs an exit date for members who left or died, and turns death and exclusion into the exit reason', () => {
    expect(rule({ Status: 'ausgetreten' }).errors).toEqual(['Status „ausgetreten“, aber kein Austrittsdatum.']);
    expect(rule({ Status: 'verstorben' }, { exitDate: '05.07.2026' }).row.exitReason).toBe('verstorben');
    expect(rule({ Status: 'ausgetreten', Ausschluss: 'Ausgewählt' }, { exitDate: '30.06.2025' }).row.exitReason).toBe('Ausschluss');
    expect(rule({ Status: 'ausgetreten', Ausschluss: '15.03.2025' }, { exitDate: '30.06.2025' }).row.exitReason).toBe('Ausschluss am 15.03.2025');
    expect(rule({ Status: 'aktiv', Ausschluss: 'nicht gewählt' }).row.exitReason).toBeUndefined();
    expect(rule({ Status: 'Ehrenmitglied' }).row.groups).toBe('Ehrenmitglieder');
    expect(rule({ Status: 'passiv' }).notes).toEqual(['Netxp-Status „passiv“ wird nicht übernommen.']);
  });

  it('points at the year end when the exit date looks like the day the notice came in, without changing it', () => {
    const r = rule({ Status: 'ausgetreten' }, { exitDate: '17.12.2024', noticeDate: '17.12.2024' });
    expect(r.row.exitDate).toBe('17.12.2024');
    expect(r.notes.join(' ')).toContain('31.12.2024');
    expect(rule({ Status: 'ausgetreten' }, { exitDate: '31.12.2024', noticeDate: '17.12.2024' }).notes).toEqual([]);
  });

  it('takes the mandate only from the payer’s own row and only when Netxp allows the debit', () => {
    const bank = { iban: 'DE02120300000000202051', mandateReference: '9100010', mandateDate: '11.08.2021', paymentMethod: 'Lastschrift' };
    const own = rule({ ID: '9100010', 'Zahler ID': '9100010', 'Zahler SEPA erlaubt': 'Ausgewählt' }, bank);
    expect(own.row).toMatchObject(bank);
    const family = rule({ ID: '9100012', 'Zahler ID': '9100010', 'Zahler Name': 'Thomas Beispiel', 'Zahler Mitgliedsnummer': '102', 'Zahler SEPA erlaubt': 'Ausgewählt' }, bank);
    expect(family.row.iban).toBeUndefined();
    expect(family.row.mandateReference).toBeUndefined();
    expect(family.row.paymentMethod).toBeUndefined();
    expect(family.notes[0]).toContain('Thomas Beispiel (Nr. 102)');
    const notAllowed = rule({ ID: '1', 'Zahler ID': '1', 'Zahler SEPA erlaubt': 'nicht gewählt' }, { ...bank, mandateReference: '1' });
    expect(notAllowed.row.iban).toBeUndefined();
    expect(notAllowed.row.paymentMethod).toBeUndefined();
    expect(notAllowed.notes).toHaveLength(2);
    expect(rule({}, { paymentMethod: 'Überweisung' }).row.paymentMethod).toBe('Überweisung');
  });

  it('never builds a mandate that could land on the wrong member or carry an invented reference (review #202)', () => {
    const bank = { iban: 'DE02120300000000202051', mandateReference: '9100010', mandateDate: '11.08.2021' };
    expect(rule({ 'Zahler ID': '9100010', 'Zahler SEPA erlaubt': 'Ausgewählt' }, bank).row.iban).toBeUndefined();
    const noRef = rule({ ID: '1', 'Zahler ID': '1', 'Zahler SEPA erlaubt': 'Ausgewählt' }, { iban: bank.iban, mandateDate: bank.mandateDate });
    expect(noRef.row.iban).toBeUndefined();
    expect(noRef.notes[0]).toContain('Mandatsreferenz fehlt');
    const noColumn = netxpRules((n) => ({ ID: '1', 'Zahler ID': '1' } as Record<string, string>)[n], { lastName: 'X', ...bank, mandateReference: '1' }, ctxRules);
    expect(noColumn.row.iban).toBeUndefined();
    expect(noColumn.notes[0]).toContain('keine Spalte „Zahler SEPA erlaubt“');
  });

  it('drops „Gesamt Mitglieder“ and gives a reused number to the member still in the club', () => {
    expect(rule({}, { departments: 'Fußball, Gesamt Mitglieder' }).row.departments).toBe('Fußball');
    expect(rule({}, { departments: 'Gesamt Mitglieder' }).row.departments).toBeUndefined();
    const left = rule({ Status: 'ausgetreten' }, { membershipNumber: '7', exitDate: '31.12.2019', note: 'Alt' });
    expect(left.row.membershipNumber).toBeUndefined();
    expect(left.row.note).toBe('Alt\n\nNetxp-Nr. 7');
    expect(rule({ Status: 'aktiv' }, { membershipNumber: '7' }).row.membershipNumber).toBe('7');
  });
});

describe('assignmentConflicts', () => {
  const span = (planId: string, isMain: boolean, from: string, to: string | null = null) => ({ planId, planName: planId, isMain, from, to });
  it('allows one main fee per date and no overlap of one fee type', () => {
    expect(assignmentConflicts([span('A', true, '2021-01-01'), span('T', false, '2025-01-01')], [])).toEqual([]);
    expect(assignmentConflicts([span('A', true, '2021-01-01'), span('B', true, '2027-01-01')], [])).toHaveLength(1);
    expect(assignmentConflicts([span('A', true, '2021-01-01')], [span('A', false, '2020-01-01', '2020-12-31')])).toEqual([]);
    expect(assignmentConflicts([span('A', false, '2021-01-01')], [span('A', false, '2020-01-01')])).toHaveLength(1);
  });
});

describe('Netxp member import', () => {
  it('maps the fixed Netxp columns and leaves other presets alone', async () => {
    const p = await admin.post('/imports/members/preview', { content: csv, preset: 'netxp' });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.mapping).toMatchObject({
      ID: 'sourceId', 'Nr.': 'membershipNumber', Eintrittsdatum: 'joinDate', 'Mitglied seit': null, Austrittsdatum: 'exitDate', 'Abmeldung erhalten': 'noticeDate',
      Spartennamen: 'departments', LKZ: 'country', Land: null, 'EMail Privat': 'email', Info: 'note', Zahlart: 'paymentMethod',
      'Zahler ID': 'mandateReference', 'Zahler IBAN': 'iban', IBAN: null, 'Zahler BIC': 'bic', BIC: null, 'Zahler Kontoinhaber': 'accountHolder', Kontoinhaber: null, 'Zahler SEPA erteilt am': 'mandateDate',
      Vorname: 'firstName', Nachname: 'lastName', Geschlecht: 'gender', Geburtsdatum: 'birthDate',
    });
    expect(p.body.counts).toEqual({ create: 9, update: 0, skip: 0, error: 0 });
    // The fixed columns only apply to Netxp files.
    const generic = await admin.post('/imports/members/preview', { content: easy });
    const easyPreset = await admin.post('/imports/members/preview', { content: easy, preset: 'easyverein' });
    expect(easyPreset.body.mapping).toEqual(generic.body.mapping);
  });

  it('imports members with payer mandates, status and reused numbers, and finds them again by Netxp ID', async () => {
    const { run } = await importMembers();
    expect(run.counts).toMatchObject({ create: 9, error: 0 });

    // Single payer: the mandate comes from the payer columns, the Netxp ID is the reference.
    const thomas = await member('9100010');
    expect(thomas.payment_method).toBe('direct_debit');
    const mandates = await ctx.db.selectFrom('sepa_mandate').select(['reference', 'imported_from', 'first_collected']).orderBy('reference').execute();
    expect(mandates).toEqual([
      { reference: '9100002', imported_from: 'Netxp', first_collected: true },
      { reference: '9100010', imported_from: 'Netxp', first_collected: true },
      { reference: '9100020', imported_from: 'Netxp', first_collected: true },
      { reference: '9200010', imported_from: 'Netxp', first_collected: true },
    ]);
    // Family member paid by Thomas: no own mandate, no direct debit.
    expect((await member('9100012')).payment_method).toBe('none');
    // „Zahler SEPA erlaubt“ not set: no mandate, transfer stays.
    expect((await member('9100050')).payment_method).toBe('transfer');
    expect((await member('9100040'))).toMatchObject({ status: 'former', exit_reason: 'verstorben' });
    const honorary = await ctx.db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').select('club_group.name').where('group_membership.member_id', '=', (await member('9100020')).id).execute();
    expect(honorary.map((g) => g.name)).toContain('Ehrenmitglieder');
    // Nr. 101 was given out again: the active member keeps it, the former one keeps it in the note.
    expect((await member('9100002')).membership_number).toBe('101');
    const otto = await member('9000001');
    expect(otto).toMatchObject({ status: 'former', note: 'Netxp-Nr. 101' });
    expect(otto.membership_number).not.toBe('101');

    const again = await admin.post('/imports/members/preview', { content: csv, preset: 'netxp' });
    expect(again.body.counts).toMatchObject({ create: 0, error: 0 });
    await importMembers();
    expect(await ctx.db.selectFrom('sepa_mandate').select('id').execute()).toHaveLength(4);
    expect(await ctx.db.selectFrom('member').select('id').execute()).toHaveLength(9);
  });
});

describe('Netxp fee import', () => {
  async function plans() {
    const mk = async (name: string, amountCents: number, admissionFeeCents = 0) => (await admin.post('/fee-plans', { name, version: { validFrom: '2020-01-01', amountCents, intervalMonths: 12, admissionFeeCents } })).body.id as string;
    return { passiv: await mk('Erwachsene passiv', 6300, 1000), familie: await mk('Familie', 15000), frei: await mk('Beitragsfrei', 0), tennis: await mk('Tennisabteilung', 6300) };
  }
  const body = (p: Awaited<ReturnType<typeof plans>>, extra: Record<string, unknown> = {}) => ({
    content: csv, cutover: '2027-01-01', fileName: 'mitglieder.csv',
    plans: { 'Erwachsene passiv': { feePlanId: p.passiv, isMain: true }, 'Familie/Lebenspartnerschaft': { feePlanId: p.familie, isMain: true }, Beitragsfrei: { feePlanId: p.frei, isMain: true }, 'Beitrag Tennisabt.': { feePlanId: p.tennis, isMain: false } },
    ...extra,
  });
  async function importFees(b: Record<string, unknown>) {
    const p = await admin.post('/imports/fees/preview', b);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const r = await admin.post('/imports/fees', { ...b, planHash: p.body.planHash });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { preview: p.body, run: r.body };
  }

  it('lists the Netxp fee types with what still runs on the cutover date', async () => {
    await importMembers();
    const p = await admin.post('/imports/fees/preview', { content: csv, cutover: '2027-01-01' });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const byName = Object.fromEntries((p.body.fees as { name: string; running: number; amounts: number[] }[]).map((f) => [f.name, f]));
    expect(byName['Erwachsene passiv']).toMatchObject({ running: 2, amounts: [6300] });
    expect(byName['Erwachsene passiv - anteilig']).toMatchObject({ running: 0 });
    expect(byName['Ausgetretene Mitglieder']).toMatchObject({ running: 0 });
    expect(byName['Gesamt Mitglieder']).toBeUndefined();
    expect(p.body.counts.create).toBe(0);
  });

  it('takes over running fees, bills from the cutover without admission fee, and rolls back', async () => {
    await importMembers();
    const p = await plans();
    const { run } = await importFees(body(p));
    expect(run.counts).toMatchObject({ create: 6, error: 0, assignments: 6 });
    const rows = await ctx.db.selectFrom('fee_assignment').innerJoin('member', 'member.id', 'fee_assignment.member_id').select(['member.membership_number', 'fee_assignment.fee_plan_id', 'fee_assignment.is_main', 'fee_assignment.valid_from', 'fee_assignment.first_period_start']).orderBy('member.membership_number').execute();
    expect(rows.find((r) => r.membership_number === '101')).toMatchObject({ fee_plan_id: p.passiv, valid_from: '2021-01-01', first_period_start: '2027-01-01' });
    // Joined in 2026: the pro-rata fee ended with 2026, the full one starts on the cutover.
    expect(rows.filter((r) => r.membership_number === '107')).toEqual([expect.objectContaining({ fee_plan_id: p.passiv, valid_from: '2027-01-01', first_period_start: '2027-01-01' })]);
    expect(rows.find((r) => r.membership_number === '108')).toMatchObject({ fee_plan_id: p.tennis, is_main: false });

    // The first fee run bills 2027 only, and no admission fee for anyone taken over.
    const feeRun = await admin.post('/fee-runs', { until: '2027-12-31', issueDate: '2027-01-02' });
    expect(feeRun.status, JSON.stringify(feeRun.body)).toBe(201);
    const lines = (feeRun.body.members as { lines: { kind: string; periodStart: string }[] }[]).flatMap((m) => m.lines);
    expect(lines.filter((l) => l.kind === 'fee').length).toBeGreaterThanOrEqual(3);
    expect(lines.some((l) => l.kind === 'admission')).toBe(false);
    expect(lines.every((l) => l.periodStart >= '2027-01-01')).toBe(true);

    // A second run creates nothing twice.
    const again = await admin.post('/imports/fees/preview', body(p));
    expect(again.body.counts.create).toBe(0);
    expect(again.body.alreadyImportedAt).not.toBeNull();

    // The member run cannot be rolled back while the fee run stands; the fee run can.
    const runs = (await admin.get('/imports')).body as { id: string; kind: string }[];
    const feeRunId = runs.find((r) => r.kind === 'fees')!.id;
    const memberRunId = runs.find((r) => r.kind === 'members')!.id;
    expect((await admin.post(`/imports/${memberRunId}/rollback`, {})).status).toBe(409);
    expect((await admin.post(`/imports/${feeRunId}/rollback`, {})).status).toBe(200);
    expect(await ctx.db.selectFrom('fee_assignment').select('id').execute()).toHaveLength(0);
  });

  it('refuses two main fees at once per row and the rollback once a fee is billed', async () => {
    await importMembers();
    const p = await plans();
    // Max (Nr. 101) already has a main fee in OpenVerein: a second main fee at the same time is a row error, the rest imports.
    const max = await member('9100002');
    expect((await admin.post(`/members/${max.id}/fee-assignments`, { feePlanId: p.familie, isMain: true, validFrom: '2026-01-01' })).status).toBe(201);
    const preview = await admin.post('/imports/fees/preview', body(p));
    const errors = (preview.body.rows as { action: string; name: string; messages: string[] }[]).filter((r) => r.action === 'error');
    expect(errors).toEqual([expect.objectContaining({ name: 'Mustermann, Max', messages: ['Zwei Hauptbeiträge zur selben Zeit: „Familie“ und „Erwachsene passiv“.'] })]);
    expect(preview.body.counts.create).toBe(5);
    await ctx.db.deleteFrom('fee_assignment').execute();

    const { run } = await importFees(body(p));
    const billed = await admin.post('/fee-runs', { until: '2027-12-31', issueDate: '2027-01-02' });
    expect((await admin.post(`/fee-runs/${billed.body.id}/post`, {})).status).toBe(200);
    const rb = await admin.post(`/imports/${run.id}/rollback`, {});
    expect(rb.status).toBe(409);
    expect(rb.body.detail).toContain('schon abgerechnet');
  });

  it('refuses plans and dates that would bill twice, and keeps the admission waiver when dates are edited (review #202)', async () => {
    await importMembers();
    const p = await plans();
    const once = (await admin.post('/fee-plans', { name: 'Einmalig', version: { validFrom: '2020-01-01', amountCents: 500, intervalMonths: null } })).body.id;
    const entry = (await admin.post('/fee-plans', { name: 'Ab Eintritt', version: { validFrom: '2020-01-01', amountCents: 500, intervalMonths: 12, anchor: 'entry' } })).body.id;
    const map = (feePlanId: string) => body(p, { plans: { 'Erwachsene passiv': { feePlanId, isMain: true } } });
    expect((await admin.post('/imports/fees/preview', map(once))).body.title).toContain('einmalige');
    expect((await admin.post('/imports/fees/preview', map(entry))).body.title).toContain('Eintrittstag');
    expect((await admin.post('/imports/fees/preview', body(p, { cutover: '2027-07-01' }))).body.title).toContain('mitten in einem Abrechnungszeitraum');

    // A bad exit date or an end before the start is a row error, never a silent import.
    const broken = csv.replace(/"05\.07\.2026";"verstorben"/, '"35.07.2026";"verstorben"');
    const rows = (await admin.post('/imports/fees/preview', { ...body(p), content: broken })).body.rows as { action: string; messages: string[] }[];
    expect(rows.some((r) => r.action === 'error' && r.messages[0] === 'Austrittsdatum „35.07.2026“ ist kein Datum.')).toBe(true);

    // The waiver is stored: clearing the first billed period later does not bring the admission fee back.
    await importFees(body(p));
    const a = await ctx.db.selectFrom('fee_assignment').select(['id', 'taken_over']).where('fee_plan_id', '=', p.passiv).execute();
    expect(a.every((x) => x.taken_over)).toBe(true);
    expect((await admin.patch(`/fee-assignments/${a[0]!.id}`, { firstPeriodStart: null })).status).toBe(200);
    const feeRun = await admin.post('/fee-runs', { until: '2027-12-31', issueDate: '2027-01-02' });
    expect((feeRun.body.members as { lines: { kind: string }[] }[]).flatMap((m) => m.lines).some((l) => l.kind === 'admission')).toBe(false);
  });

  it('does not let a reused number take another member’s fees (review #202)', async () => {
    await importMembers();
    const p = await plans();
    // Otto (Netxp ID 9000001, Nr. 101 reused) is gone from OpenVerein: his row must not fall back to Max, who holds Nr. 101.
    const otto = await member('9000001');
    await ctx.db.updateTable('person').set({ source_id: null, source_system: null }).where('id', '=', (await ctx.db.selectFrom('member').select('person_id').where('id', '=', otto.id).executeTakeFirstOrThrow()).person_id).execute();
    const stillActive = csv.replace('"03.11.2019";"ausgetreten"', '"";"aktiv"');
    const rows = (await admin.post('/imports/fees/preview', { ...body(p), content: stillActive, plans: { 'Ausgetretene Mitglieder': { feePlanId: p.frei, isMain: false } } })).body.rows as { name: string; action: string; messages: string[] }[];
    expect(rows.find((r) => r.name === 'Altmitglied, Otto')).toMatchObject({ action: 'error' });
  });

  it('needs the fee rights for the whole club', async () => {
    await importMembers();
    const keys = Object.keys(((await admin.get('/roles')).body as { permissions: Record<string, string> }[])[0]!.permissions);
    const role = (await admin.post('/roles', { name: 'Import ohne Beiträge', permissions: { ...Object.fromEntries(keys.map((k) => [k, 'none'])), members: 'write', imports: 'write', fees: 'read' } })).body.id;
    const invited = await admin.post('/users', { name: 'Ina Import', email: 'import@example.org', grants: [{ roleId: role, scopeGroupIds: null }] });
    const accepted = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const cookie = `ov_session=${accepted.cookies.find((c) => c.name === 'ov_session')!.value}`;
    if (accepted.json().mfa?.required) await enrollTotp(ctx.app, cookie);
    expect((await client(ctx.app, { cookie }).post('/imports/fees/preview', { content: csv, cutover: '2027-01-01' })).status).toBe(403);
  });
});
