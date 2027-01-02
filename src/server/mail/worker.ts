import { timingSafeEqual } from 'node:crypto';
import { baseUrlOf } from '../tenant.ts';
import { config } from '../config.ts';
import { sql } from 'kysely';
import { customPlaceholders, fill, type PlaceholderValues } from '../../shared/mail.ts';
import { blindIndex } from '../crypto.ts';
import type { Db } from '../db.ts';
import { letterHtml } from './frame.ts';
import { mailer, senderOf } from './transport.ts';
import { APP_BASE } from '../../shared/appBase.ts';

export const unsubscribeToken = (deliveryId: string) => `${deliveryId}.${blindIndex(`unsubscribe:${deliveryId}`).slice(0, 32)}`;
export function deliveryFromToken(token: string) {
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const want = Buffer.from(unsubscribeToken(id));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}
export const emailHash = (email: string) => blindIndex(`email:${email.trim().toLowerCase()}`);

const MAX_ATTEMPTS = 3;
type SmtpError = { responseCode?: number; code?: string; command?: string; rejected?: unknown[] };
/** Only a 5xx answer to the recipient itself (RCPT TO) means the mailbox is dead. */
const isBounce = (err: unknown) => {
  const e = err as SmtpError;
  return e.code === 'EENVELOPE' && (e.responseCode ?? 0) >= 500 && (e.rejected?.length ?? 0) > 0;
};
/** Login, connection or sender refusals are the organisation's setup, not the person's address: pause the queue. */
const isSetupError = (err: unknown) => {
  const e = err as SmtpError;
  return ['EAUTH', 'ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS'].includes(e.code ?? '') || (e.code === 'EENVELOPE' && ((e.responseCode ?? 0) >= 500 || e.command === 'API') && !e.rejected?.length); // API: nodemailer itself refused the sender
};

/**
 * Sends due deliveries, oldest first, within the organisation's per-minute rate (counted in the database, so it holds
 * across instances). Rows are claimed with SKIP LOCKED and `claimed_at`; a claim older than 10 minutes counts as
 * crashed and is retried. Delivery is at-least-once: a crash between SMTP accept and the status update resends.
 */
export async function processQueue(db: Db, opts: { baseUrl?: string; limit?: number } = {}) {
  // Each organisation with its own rate and pause switch (several under managed hosting).
  const orgs = await db.selectFrom('organization').select(['id', 'mail_per_minute', 'hostname']).where('mail_paused_reason', 'is', null).orderBy('created_at').execute();
  let sent = 0;
  for (const org of orgs) sent += await processOrg(db, org, { ...opts, baseUrl: config.multiTenant ? baseUrlOf(org) : opts.baseUrl });
  return sent;
}

async function processOrg(db: Db, org: { id: string; mail_per_minute: number }, opts: { baseUrl?: string; limit?: number }) {
  const claimed = await db.transaction().execute(async (tx) => {
    // The budget is counted under the organisation's row lock, including claims still in flight, so several instances
    // together stay within the per-minute rate (Codex review of #7).
    await tx.selectFrom('organization').select('id').where('id', '=', org.id).forUpdate().execute();
    const used = await tx.selectFrom('delivery').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', org.id)
      .where((eb) => eb.or([eb.and([eb('status', '=', 'sent'), eb('sent_at', '>', sql<Date>`now() - interval '1 minute'`)]), eb.and([eb('status', '=', 'sending'), eb('claimed_at', '>', sql<Date>`now() - interval '1 minute'`)])]))
      .executeTakeFirstOrThrow();
    const perMinute = config.multiTenant ? Math.min(org.mail_per_minute, config.mailPerMinuteMax) : org.mail_per_minute;
    const budget = Math.min(opts.limit ?? 30, perMinute - used.n);
    if (budget <= 0) return [];
    // Rows that crashed past their last attempt are given up instead of retried forever.
    await tx.updateTable('delivery').set({ status: 'failed', error: 'Versand abgebrochen (zu viele Versuche).' }).where('status', '=', 'sending').where('attempts', '>=', MAX_ATTEMPTS).where('claimed_at', '<', sql<Date>`now() - interval '10 minutes'`).execute();
    const rows = await sql<{ id: string }>`
      select d.id from delivery d
      where d.organization_id = ${org.id}
        and ((d.status = 'queued' and d.next_attempt_at <= now())
         or (d.status = 'sending' and d.claimed_at < now() - interval '10 minutes'))
      order by d.next_attempt_at
      limit ${budget}
      for update skip locked`.execute(tx);
    if (rows.rows.length === 0) return [];
    await tx.updateTable('delivery').set((eb) => ({ status: 'sending', claimed_at: new Date(), attempts: eb('attempts', '+', 1) })).where('id', 'in', rows.rows.map((r) => r.id)).execute();
    return rows.rows.map((r) => r.id);
  });

  for (const id of claimed) {
    try {
      await sendOne(db, id, opts.baseUrl);
    } catch (err) {
      // Anything unexpected before the SMTP call (database, PDF): back off and retry instead of leaving the row hanging.
      await db.updateTable('delivery').set({ status: 'queued', error: String((err as Error).message).slice(0, 300), next_attempt_at: sql<Date>`now() + interval '5 minutes'` }).where('id', '=', id).where('status', '=', 'sending').execute();
    }
  }
  return claimed.length;
}

