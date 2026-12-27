import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/server/db.ts';
import { addDays, ensureDue, localDay, zonedInstant } from '../../src/server/haccp/due.ts';
import { pruneNotifyAndSync } from '../../src/server/haccp/prune.ts';
import { setMailer } from '../../src/server/mail/transport.ts';
import { runNotifications, sendNotifications } from '../../src/server/notify/index.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));
afterEach(() => setMailer(null));

const TZ = 'Europe/Berlin';
type K = Awaited<ReturnType<typeof haccpOrg>>;

const rows = (db: Db, kind: string) =>
  db.selectFrom('notification').innerJoin('app_user', 'app_user.id', 'notification.user_id').select(['notification.id', 'app_user.email', 'notification.subject', 'notification.body', 'notification.status', 'notification.attempts', 'notification.next_attempt_at', 'notification.dedupe_key']).where('kind', '=', kind as never).orderBy('app_user.email').execute();
const emails = async (db: Db, kind: string) => (await rows(db, kind)).map((r) => r.email);

async function deviation(k: K) {
  const res = await k.as('staff').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 9.1 }, correctiveAction: { text: 'Ware umgelagert' } });
  expect(res.status).toBe(201);
  return (await ctx.db.selectFrom('deviation').select('id').where('entry_id', '=', res.body.id).executeTakeFirstOrThrow()).id;
}

function captureMail() {
  const sent: { to: string; subject: string; text: string; html: string }[] = [];
  setMailer({ sendMail: async (m: { to: string; subject: string; text: string; html: string }) => { sent.push(m); return {}; } } as never);
  return sent;
}

