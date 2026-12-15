import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { addMonths } from '../../src/server/haccp/staffDue.ts';
import { certificateWarning, recordNextDue } from '../../src/server/routes/haccp/staff.ts';
import { orgToday } from '../../src/server/tenant.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
let today: string;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
  today = await orgToday(ctx.db, k.org);
});

const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4580000000049454e44ae426082', 'hex');

describe('due computation (pure)', () => {
  it('computes the IfSG instruction 24 or 12 months on, LMHV only with an interval', () => {
    const s24 = { ifsg_instruction_months: 24, lmhv_refresh_months: null };
    expect(recordNextDue({ kind: 'ifsg_instruction', done_on: '2026-12-15', next_due_on: null, exempt: false }, s24)).toBe('2028-12-15');
    expect(recordNextDue({ kind: 'ifsg_instruction', done_on: '2026-12-15', next_due_on: null, exempt: false }, { ...s24, ifsg_instruction_months: 12 })).toBe('2027-12-15');
    expect(recordNextDue({ kind: 'lmhv_training', done_on: '2026-01-31', next_due_on: null, exempt: false }, s24)).toBeNull();
    expect(recordNextDue({ kind: 'lmhv_training', done_on: '2026-01-31', next_due_on: null, exempt: false }, { ...s24, lmhv_refresh_months: 1 })).toBe('2026-02-28');
    expect(recordNextDue({ kind: 'lmhv_training', done_on: '2026-01-31', next_due_on: null, exempt: true }, { ...s24, lmhv_refresh_months: 1 })).toBeNull();
  });
  it('warns when the certificate was older than three months at the start of work (IfSG § 43 Abs. 1)', () => {
    expect(certificateWarning([{ kind: 'ifsg_certificate', done_on: '2026-01-01' }], '2026-05-15')).toBe(true);
    expect(certificateWarning([{ kind: 'ifsg_certificate', done_on: '2026-02-15' }], '2026-05-15')).toBe(false);
    expect(certificateWarning([{ kind: 'ifsg_certificate', done_on: '2026-01-01' }], null)).toBe(false);
  });
});