async function sendOne(db: Db, id: string, baseUrl: string | undefined) {
  const d = await db
    .selectFrom('delivery')
    .innerJoin('message', 'message.id', 'delivery.message_id')
    .innerJoin('organization', 'organization.id', 'delivery.organization_id')
    .innerJoin('person', 'person.id', 'delivery.person_id')
    .select([
      'delivery.id', 'delivery.email', 'delivery.attempts', 'delivery.organization_id', 'delivery.message_id',
      'message.subject', 'message.body', 'message.category',
      'organization.name as org_name', 'organization.mail_from_name', 'organization.mail_from_address', 'organization.mail_reply_to',
      'person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.custom', 'person.email as current_email',
    ])
    .where('delivery.id', '=', id)
    .executeTakeFirstOrThrow();
  const done = async (set: { status: 'sent' | 'failed' | 'bounced' | 'skipped' | 'queued'; error: string | null; sent_at?: Date; provider_id?: string | null; next_attempt_at?: unknown }) => {
    await db.updateTable('delivery').set(set as never).where('id', '=', id).execute();
    await finishMessage(db, d.message_id);
  };

  // Things change while a long queue drains: re-check suppression and the address right before sending.
  const reasons: ('bounce' | 'manual' | 'unsubscribe')[] = d.category === 'newsletter' ? ['bounce', 'manual', 'unsubscribe'] : ['bounce', 'manual'];
  const blocked = await db.selectFrom('suppression').select('reason').where('organization_id', '=', d.organization_id).where('email_hash', '=', emailHash(d.email)).where('reason', 'in', reasons).executeTakeFirst();
  if (blocked) return done({ status: 'skipped', error: blocked.reason === 'unsubscribe' ? 'inzwischen abgemeldet' : 'Adresse inzwischen gesperrt' });
  // The address was taken when the mail was queued. If the record was corrected since, the old address may belong to
  // someone else: skip (never redirect an approved mailing silently); a new send goes to the current address.
  const norm = (a: string | null) => (a ?? '').trim().toLowerCase();
  if (norm(d.current_email) !== norm(d.email)) return done({ status: 'skipped', error: 'Adresse inzwischen geändert' });

  const values: PlaceholderValues = {
    vorname: d.first_name ?? d.company_name ?? '',
    nachname: d.last_name ?? '',
    name: d.kind === 'organisation' ? (d.company_name ?? '') : [d.first_name, d.last_name].filter(Boolean).join(' '),
    organisation: d.org_name,
    ...customPlaceholders(await db.selectFrom('custom_field').select(['id', 'key', 'type', 'sensitive']).where('organization_id', '=', d.organization_id).where('archived_at', 'is', null).execute(), d.custom),
  };
  const subject = fill(d.subject, values);
  const letter = fill(d.body, values);
  const unsubscribe = d.category === 'newsletter' && baseUrl ? `${baseUrl}${APP_BASE}/abmelden#${unsubscribeToken(d.id)}` : null;
  const text = unsubscribe ? `${letter}\n\n--\nDu möchtest diese Rundschreiben nicht mehr bekommen? Abmelden: ${unsubscribe}` : letter;
  const sender = senderOf({ name: d.org_name, mail_from_name: d.mail_from_name, mail_from_address: d.mail_from_address, mail_reply_to: d.mail_reply_to });

  let info: { messageId?: string };
  try {
    info = await mailer().sendMail({
      from: { name: sender.name, address: sender.address },
      replyTo: sender.replyTo ?? undefined,
      to: d.email,
      subject,
      text,
      html: letterHtml({ lang: 'de', subject, text: letter, base: (baseUrl ?? config.publicUrl) + APP_BASE, organisation: d.org_name, footer: unsubscribe ? [{ label: 'Rundschreiben abbestellen', url: unsubscribe }] : undefined }),
      headers: unsubscribe ? { 'List-Unsubscribe': `<${baseUrl}/api/v1/unsubscribe/${unsubscribeToken(d.id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined,
    });
  } catch (err) {
    const message = String((err as Error).message).slice(0, 500);
    if (isBounce(err)) {
      await db.insertInto('suppression').values({ organization_id: d.organization_id, email_hash: emailHash(d.email), reason: 'bounce' }).onConflict((oc) => oc.doNothing()).execute();
      return done({ status: 'bounced', error: message });
    }
    if (isSetupError(err)) {
      // This attempt does not count; every send waits until an admin fixes the setup and resumes.
      await db.updateTable('delivery').set({ status: 'queued', error: message, attempts: sql<number>`attempts - 1` }).where('id', '=', id).execute();
      await db.updateTable('organization').set({ mail_paused_reason: message }).where('id', '=', d.organization_id).execute();
      return;
    }
    // Backoff 2, 4, 8 … minutes: greylisting and "421 slow down" need time, not speed.
    return done({ status: d.attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', error: message, next_attempt_at: sql<Date>`now() + make_interval(mins => ${2 ** d.attempts})` });
  }
  // Sent: a failure from here on must not make the row look unsent, so only log it.
  await done({ status: 'sent', sent_at: new Date(), provider_id: info.messageId ?? null, error: null }).catch((err: unknown) => console.error('delivery status update failed after send', id, err));
}

async function finishMessage(db: Db, messageId: string) {
  await sql`update message set status = 'sent', finished_at = now()
    where id = ${messageId} and status = 'sending'
      and not exists (select 1 from delivery where message_id = ${messageId} and status in ('queued', 'sending'))`.execute(db);
}

/** Background loop every 5 seconds; the per-minute budget is enforced inside processQueue. */
export function startMailWorker(db: Db, baseUrl: string, log: (err: unknown) => void) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processQueue(db, { baseUrl });
    } catch (err) {
      log(err);
    } finally {
      running = false;
    }
  };
  return setInterval(() => void tick(), 5_000).unref();
}