describe('triggers', () => {
  it('a deviation alerts kitchen lead and owner once, with initials only', async () => {
    const k = await haccpOrg(ctx);
    await deviation(k);
    await runNotifications(ctx.db);
    await runNotifications(ctx.db);
    const list = await rows(ctx.db, 'deviation_alert');
    expect(list.map((r) => r.email)).toEqual(['erika@example.org', 'lead@example.org']);
    expect(list[0]!.body).toContain('9,1 °C');
    expect(list[0]!.body).toContain('Ware umgelagert');
    expect(list[0]!.body).toContain('SK');
    expect(list[0]!.body).not.toContain('Sami');
  });

  it('bundles open dues of one site and window end into one reminder', async () => {
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    await ensureDue(ctx.db, k.org, today);
    const end = zonedInstant(addDays(today, 1), '00:00', TZ);
    await runNotifications(ctx.db, new Date(end.getTime() - 40 * 60_000));
    expect(await emails(ctx.db, 'due_reminder')).toEqual([]);
    await runNotifications(ctx.db, new Date(end.getTime() - 10 * 60_000));
    const list = await rows(ctx.db, 'due_reminder');
    expect(list.map((r) => r.email)).toEqual(['erika@example.org', 'lead@example.org']);
    expect(list[0]!.subject).toContain('2 Kontrollen');
    expect(list[0]!.body).toContain('Kühlschrank 1');
    expect(list[0]!.body).toContain('Fleischkühlung');
    void k;
  });

  it('sends the daily report once after its time, naming a missed due and an open deviation', async () => {
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    await ensureDue(ctx.db, k.org, today);
    await ctx.db.updateTable('check_due').set({ status: 'missed' }).where('organization_id', '=', k.org).where('equipment_id', '=', k.equipment.mince).where('due_on', '=', today).execute();
    await deviation(k);
    await runNotifications(ctx.db, zonedInstant(today, '20:55', TZ));
    expect(await emails(ctx.db, 'daily_report')).toEqual([]);
    await runNotifications(ctx.db, zonedInstant(today, '21:05', TZ));
    await runNotifications(ctx.db, zonedInstant(today, '22:05', TZ));
    const list = await rows(ctx.db, 'daily_report');
    expect(list.map((r) => r.email)).toEqual(['erika@example.org', 'lead@example.org']);
    expect(list[0]!.body).toContain('Versäumt: 1');
    expect(list[0]!.body).toContain('versäumt: Fleischkühlung – Kühltemperatur');
    expect(list[0]!.body).toContain('Kühlschrank 1: 9,1 °C über');
    expect(list[0]!.body).toContain('/protokoll');
  });

  it('skips the report on a closed day with nothing open or new', async () => {
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    await ctx.db.insertInto('closed_day').values({ organization_id: k.org, kind: 'dates', date_from: today, date_to: today, reason: 'Ruhetag' }).execute();
    await runNotifications(ctx.db, zonedInstant(today, '21:30', TZ));
    expect(await emails(ctx.db, 'daily_report')).toEqual([]);
    await deviation(k);
    await runNotifications(ctx.db, zonedInstant(today, '21:35', TZ));
    expect(await emails(ctx.db, 'daily_report')).toHaveLength(2);
  });

  it('escalates an open deviation in two stages, and never a closed one', async () => {
    const k = await haccpOrg(ctx);
    const open = await deviation(k);
    const closed = await deviation(k);
    expect((await k.as('lead').post(`/deviations/${closed}/close`, { note: 'Regler getauscht, wieder 4 °C' })).status).toBe(200);
    const h = (n: number) => new Date(Date.now() + n * 3_600_000);
    await runNotifications(ctx.db, h(20));
    expect(await emails(ctx.db, 'escalation')).toEqual([]);
    await runNotifications(ctx.db, h(24.1));
    expect((await rows(ctx.db, 'escalation')).map((r) => [r.email, r.dedupe_key])).toEqual([['erika@example.org', `esc1:${open}`], ['lead@example.org', `esc1:${open}`]]);
    await runNotifications(ctx.db, h(48.1));
    expect((await rows(ctx.db, 'escalation')).filter((r) => r.dedupe_key.startsWith('esc2')).map((r) => r.email)).toEqual(['erika@example.org']);
  });

  it('escalates an overdue finding the day after its deadline, stage 2 after escalation_hours', async () => {
    const k = await haccpOrg(ctx);
    const entry = await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } });
    const site = (await ctx.db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', k.org).executeTakeFirstOrThrow()).default_site_id!;
    const today = localDay(new Date(), TZ);
    await ctx.db.insertInto('finding').values({ organization_id: k.org, entry_id: entry.entry.id, field_key: 'x', title: 'Fliegengitter defekt', site_id: site, due_on: today }).execute();
    await runNotifications(ctx.db, zonedInstant(today, '20:00', TZ));
    expect(await emails(ctx.db, 'escalation')).toEqual([]);
    await runNotifications(ctx.db, zonedInstant(addDays(today, 1), '08:00', TZ));
    expect(await emails(ctx.db, 'escalation')).toEqual(['erika@example.org', 'lead@example.org']);
    await runNotifications(ctx.db, zonedInstant(addDays(today, 2), '01:00', TZ));
    expect((await rows(ctx.db, 'escalation')).filter((r) => r.dedupe_key.startsWith('esc2')).map((r) => r.email)).toEqual(['erika@example.org']);
  });

  it('reminds of a document 30 days before and on the expiry day', async () => {
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    const up = await k.as('owner').post('/folders', { name: 'Schädlingsbekämpfung' });
    const file = await ctx.db.insertInto('file').values({ organization_id: k.org, folder_id: up.body.id, sha256: 'a'.repeat(64), size_bytes: 1, mime_type: 'application/pdf', name: 'Prüfbericht.pdf', valid_until: addDays(today, 30) }).returning('id').executeTakeFirstOrThrow();
    await runNotifications(ctx.db, zonedInstant(today, '21:10', TZ));
    const list = await rows(ctx.db, 'document_expiry');
    expect(list.map((r) => [r.email, r.dedupe_key])).toEqual([['erika@example.org', `doc30:${file.id}`], ['lead@example.org', `doc30:${file.id}`]]);
    expect((await rows(ctx.db, 'daily_report'))[0]!.body).toContain('Prüfbericht.pdf');
  });
});

