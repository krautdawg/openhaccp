import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setMailer } from '../src/server/mail/transport.ts';
import { client, reset, setupOrganization, testApp, totpNow } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
let sent: { to: string; subject: string; text: string }[] = [];
beforeEach(async () => {
  await reset(ctx.db);
  sent = [];
  setMailer({ sendMail: async (m: { to: string; subject: string; text: string }) => { sent.push(m); return {}; } } as never);
});
afterEach(() => setMailer(null));

const post = (url: string, payload: object, cookie?: string) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, payload, headers: cookie ? { cookie } : {} });
const login = (password: string) => post('/auth/login', { email: 'erika@example.org', password });
/** Mails go out after the response; wait up to two seconds. */
async function waitForMail(n = 1) {
  for (let i = 0; i < 40 && sent.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  return sent;
}
const audits = async () => (await ctx.db.selectFrom('audit_event').select('action').execute()).map((a) => a.action);

describe('password reset by mail', () => {
  it('answers alike for unknown addresses, mails a single-use link, ends sessions and keeps the second factor', async () => {
    const { cookie, totp } = await setupOrganization(ctx.app);
    const unknown = await post('/auth/password/forgot', { email: 'niemand@example.org' });
    const known = await post('/auth/password/forgot', { email: 'Erika@example.org' });
    expect(known.statusCode).toBe(200);
    expect(known.body).toBe(unknown.body);
    const [mail] = await waitForMail();
    expect(sent).toHaveLength(1);
    expect(mail!.to).toBe('erika@example.org');
    const token = mail!.text.match(/\/passwort-neu#([\w-]+)/)![1]!;
    // Only a hash is stored.
    const row = await ctx.db.selectFrom('app_user').select(['reset_token_hash', 'reset_expires_at']).executeTakeFirstOrThrow();
    expect(row.reset_token_hash).not.toContain(token);
    expect(row.reset_expires_at!.getTime() - Date.now()).toBeGreaterThan(59 * 60_000);

    expect((await post('/auth/password/reset', { token, password: 'kurz' })).json().errors[0].field).toBe('password');
    const done = await post('/auth/password/reset', { token, password: 'ein-ganz-neues-passwort' });
    expect(done.statusCode, done.body).toBe(200);
    expect(done.cookies.find((c) => c.name === 'ov_session')).toBeUndefined();
    expect((await post('/auth/password/reset', { token, password: 'noch-ein-neues-passwort' })).json().type).toMatch(/invalid-reset$/);

    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie } })).statusCode).toBe(401);
    expect((await login('korrekt-pferd-batterie')).statusCode).toBe(401);
    const ticket = await login('ein-ganz-neues-passwort');
    expect(ticket.json().totpRequired).toBe(true);
    expect((await post('/auth/login/totp', { ticket: ticket.json().ticket, code: totpNow(totp.secret, 1) })).statusCode).toBe(200);
    expect(await audits()).toEqual(expect.arrayContaining(['auth.password_reset_requested', 'auth.password_reset']));
  });

  it('voids a sign-in ticket that was issued with the old password', async () => {
    const { totp } = await setupOrganization(ctx.app);
    const old = (await login('korrekt-pferd-batterie')).json().ticket;
    await post('/auth/password/forgot', { email: 'erika@example.org' });
    const token = (await waitForMail())[0]!.text.match(/\/passwort-neu#([\w-]+)/)![1]!;
    expect((await post('/auth/password/reset', { token, password: 'ein-ganz-neues-passwort' })).statusCode).toBe(200);
    const stale = await post('/auth/login/totp', { ticket: old, code: totpNow(totp.secret, 1) });
    expect(stale.statusCode).toBe(401);
    expect(stale.json().type).toMatch(/ticket-expired$/);
    const fresh = (await login('ein-ganz-neues-passwort')).json().ticket;
    expect((await post('/auth/login/totp', { ticket: fresh, code: totpNow(totp.secret, 1) })).statusCode).toBe(200);
  });

  it('refuses an expired link and sends at most one link per five minutes', async () => {
    await setupOrganization(ctx.app);
    await post('/auth/password/forgot', { email: 'erika@example.org' });
    const [mail] = await waitForMail();
    await post('/auth/password/forgot', { email: 'erika@example.org' });
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);
    await ctx.db.updateTable('app_user').set({ reset_expires_at: new Date(Date.now() - 1000) }).execute();
    const token = mail!.text.match(/\/passwort-neu#([\w-]+)/)![1]!;
    expect((await post('/auth/password/reset', { token, password: 'ein-ganz-neues-passwort' })).statusCode).toBe(400);
    expect((await login('korrekt-pferd-batterie')).statusCode).toBe(200);
  });
});

describe('password change', () => {
  it('needs the current password and ends the other sign-ins', async () => {
    const { cookie, totp } = await setupOrganization(ctx.app);
    const ticket = (await login('korrekt-pferd-batterie')).json().ticket;
    const other = await post('/auth/login/totp', { ticket, code: totpNow(totp.secret, 1) });
    const otherCookie = `ov_session=${other.cookies.find((c) => c.name === 'ov_session')!.value}`;
    const me = client(ctx.app, { cookie });

    const wrong = await me.post('/auth/password', { currentPassword: 'falsch', newPassword: 'ein-ganz-neues-passwort' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors[0].field).toBe('currentPassword');
    expect((await me.post('/auth/password', { currentPassword: 'korrekt-pferd-batterie', newPassword: 'kurz' })).body.errors[0].field).toBe('newPassword');

    expect((await me.post('/auth/password', { currentPassword: 'korrekt-pferd-batterie', newPassword: 'ein-ganz-neues-passwort' })).status).toBe(200);
    expect((await me.get('/auth/me')).status).toBe(200);
    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie: otherCookie } })).statusCode).toBe(401);
    expect((await login('ein-ganz-neues-passwort')).json().totpRequired).toBe(true);
    expect(await audits()).toContain('auth.password_changed');
  });
});

describe('first admin without second factor', () => {
  it('puts the second factor first in the set-up steps; creating an access still needs it', async () => {
    const res = await post('/setup', { organizationName: 'TSV Musterstadt 1890 e.V.', name: 'Erika Mustermann', email: 'erika@example.org', password: 'korrekt-pferd-batterie' });
    const admin = client(ctx.app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
    expect((await admin.get('/overview/counts')).body.setup.mfa).toBe(false);
    const roles = (await admin.get('/roles')).body as { id: string }[];
    const create = await admin.post('/users', { name: 'Max', email: 'max@example.org', grants: [{ roleId: roles[0]!.id, scopeGroupIds: null }] });
    expect(create.status).toBe(403);
    expect(create.body.type).toMatch(/totp-required$/);
  });
});
