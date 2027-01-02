import nodemailer from 'nodemailer';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { processQueue } from '../src/server/mail/worker.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:18125';

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  setMailer(null);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  adminCookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

const person = async (lastName: string, email: string | null) => (await admin.post('/persons', { firstName: 'Eva', lastName, email })).body.id as string;
const inbox = async (to: string) => (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()).messages as { ID: string; Subject: string; Attachments: number }[];

describe('messages', () => {
  it('excludes persons without address or archived, fills placeholders and logs deliveries', async () => {
    await person('Post', 'eva.post@example.org');
    await person('Ohne', null);
    const gone = await person('Weg', 'weg@example.org');
    await admin.post(`/persons/${gone}/archive`, {});
    const r = (await admin.post('/messages/recipients', { filter: { mode: 'all' } })).body;
    expect(r.recipients.map((x: { email: string }) => x.email)).toEqual(['eva.post@example.org']);
    expect(r.excluded.map((x: { reason: string }) => x.reason)).toEqual(['keine E-Mail-Adresse']);
    const picked = (await admin.post('/messages/recipients', { filter: { mode: 'persons', personIds: [gone] } })).body;
    expect(picked.excluded.map((x: { reason: string }) => x.reason)).toEqual(['archiviert']);

    const sent = await admin.post('/messages', { subject: 'Hallo {{vorname}}', body: 'Liebe {{vorname}} {{nachname}},\n\nbis Samstag!\n{{organisation}}', filter: { mode: 'all' } });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(await processQueue(ctx.db)).toBe(1);
    const mails = await inbox('eva.post@example.org');
    expect(mails[0]!.Subject).toBe('Hallo Eva');
    const text = String((await (await fetch(`${MAILPIT}/api/v1/message/${mails[0]!.ID}`)).json()).Text);
    expect(text).toContain('Musterorganisation Lindenhof');
    const detail = (await admin.get(`/messages/${sent.body.id}`)).body;
    expect(detail).toMatchObject({ status: 'sent', counts: { total: 1, sent: 1 } });
    const events = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'message.sent').executeTakeFirstOrThrow();
    expect(JSON.stringify(events.diff)).not.toContain('example.org');
    // The person's mail history.
    const pid = r.recipients[0].personId;
    expect((await admin.get(`/persons/${pid}/deliveries`)).body).toHaveLength(1);
  });

  it('newsletters carry an unsubscribe link that stops newsletters but not notices', async () => {
    await person('Abo', 'abo@example.org');
    await admin.post('/messages', { subject: 'Rundschreiben', body: 'Neuigkeiten', category: 'newsletter', filter: { mode: 'all' } });
    await processQueue(ctx.db, { baseUrl: 'https://app.example' });
    const msg = await (await fetch(`${MAILPIT}/api/v1/message/${(await inbox('abo@example.org'))[0]!.ID}`)).json();
    const token = String(msg.Text).match(/abmelden#([^\s]+)/)![1]!;
    expect(msg.HTML).toContain(`href="https://app.example/app/abmelden#${token}"`);
    expect(msg.Text).not.toContain('List-Unsubscribe'); // header, not body
    const oneClick = await ctx.app.inject({ method: 'POST', url: `/api/v1/unsubscribe/${token}`, headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://mail.example' }, payload: 'List-Unsubscribe=One-Click' });
    expect(oneClick.statusCode, oneClick.body).toBe(200);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/unsubscribe', payload: { token } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/unsubscribe', payload: { token: token.slice(0, -2) + 'xx' } })).statusCode).toBe(400);
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' }, category: 'newsletter' })).body.recipients).toHaveLength(0);
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' }, category: 'notice' })).body.recipients).toHaveLength(1);
  });

  it('marks hard bounces and suppresses the address; retries temporary failures; pauses on setup errors', async () => {
    await person('Bounce', 'nobody@example.org');
    let calls = 0;
    setMailer({ sendMail: async () => { calls++; throw Object.assign(new Error('550 mailbox unavailable'), { responseCode: 550, code: 'EENVELOPE', rejected: ['nobody@example.org'] }); } } as never);
    const m = await admin.post('/messages', { subject: 'X', body: 'Y', filter: { mode: 'all' } });
    await processQueue(ctx.db);
    expect((await admin.get(`/messages/${m.body.id}`)).body.deliveries[0].status).toBe('bounced');
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' } })).body.excluded[0].reason).toContain('gesperrt');
    expect(calls).toBe(1);

    const temp = await person('Temp', 'temp@example.org');
    setMailer({ sendMail: async () => { throw Object.assign(new Error('421 try later'), { responseCode: 421 }); } } as never);
    const t = await admin.post('/messages', { subject: 'X', body: 'Y', filter: { mode: 'persons', personIds: [temp] } });
    await processQueue(ctx.db);
    expect((await admin.get(`/messages/${t.body.id}`)).body.deliveries[0].status).toBe('queued');
    expect(await processQueue(ctx.db)).toBe(0); // backoff: not due yet

    // A wrong SMTP password pauses the queue instead of blocking every address.
    await ctx.db.updateTable('delivery').set({ next_attempt_at: new Date(0) }).execute();
    setMailer({ sendMail: async () => { throw Object.assign(new Error('535 auth failed'), { responseCode: 535, code: 'EAUTH' }); } } as never);
    await processQueue(ctx.db);
    expect((await admin.get('/organization')).body.mailPausedReason).toContain('535');
    expect((await admin.get(`/messages/${t.body.id}`)).body.deliveries[0].status).toBe('queued');
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' } })).body.recipients).toHaveLength(1);
    expect(await processQueue(ctx.db)).toBe(0);
    await admin.post('/mail/resume', {});
    expect((await admin.get('/organization')).body.mailPausedReason).toBeNull();

    // So does a sender that nodemailer refuses before it asks any server.
    await ctx.db.updateTable('delivery').set({ next_attempt_at: new Date(0) }).execute();
    const real = nodemailer.createTransport({ jsonTransport: true });
    setMailer({ sendMail: (m: object) => real.sendMail({ ...m, from: 'kein Absender' }) } as never);
    await processQueue(ctx.db);
    expect((await admin.get('/organization')).body.mailPausedReason).toContain('Invalid sender');
    expect((await admin.get(`/messages/${t.body.id}`)).body.deliveries[0].status).toBe('queued');
    await admin.post('/mail/resume', {});
  });

  it('mails invitations to new users with edited system texts, and lets admins block and unblock addresses', async () => {
    const roles = (await admin.get('/roles')).body;
    const res = await admin.post('/users', { name: 'Kai Kurz', email: 'kai@example.org', grants: [{ roleId: roles[1].id }] });
    expect(res.body.mailed).toBe(true);
    expect((await inbox('kai@example.org'))[0]!.Subject).toContain('Dein Zugang');

    expect((await admin.put('/mail-templates/invitation', { name: 'Zugang', subject: 'Willkommen bei {{organisation}}', body: 'Hallo {{name}}: {{link}}' })).status).toBe(200);
    await admin.post('/users', { name: 'Lea Lang', email: 'lea@example.org', grants: [{ roleId: roles[1].id }] });
    const mail = (await inbox('lea@example.org'))[0]!;
    expect(mail.Subject).toBe('Willkommen bei Musterorganisation Lindenhof');
    expect(String((await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}`)).json()).Text)).toMatch(/Hallo Lea Lang: http\S+einladung/);
    const list = (await admin.get('/mail-templates')).body as { id: string; custom: boolean }[];
    expect(list.find((t) => t.id === 'invitation')!.custom).toBe(true);
    expect((await admin.del('/mail-templates/invitation')).status).toBe(204);

    const p = await person('Block', 'block@example.org');
    const m = await admin.post('/messages', { subject: 'X', body: 'Y', filter: { mode: 'persons', personIds: [p] } });
    const del = (await admin.get(`/messages/${m.body.id}`)).body.deliveries[0];
    expect((await admin.post(`/deliveries/${del.id}/bounce`, {})).status).toBe(200);
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' } })).body.recipients).toHaveLength(0);
    expect((await admin.post('/mail/unblock', { email: 'BLOCK@example.org' })).body.removed).toBe(true);
    expect((await admin.post('/messages/recipients', { filter: { mode: 'all' } })).body.recipients).toHaveLength(1);
  });

  it('sends no mail to an address corrected after queueing', async () => {
    const p = await person('Doppelt', 'doppelt@example.org');
    await admin.post('/messages', { subject: 'X', body: 'Y', filter: { mode: 'persons', personIds: [p] } });
    await admin.patch(`/persons/${p}`, { email: 'richtig@example.org' });
    await processQueue(ctx.db);
    expect(await inbox('doppelt@example.org')).toHaveLength(0);
    const del = await ctx.db.selectFrom('delivery').select(['status', 'error']).where('person_id', '=', p).executeTakeFirstOrThrow();
    expect(del).toMatchObject({ status: 'skipped', error: 'Adresse inzwischen geändert' });
  });
});
