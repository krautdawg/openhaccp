import { afterAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { patchBodies } from '../src/server/app.ts';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

// Defaults a PATCH may set on purpose: they choose how the change applies, they are not stored fields.
const INTENDED: Record<string, string[]> = { '/api/v1/events/:id': ['scope'] };

describe('PATCH changes only what the client sends', () => {
  it('no PATCH body schema fills in a default for a missing field', () => {
    expect(patchBodies.size).toBeGreaterThan(10);
    const filled: Record<string, string[]> = {};
    for (const [url, schema] of patchBodies) {
      const r = (schema as z.ZodType).safeParse({});
      if (!r.success || typeof r.data !== 'object' || r.data === null) continue;
      const keys = Object.keys(r.data).filter((k) => !(INTENDED[url] ?? []).includes(k));
      if (keys.length) filled[url] = keys;
    }
    expect(filled).toEqual({});
  });

  it('renaming keeps hidden fields, sensitivity, visibility and the opening balance', async () => {
    await reset(ctx.db);
    const admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });

    const kw = (await admin.get('/roles')).body.find((r: { name: string }) => r.name.startsWith('Kassenwart'));
    const role = (await admin.post('/roles', { name: 'Kasse Nord', permissions: kw.permissions, restrictedFields: ['iban', 'birth_date'] })).body;
    expect((await admin.patch(`/roles/${role.id}`, { name: 'Kasse Süd' })).body.restrictedFields).toEqual(['iban', 'birth_date']);
    expect((await admin.patch(`/roles/${role.id}`, { permissions: { ...role.permissions, events: 'read' } })).body.restrictedFields).toEqual(['iban', 'birth_date']);

    const field = (await admin.post('/custom-fields', { key: 'allergien', label: 'Allergien', type: 'text', sensitive: true, visibleToMember: true, editableByMember: true, required: true })).body;
    const renamed = (await admin.patch(`/custom-fields/${field.id}`, { label: 'Allergien und Unverträglichkeiten' })).body;
    expect({ sensitive: renamed.sensitive, visibleToMember: renamed.visibleToMember, editableByMember: renamed.editableByMember, required: renamed.required }).toEqual({ sensitive: true, visibleToMember: true, editableByMember: true, required: true });

    const group = (await admin.post('/groups', { name: 'Vorstand intern', shortCode: 'VI', kind: 'segment', visibleToMembers: false })).body;
    expect((await admin.patch(`/groups/${group.id}`, { name: 'Vorstand (intern)' })).body.visibleToMembers).toBe(false);

    // A rename must not switch off the police certificate requirement (§ 72a SGB VIII), nor turn a division into a group.
    const youth = (await admin.post('/groups', { name: 'Jugend U14', shortCode: 'U14', kind: 'division', requiresPoliceCheck: true })).body;
    const after = (await admin.patch(`/groups/${youth.id}`, { name: 'Jugend U14/U16' })).body;
    expect({ police: after.requiresPoliceCheck, kind: after.kind }).toEqual({ police: true, kind: 'division' });

    const account = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', openingDate: '2026-01-01', openingBalanceCents: 100000, minLeadDays: 5 })).body;
    const acc = (await admin.patch(`/bank-accounts/${account.id}`, { name: 'Girokonto' })).body;
    expect({ opening: acc.openingBalanceCents, lead: acc.minLeadDays }).toEqual({ opening: 100000, lead: 5 });
  });

  it('an empty PATCH is refused as nothing to change, never a server error, and writes no audit event', async () => {
    await reset(ctx.db);
    const admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
    const kw = (await admin.get('/roles')).body.find((r: { name: string }) => r.name.startsWith('Kassenwart'));
    const m = (await admin.post('/members', { firstName: 'Mia', lastName: 'Mitglied', email: 'mia@example.org', joinDate: '2024-01-01' })).body;
    const cal = (await admin.post('/calendars', { name: 'Verein' })).body;
    const d = '2030-06-01';
    const made: Record<string, { body: { id: string } }> = {
      roles: await admin.post('/roles', { name: 'Kasse Nord', permissions: kw.permissions }),
      'custom-fields': await admin.post('/custom-fields', { key: 'schuhgroesse', label: 'Schuhgröße', type: 'text' }),
      groups: await admin.post('/groups', { name: 'Jugend', shortCode: 'JU', kind: 'division' }),
      'bank-accounts': await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', openingDate: '2026-01-01', openingBalanceCents: 100000 }),
      calendars: { body: cal },
      folders: await admin.post('/folders', { name: 'Satzung' }),
      tasks: await admin.post('/tasks', { title: 'Aufräumen' }),
      invoices: await admin.post('/invoices', { memberId: m.id, lines: [{ text: 'Beitrag', unitCents: 6000 }] }),
      offers: await admin.post('/offers', { memberId: m.id, lines: [{ text: 'Vereinsheim', unitCents: 15000 }] }),
      members: { body: m },
    };
    const failed: Record<string, number> = {};
    const ev = (await admin.post('/events', { calendarId: cal.id, title: 'Training', startsAt: `${d}T10:00`, endsAt: `${d}T12:00` })).body;
    const evRes = await admin.patch(`/events/${ev.eventId}`, {});
    if (evRes.status !== 200) failed.events = evRes.status; // its scope default makes the body non-empty: a no-op save
    for (const [path, r] of Object.entries(made)) {
      expect(r.body.id, `${path} ${JSON.stringify(r.body)}`).toBeTruthy();
      const res = await admin.patch(`/${path}/${r.body.id}`, {});
      if (res.status !== 400 || res.body.type !== 'https://openverein.org/problems/nothing-to-change') failed[path] = res.status;
    }
    const acc = (await admin.get('/ledger/accounts')).body[0];
    const res = await admin.patch(`/ledger/accounts/${acc.id}`, {});
    if (res.status !== 400) failed['ledger/accounts'] = res.status;
    expect(failed).toEqual({});
    // Unknown fields are stripped by the schema, so the body is empty after validation too.
    expect((await admin.patch(`/roles/${made.roles!.body.id}`, { unknown: 1 })).status).toBe(400);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', 'in', ['role.updated', 'calendar.updated', 'task.updated']).execute()).toHaveLength(0);
  });
});
