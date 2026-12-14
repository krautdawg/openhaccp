import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, enrollTotp, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const IBAN = 'DE89370400440532013000';
let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

async function setup() {
  const fb = (await admin.post('/groups', { name: 'Fußball', shortCode: 'FB', kind: 'division', color: 'gruen' })).body.id as string;
  const shirt = (await admin.post('/custom-fields', { key: 'shirt', label: 'Trikot', type: 'text' })).body.id as string;
  const m = await admin.post('/members', { lastName: 'Becker', firstName: 'Bea', email: 'bea@example.org', phone: '0331 123', birthDate: '1990-05-01', street: 'Hauptstr. 1', postalCode: '14542', city: 'Werder', joinDate: '2024-01-01', groupIds: [fb], custom: { [shirt]: 'XL' } });
  expect(m.status, JSON.stringify(m.body)).toBe(201);
  expect((await admin.post(`/members/${m.body.id}/mandates`, { signedOn: '2024-01-01', accountHolder: 'Bea Becker', iban: IBAN })).status).toBe(201);
  return { fb, shirt, id: m.body.id as string };
}

describe('member list columns and export (#164)', () => {
  it('lists contact data, own fields and the masked IBAN', async () => {
    const { shirt } = await setup();
    const item = (await admin.get('/members')).body.items[0];
    expect(item).toMatchObject({ email: 'bea@example.org', phone: '0331 123', birthDate: '1990-05-01', street: 'Hauptstr. 1', postalCode: '14542', custom: { [shirt]: 'XL' } });
    expect(item.ibanMasked).toBe('DE•• •••• •••• •••• ••30 00');
    expect(JSON.stringify(item)).not.toContain(IBAN);
  });

  it('exports only the chosen columns in their order, with the full IBAN for those allowed to see it', async () => {
    const { shirt } = await setup();
    const res = await admin.get(`/members/export.csv?columns=${encodeURIComponent(`email,custom:${shirt},iban,unknown,email`)}`);
    expect(res.status).toBe(200);
    const [head, row] = String(res.body).replace(/^\uFEFF/, '').split('\r\n');
    expect(head).toBe('Nachname;Vorname;Firma;E-Mail;Trikot;IBAN');
    expect(row).toBe(`Becker;Bea;;bea@example.org;XL;${IBAN}`);
    const audit = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'member.export').orderBy('id', 'desc').executeTakeFirstOrThrow();
    expect((audit.diff as { columns: string[] }).columns).toContain('IBAN');
  });

  it('leaves out IBAN and restricted fields for roles without the right, in list and export', async () => {
    const { fb } = await setup();
    // Tax advisers read SEPA data but have IBAN, e-mail, phone and birth date restricted.
    const adviser = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Steuerberatung') });
    const item = (await adviser.get('/members')).body.items[0];
    for (const key of ['ibanMasked', 'email', 'phone', 'birthDate']) expect(item).not.toHaveProperty(key);
    const head = String((await adviser.get('/members/export.csv?columns=email,phone,birth,iban,nr')).body).replace(/^\uFEFF/, '').split('\r\n')[0];
    expect(head).toBe('Nachname;Vorname;Firma;Mitgliedsnummer');

    // Trainers have no SEPA rights at all.
    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Trainer:in', [fb]) });
    expect((await trainer.get('/members')).body.items[0]).not.toHaveProperty('ibanMasked');
    expect(String((await trainer.get('/members/export.csv?columns=iban,email')).body).replace(/^\uFEFF/, '').split('\r\n')[0]).toBe('Nachname;Vorname;Firma;E-Mail');
  });

  it('Review: a second role without SEPA rights does not lift the IBAN restriction; headers are escaped and not cached', async () => {
    const { fb } = await setup();
    const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
    const id = (n: string) => roles.find((r) => r.name === n)!.id;
    const created = await admin.post('/users', { name: 'Doppelrolle', email: 'doppel@example.org', grants: [{ roleId: id('Steuerberatung'), scopeGroupIds: null }, { roleId: id('Trainer:in'), scopeGroupIds: [fb] }] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const cookie = `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
    await enrollTotp(ctx.app, cookie);
    const both = client(ctx.app, { cookie });
    expect((await both.get('/members')).body.items[0]).not.toHaveProperty('ibanMasked');
    const csv = await both.get('/members/export.csv?columns=iban,nr');
    expect(String(csv.body)).not.toContain(IBAN);
    expect(csv.headers['cache-control']).toBe('private, no-store');

    const formula = (await admin.post('/custom-fields', { key: 'formel', label: '=HYPERLINK("x");Spalte', type: 'text' })).body.id as string;
    const head = String((await admin.get(`/members/export.csv?columns=custom:${formula}`)).body).replace(/^\uFEFF/, '').split('\r\n')[0];
    expect(head?.startsWith('Nachname;Vorname;Firma;"')).toBe(true);
    expect(head ?? '').not.toMatch(/;=HYPERLINK/);
  });

  it('shows IBANs only after a second factor is set up, even where the role does not require one', async () => {
    await setup();
    const role = await admin.post('/roles', { name: 'Nur Lesen', permissions: { members: 'read', sepa: 'read' }, restrictedFields: [] });
    expect(role.status, JSON.stringify(role.body)).toBe(201);
    const created = await admin.post('/users', { name: 'Lesend', email: 'lesend@example.org', grants: [{ roleId: role.body.id, scopeGroupIds: null }] });
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    expect(res.json().mfa?.required).toBeFalsy();
    const reader = client(ctx.app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
    const item = (await reader.get('/members')).body.items[0];
    expect(item.mandate).toBe('active');
    expect(item).not.toHaveProperty('ibanMasked');
    expect(String((await reader.get('/members/export.csv?columns=iban')).body)).not.toContain(IBAN);
  });

  it('ignores prototype names as columns and shows no IBAN to API keys without a second factor', async () => {
    await setup();
    const res = await admin.get('/members/export.csv?columns=constructor,__proto__,toString,email');
    expect(res.status).toBe(200);
    expect(String(res.body).replace(/^\uFEFF/, '').split('\r\n')[0]).toBe('Nachname;Vorname;Firma;E-Mail');
    const key = await admin.post('/api-tokens', { name: 'Export', roleId: (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Admin').id });
    expect(key.status, JSON.stringify(key.body)).toBe(201);
    const api = client(ctx.app, { token: key.body.token });
    expect((await api.get('/members')).body.items[0]).not.toHaveProperty('ibanMasked');
    expect(String((await api.get('/members/export.csv?columns=iban')).body)).not.toContain(IBAN);
  });

  it('keeps the export without a choice as before', async () => {
    await setup();
    const head = String((await admin.get('/members/export.csv')).body).replace(/^\uFEFF/, '').split('\r\n')[0]!;
    expect(head.startsWith('Mitgliedsnummer;Nachname;Vorname;Firma;Status;E-Mail')).toBe(true);
    expect(head).not.toContain('IBAN');
  });
});