describe('staff API', () => {
  it('creates a staff member with missing records, sets a PIN, and lists it', async () => {
    const lead = k.as('lead');
    const created = await lead.post('/staff', { firstName: 'Jonas', lastName: 'Becker', kitchenRole: 'helper' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ displayName: 'Jonas Becker', initials: 'JB', kitchenRole: 'helper', staffActive: true, hasPin: false });
    expect(created.body.due.find((d: { kind: string }) => d.kind === 'ifsg_instruction').state).toBe('missing');
    const id = created.body.personId;

    expect((await lead.put(`/staff/${id}/pin`, { pin: '1234' })).status).toBe(400);
    expect((await lead.put(`/staff/${id}/pin`, { pin: '5820' })).status).toBe(204);
    expect((await lead.get(`/staff/${id}`)).body.hasPin).toBe(true);
    const perf = await lead.get('/checks/performers');
    if (perf.status === 200) expect(JSON.stringify(perf.body)).toContain(id);

    const list = await k.as('reader').get('/staff?q=beck');
    expect(list.body.map((m: { personId: string }) => m.personId)).toEqual([id]);
    const actions = await ctx.db.selectFrom('audit_event').select('action').where('entity_id', '=', id).execute();
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(['person.created', 'staff.pin_set']));
  });

  it('refuses writes to staff and readers, and team data to the staff role', async () => {
    expect((await k.as('reader').post('/staff', { firstName: 'A', lastName: 'B', kitchenRole: 'cook' })).status).toBe(403);
    expect((await k.as('staff').get('/staff')).status).toBe(403);
    expect((await k.as('staff').get(`/staff/${k.persons.cook}/records`)).status).toBe(403);
    expect((await k.as('reader').post(`/staff/${k.persons.cook}/records`, { kind: 'ifsg_instruction', doneOn: today })).status).toBe(403);
  });

  it('lets a linked user set only their own PIN', async () => {
    const me = k.as('staff');
    expect((await me.put(`/staff/${k.persons.staff}/pin`, { pin: '3917' })).status).toBe(204);
    expect((await me.put(`/staff/${k.persons.cook}/pin`, { pin: '3917' })).status).toBe(403);
  });

  it('unlocks a locked PIN (audited)', async () => {
    await ctx.db.updateTable('person').set({ pin_locked_until: new Date(Date.now() + 600_000) }).where('id', '=', k.persons.cook).execute();
    expect((await k.as('lead').get(`/staff/${k.persons.cook}`)).body.pinLocked).toBe(true);
    expect((await k.as('lead').post(`/staff/${k.persons.cook}/pin/unlock`)).status).toBe(204);
    expect((await k.as('lead').get(`/staff/${k.persons.cook}`)).body.pinLocked).toBe(false);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'staff.pin_reset').where('entity_id', '=', k.persons.cook).executeTakeFirst()).toBeTruthy();
  });

  it('records an instruction with a 24-month due date and switches to 12 months at once', async () => {
    const lead = k.as('lead');
    const done = addMonths(today, -18);
    const rec = await lead.post(`/staff/${k.persons.cook}/records`, { kind: 'ifsg_instruction', doneOn: done, issuer: 'Lena Leitner' });
    expect(rec.status).toBe(201);
    expect(rec.body.nextDueOn).toBe(addMonths(done, 24));
    let m = (await lead.get(`/staff/${k.persons.cook}`)).body;
    expect(m.due.find((d: { kind: string }) => d.kind === 'ifsg_instruction').state).toBe('ok');

    const settings = await lead.get('/staff/settings');
    expect(settings.body).toMatchObject({ ifsgInstructionMonths: 24, lmhvRefreshMonths: null });
    expect((await lead.patch('/staff/settings', { ifsgInstructionMonths: 12 })).body.ifsgInstructionMonths).toBe(12);
    m = (await lead.get(`/staff/${k.persons.cook}`)).body;
    expect(m.due.find((d: { kind: string }) => d.kind === 'ifsg_instruction')).toMatchObject({ state: 'due', nextDueOn: addMonths(done, 12) });
    const due = (await lead.get('/staff/due')).body;
    expect(due).toEqual(expect.arrayContaining([expect.objectContaining({ personId: k.persons.cook, kind: 'ifsg_instruction', state: 'due' })]));
  });

  it('shows an instruction as soon due in the last 30 days', async () => {
    const done = daysBefore(addMonths(today, -24), -15);
    await k.as('lead').post(`/staff/${k.persons.cook}/records`, { kind: 'ifsg_instruction', doneOn: done });
    const m = (await k.as('lead').get(`/staff/${k.persons.cook}`)).body;
    expect(m.due.find((d: { kind: string }) => d.kind === 'ifsg_instruction').state).toBe('soon');
  });

  it('warns about an old certificate and validates dates', async () => {
    const lead = k.as('lead');
    await lead.patch(`/staff/${k.persons.cook}`, { employedFrom: today });
    await lead.post(`/staff/${k.persons.cook}/records`, { kind: 'ifsg_certificate', doneOn: addMonths(today, -4), issuer: 'Gesundheitsamt' });
    expect((await lead.get(`/staff/${k.persons.cook}`)).body.certificateWarning).toBe(true);
    expect((await lead.post(`/staff/${k.persons.cook}/records`, { kind: 'other_training', doneOn: today, nextDueOn: today })).status).toBe(400);
    expect((await lead.patch(`/staff/${k.persons.cook}`, { employedUntil: daysBefore(today, 1) })).status).toBe(400);
  });

  it('patches a record with If-Match and refuses a stale version', async () => {
    const lead = k.as('lead');
    const rec = (await lead.post(`/staff/${k.persons.cook}/records`, { kind: 'lmhv_training', doneOn: today })).body;
    const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/staff/records/${rec.id}`, headers: { cookie: k.cookies.lead, 'if-match': '"old"' }, payload: { topics: 'Kühlkette' } });
    expect(stale.statusCode).toBe(412);
    const ok = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/staff/records/${rec.id}`, headers: { cookie: k.cookies.lead, 'if-match': `"${rec.version}"` }, payload: { topics: 'Kühlkette', durationMinutes: 90 } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ topics: 'Kühlkette', durationMinutes: 90 });
  });

  it('links and unlinks an account', async () => {
    const lead = k.as('lead');
    const p = (await lead.post('/staff', { firstName: 'Mia', lastName: 'Wolf', kitchenRole: 'service' })).body;
    expect((await lead.patch(`/staff/${p.personId}`, { userId: k.users.reader })).body).toMatchObject({ userId: k.users.reader });
    expect((await lead.patch(`/staff/${p.personId}`, { userId: null })).body.userId).toBeNull();
  });

  it('stores a certificate and a signature on the person, readable and in the Art. 15 export', async () => {
    const rec = (await k.as('lead').post(`/staff/${k.persons.staff}/records`, { kind: 'ifsg_instruction', doneOn: today })).body;
    const put = (slot: string, body: Buffer) => ctx.app.inject({ method: 'PUT', url: `/api/v1/staff/records/${rec.id}/file?slot=${slot}`, headers: { cookie: k.cookies.lead, 'content-type': 'application/octet-stream' }, payload: body });
    expect((await put('certificate', Buffer.from('<html>nope</html>'))).statusCode).toBe(415);
    const up = await put('signature', PNG);
    expect(up.statusCode).toBe(200);
    expect(up.json().hasSignature).toBe(true);
    const got = await ctx.app.inject({ url: `/api/v1/staff/records/${rec.id}/file?slot=signature`, headers: { cookie: k.cookies.reader } });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect((await ctx.app.inject({ url: `/api/v1/staff/records/${rec.id}/file?slot=certificate`, headers: { cookie: k.cookies.reader } })).statusCode).toBe(404);

    const res = await ctx.app.inject({ url: `/api/v1/persons/${k.persons.staff}/export`, headers: { cookie: k.cookies.owner } });
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(unzipEntry(res.rawPayload, 'daten.json'));
    expect(json.Nachweise[0]).toMatchObject({ Art: 'IfSG-Belehrung', Unterschrift: 'ja' });
    expect(listZip(res.rawPayload).some((n) => n.startsWith('dateien/Unterschrift'))).toBe(true);
  });
});

/** Minimal ZIP reader for the test (stored or deflated entries). */
function entries(zip: Buffer) {
  const out: { name: string; data: Buffer }[] = [];
  for (let i = 0; i + 30 < zip.length && zip.readUInt32LE(i) === 0x04034b50; ) {
    const method = zip.readUInt16LE(i + 8);
    const size = zip.readUInt32LE(i + 18);
    const nameLen = zip.readUInt16LE(i + 26);
    const extra = zip.readUInt16LE(i + 28);
    const name = zip.subarray(i + 30, i + 30 + nameLen).toString('utf8');
    const start = i + 30 + nameLen + extra;
    const raw = zip.subarray(start, start + size);
    out.push({ name, data: method === 8 ? inflateRawSync(raw) : raw });
    i = start + size;
  }
  return out;
}
const listZip = (zip: Buffer) => entries(zip).map((e) => e.name);
const unzipEntry = (zip: Buffer, name: string) => entries(zip).find((e) => e.name === name)!.data.toString('utf8');