describe('preferences', () => {
  it('defaults follow the role; staff may opt in; a station gets 403', async () => {
    const k = await haccpOrg(ctx);
    const owner = (await k.as('owner').get('/notify/prefs')).body;
    expect(owner.email).toBe('erika@example.org');
    expect(owner.kinds.every((x: { enabled: boolean }) => x.enabled)).toBe(true);
    const staff = (await k.as('staff').get('/notify/prefs')).body;
    expect(staff.kinds.find((x: { kind: string }) => x.kind === 'deviation_alert')).toEqual({ kind: 'deviation_alert', enabled: false, default: false });
    expect((await k.as('station').get('/notify/prefs')).status).toBe(403);
    expect((await k.as('station').put('/notify/prefs', { kinds: [{ kind: 'daily_report', enabled: true }] })).status).toBe(403);

    const set = await k.as('staff').put('/notify/prefs', { kinds: [{ kind: 'deviation_alert', enabled: true }] });
    expect(set.body.kinds.find((x: { kind: string }) => x.kind === 'deviation_alert').enabled).toBe(true);
    await deviation(k);
    await runNotifications(ctx.db);
    expect(await emails(ctx.db, 'deviation_alert')).toEqual(['erika@example.org', 'lead@example.org', 'staff@example.org']);
    expect((await emails(ctx.db, 'deviation_alert')).includes('station@example.org')).toBe(false);
    const ev = await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'notification_pref.updated').execute();
    expect(ev).toHaveLength(1);
  });

  it('the unsubscribe link turns off only that kind for that account', async () => {
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    await deviation(k);
    await runNotifications(ctx.db, zonedInstant(today, '21:10', TZ));
    const sent = captureMail();
    // Rows are due from the database's now(), which is later than 21:10 in an evening run.
    await sendNotifications(ctx.db, new Date(Math.max(Date.now() + 1000, zonedInstant(today, '21:10', TZ).getTime())));
    const report = sent.find((m) => m.to === 'lead@example.org' && m.subject.startsWith('Tagesbericht'))!;
    expect(report.html).toContain('<h1');
    expect(sent.find((m) => m.subject.startsWith('Abweichung'))!.html).toContain('Diese E-Mails abbestellen</a>');
    const token = /abmelden\?t=([\w.-]+)/.exec(report.text)![1]!;
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/notify/unsubscribe', payload: { token: token + 'x' } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/notify/unsubscribe', payload: { token } })).statusCode).toBe(204);
    const prefs = (await k.as('lead').get('/notify/prefs')).body.kinds as { kind: string; enabled: boolean }[];
    expect(prefs.find((p) => p.kind === 'daily_report')!.enabled).toBe(false);
    expect(prefs.find((p) => p.kind === 'deviation_alert')!.enabled).toBe(true);
    const ev = await ctx.db.selectFrom('audit_event').select('actor_label').where('action', '=', 'notification_pref.updated').executeTakeFirstOrThrow();
    expect(ev.actor_label).toBe('Abmeldelink');
    await runNotifications(ctx.db, zonedInstant(addDays(today, 1), '21:10', TZ));
    expect((await rows(ctx.db, 'daily_report')).filter((r) => r.email === 'lead@example.org')).toHaveLength(1);
  });

  it('organisation settings need plan:write and If-Match; the outbox hides bodies', async () => {
    const k = await haccpOrg(ctx);
    const get = await k.as('staff').get('/notify/settings');
    expect(get.body).toMatchObject({ dailyReportTime: '21:00', reminderMinutes: 30, escalationHours: 24, mailPaused: false });
    expect((await k.as('staff').patch('/notify/settings', { reminderMinutes: 0 })).status).toBe(403);
    const stale = await ctx.app.inject({ method: 'PATCH', url: '/api/v1/notify/settings', headers: { cookie: k.cookies.lead, 'if-match': '"x"' }, payload: { reminderMinutes: 0 } });
    expect(stale.statusCode).toBe(412);
    const ok = await ctx.app.inject({ method: 'PATCH', url: '/api/v1/notify/settings', headers: { cookie: k.cookies.lead, 'if-match': `"${get.body.version}"` }, payload: { dailyReportTime: '07:00', reminderMinutes: 0 } });
    expect(ok.json()).toMatchObject({ dailyReportTime: '07:00', reminderMinutes: 0 });
    await deviation(k);
    await runNotifications(ctx.db);
    const box = await k.as('owner').get('/notify/outbox');
    // after the daily-report hour a daily report may come first, so look the alert up by kind
    const alert = box.body.find((r: { kind: string }) => r.kind === 'deviation_alert');
    expect(alert).toMatchObject({ kind: 'deviation_alert', status: 'queued' });
    expect(alert.body).toBeUndefined();
    for (const r of box.body) expect(r.body).toBeUndefined();
    expect((await k.as('staff').get('/notify/outbox')).status).toBe(403);
  });

  it('sends a test mail at once, at most three per hour', async () => {
    const k = await haccpOrg(ctx);
    const sent = captureMail();
    for (let i = 0; i < 3; i++) expect((await k.as('staff').post('/notify/test')).status).toBe(202);
    expect(sent[0]).toMatchObject({ to: 'staff@example.org' });
    expect((await k.as('staff').post('/notify/test')).status).toBe(429);
  });
});

describe('outbox', () => {
  /** Only the deviation alerts, also in a run after the hour of the daily report. */
  const alertsOnly = async () => {
    await runNotifications(ctx.db);
    await ctx.db.deleteFrom('notification').where('kind', '<>', 'deviation_alert').execute();
  };

  it('retries after 5, 15 and 60 minutes, then fails; a paused organisation waits', async () => {
    const k = await haccpOrg(ctx);
    await deviation(k);
    await alertsOnly();
    await ctx.db.deleteFrom('notification').where('user_id', '=', k.users.owner).execute();
    setMailer({ sendMail: async () => { throw Object.assign(new Error('421 try later'), { responseCode: 421 }); } } as never);
    let t = new Date();
    for (const wait of [5, 15, 60]) {
      await sendNotifications(ctx.db, t);
      const [r] = await rows(ctx.db, 'deviation_alert');
      expect(r).toMatchObject({ status: 'queued' });
      expect(r!.next_attempt_at.getTime() - t.getTime()).toBe(wait * 60_000);
      t = r!.next_attempt_at;
    }
    await sendNotifications(ctx.db, t);
    expect((await rows(ctx.db, 'deviation_alert'))[0]).toMatchObject({ status: 'failed', attempts: 4 });

    await ctx.db.updateTable('notification').set({ status: 'queued', attempts: 0, next_attempt_at: new Date() }).execute();
    await ctx.db.updateTable('organization').set({ mail_paused_reason: 'SMTP-Anmeldung falsch' }).execute();
    const sent = captureMail();
    await sendNotifications(ctx.db, new Date(Date.now() + 1000));
    expect(sent).toHaveLength(0);
    expect((await rows(ctx.db, 'deviation_alert'))[0]!.status).toBe('queued');
    await ctx.db.updateTable('organization').set({ mail_paused_reason: null }).execute();
    await sendNotifications(ctx.db, new Date(Date.now() + 1000));
    expect(sent).toHaveLength(1);
    expect((await rows(ctx.db, 'deviation_alert'))[0]!.status).toBe('sent');
  });

  it('skips a row whose recipient lost the right, and prunes after 90 days', async () => {
    const k = await haccpOrg(ctx);
    await deviation(k);
    await alertsOnly();
    await ctx.db.updateTable('app_user').set({ status: 'disabled' }).where('id', '=', k.users.lead).execute();
    captureMail();
    await sendNotifications(ctx.db, new Date(Date.now() + 1000));
    expect((await rows(ctx.db, 'deviation_alert')).map((r) => [r.email, r.status])).toEqual([['erika@example.org', 'sent'], ['lead@example.org', 'skipped']]);
    await ctx.db.updateTable('notification').set({ created_at: new Date(Date.now() - 91 * 86_400_000) }).where('user_id', '=', k.users.lead).execute();
    expect((await pruneNotifyAndSync(ctx.db)).notifications).toBe(1);
    expect(await emails(ctx.db, 'deviation_alert')).toEqual(['erika@example.org']);
  });
});
