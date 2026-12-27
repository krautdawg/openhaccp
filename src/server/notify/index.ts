import { timingSafeEqual } from 'node:crypto';
import { sql } from 'kysely';
import { BRAND } from '../../shared/brand.ts';
import { formatDate, initialsOf } from '../../shared/haccp/format.ts';
import type { UiLang } from '../../shared/lang.ts';
import { formatTempIn, labelIn, textsIn } from '../haccp-export/lang.ts';
import { STAFF_RECORD_KIND, type NotificationKindKey } from '../../shared/haccp/labels.ts';
import { reportHtml } from './reportHtml.ts';

import { blindIndex } from '../crypto.ts';
import type { Db } from '../db.ts';
import { addDays, isClosed, loadClosedDays, localDay, zonedInstant } from '../haccp/due.ts';
import { kindStates } from '../haccp/staffDue.ts';
import { mailHtml, type Frame } from '../mail/frame.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { can, isStation, type Actor, type Grant, type Module } from '../policy.ts';
import { appUrlOf } from '../tenant.ts';
import { checkSilentSources } from '../sensors/index.ts';

/**
 * E-mail notifications (design.md of haccp-wave-2, §7): the five-minute loop collects the triggers into the
 * `notification` outbox (one row per account, kind and dedupe key), then `sendNotifications` sends it. Bodies name
 * people only by initials.
 */

// ---------- Recipients ----------

export interface Recipient {
  id: string;
  email: string;
  name: string;
  /** The account's interface language; German when none is stored. */
  lang: UiLang;
  grants: Grant[];
  prefs: Map<string, boolean>;
}

const moduleOf = (kind: NotificationKindKey): Module => (kind === 'document_expiry' ? 'documents' : 'deviations');
const allows = (grants: Grant[], module: Module, need: 'read' | 'write') => can({ grants } as Actor, module, need);
/** On without a preference row: write access to the kind's module (design.md §7). */
export const kindDefault = (grants: Grant[], kind: NotificationKindKey) => allows(grants, moduleOf(kind), 'write');
/** Who may receive a kind at all: read access to what the mail describes. */
export const kindAllowed = (grants: Grant[], kind: NotificationKindKey) => allows(grants, moduleOf(kind), 'read');
export const wants = (r: Recipient, kind: NotificationKindKey) => kindAllowed(r.grants, kind) && (r.prefs.get(kind) ?? kindDefault(r.grants, kind));

/** Active accounts with an e-mail address and at least one role, not pure station accounts, not pending invitations. */
export async function recipients(db: Db, org: string): Promise<Recipient[]> {
  const users = await db
    .selectFrom('app_user')
    .select(['id', 'email', 'name', 'ui_language'])
    .where('organization_id', '=', org)
    .where('status', '=', 'active')
    .where((w) => w.or([w('password_hash', 'is not', null), w('invite_token_hash', 'is', null)]))
    .execute();
  const grants = await db
    .selectFrom('role_grant')
    .innerJoin('role', 'role.id', 'role_grant.role_id')
    .select(['role_grant.user_id', 'role.id', 'role.name', 'role.builtin_key', 'role.permissions', 'role.restricted_fields'])
    .where('role_grant.organization_id', '=', org)
    .execute();
  const prefs = await db.selectFrom('notification_pref').select(['user_id', 'kind', 'enabled']).where('organization_id', '=', org).execute();
  return users
    .map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      lang: u.ui_language ?? 'de',
      grants: grants.filter((g) => g.user_id === u.id).map((g) => ({ roleId: g.id, roleName: g.name, builtinKey: g.builtin_key, permissions: g.permissions, restricted: g.restricted_fields })),
      prefs: new Map(prefs.filter((p) => p.user_id === u.id).map((p) => [p.kind, p.enabled])),
    }))
    .filter((r) => r.email && r.grants.length && !isStation({ kind: 'user', grants: r.grants }));
}

/** Queues one mail per recipient, written in each recipient's language. */
async function queue(db: Db, org: string, to: Recipient[], kind: NotificationKindKey, key: string, text: (lang: UiLang) => { subject: string; body: string }) {
  if (!to.length) return 0;
  const byLang = new Map<UiLang, { subject: string; body: string }>();
  for (const u of to) if (!byLang.has(u.lang)) byLang.set(u.lang, text(u.lang));
  const r = await db
    .insertInto('notification')
    .values(to.map((u) => {
      const m = byLang.get(u.lang)!;
      return { organization_id: org, user_id: u.id, kind, dedupe_key: key.slice(0, 200), subject: m.subject.slice(0, 200), body: m.body.slice(0, 20000) };
    }))
    .onConflict((oc) => oc.columns(['organization_id', 'user_id', 'kind', 'dedupe_key']).doNothing())
    .executeTakeFirst();
  return Number(r.numInsertedOrUpdatedRows ?? 0);
}

// ---------- Unsubscribe tokens ----------

const macOf = (id: string) => blindIndex(`notify:${id}`);
export const unsubscribeTokenOf = (notificationId: string) => `${notificationId}.${macOf(notificationId)}`;
export function notificationFromToken(token: string) {
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const want = Buffer.from(macOf(id));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

// ---------- Texts ----------

const timeOf = (at: Date, tz: string) => new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const hoursSince = (from: Date, now: Date) => Math.floor((now.getTime() - from.getTime()) / 3_600_000);
const initials = (p: { initials: string | null; first_name: string | null; last_name: string | null }) => p.initials ?? initialsOf(p.first_name, p.last_name);
const where = (template: string, unit: string | null) => (unit ? `${unit} – ${template}` : template);

// ---------- Triggers ----------

interface OrgRow {
  id: string;
  name: string;
  time_zone: string;
  hostname: string | null;
  daily_report_time: string;
  reminder_minutes: number;
  escalation_hours: number;
}

async function deviationAlerts(db: Db, org: OrgRow, rs: Recipient[], now: Date, base: string) {
  const to = rs.filter((r) => wants(r, 'deviation_alert'));
  if (!to.length) return 0;
  const devs = await db
    .selectFrom('deviation as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .innerJoin('check_entry as ce', 'ce.id', 'd.entry_id')
    .leftJoin('equipment as e', 'e.id', 'd.equipment_id')
    .leftJoin('person as p', 'p.id', 'ce.performed_by_person_id')
    .select(['d.id', 'd.summary', 'd.corrective_action', 'd.detected_at', 't.name as template', 'e.name as unit', 'p.initials', 'p.first_name', 'p.last_name'])
    .where('d.organization_id', '=', org.id)
    .where('d.status', '=', 'open')
    .where('d.created_at', '>', new Date(now.getTime() - 86_400_000))
    .execute();
  let n = 0;
  for (const d of devs) {
    const what = where(d.template, d.unit);
    n += await queue(db, org.id, to, 'deviation_alert', `deviation:${d.id}`, (lang) => {
      const t = textsIn(lang);
      return {
        subject: t('notify.deviation.subject', { what }),
        body: t('notify.deviation.body', { time: timeOf(d.detected_at, org.time_zone), what, summary: d.summary, action: d.corrective_action?.text ?? '–', initials: initials(d), link: `${base}/abweichungen/${d.id}` }),
      };
    });
  }
  return n;
}

/** Notifications for sensor alarms opened in the last 24 hours and still open (called by ingest too). */
export async function alarmNotices(db: Db, orgId: string, now = new Date()) {
  const org = await orgRow(db, orgId);
  if (!org) return 0;
  const to = (await recipients(db, orgId)).filter((r) => wants(r, 'sensor_alarm'));
  if (!to.length) return 0;
  const alarms = await db
    .selectFrom('sensor_alarm as a')
    .innerJoin('sensor_source as s', 's.id', 'a.source_id')
    .innerJoin('equipment as e', 'e.id', 's.equipment_id')
    .select(['a.id', 'a.kind', 'a.since', 'a.peak_value', 'a.opened_at', 's.id as sourceId', 's.name', 's.last_value', 'e.name as unit'])
    .where('a.organization_id', '=', orgId)
    .where('a.status', '=', 'open')
    .where('a.opened_at', '>', new Date(now.getTime() - 86_400_000))
    .execute();
  const base = appUrlOf(org);
  let n = 0;
  for (const a of alarms) {
    const minutes = Math.max(0, Math.round((now.getTime() - a.since.getTime()) / 60_000));
    const time = timeOf(a.since, org.time_zone);
    n += await queue(db, orgId, to, 'sensor_alarm', `alarm:${a.id}`, (lang) => {
      const t = textsIn(lang);
      const span = minutes < 120 ? t('notify.span.minutes', { n: minutes }) : t('notify.span.hours', { n: Math.floor(minutes / 60) });
      const v = { name: a.name, unit: a.unit, time, span, peak: a.peak_value === null ? '–' : formatTempIn(lang, a.peak_value) };
      const silent = a.kind === 'silent';
      return {
        subject: t(silent ? 'notify.silent.subject' : 'notify.limit.subject', v),
        body: `${t(silent ? 'notify.silent.body' : 'notify.limit.body', v)}\n\n${t('notify.sensor.link', { link: `${base}/sensoren/${a.sourceId}` })}`,
      };
    });
  }
  return n;
}

async function reminders(db: Db, org: OrgRow, rs: Recipient[], now: Date, base: string) {
  if (!org.reminder_minutes) return 0;
  const to = rs.filter((r) => wants(r, 'due_reminder'));
  if (!to.length) return 0;
  const dues = await db
    .selectFrom('check_due as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .innerJoin('site as s', 's.id', 'd.site_id')
    .leftJoin('equipment as e', 'e.id', 'd.equipment_id')
    .select(['d.site_id', 'd.window_end', 't.name as template', 'e.name as unit', 's.name as site'])
    .where('d.organization_id', '=', org.id)
    .where('d.status', '=', 'open')
    .where('d.window_end', '>', now)
    .where('d.window_end', '<=', new Date(now.getTime() + org.reminder_minutes * 60_000))
    .where(sql<boolean>`d.window_end - d.window_start <= interval '24 hours'`)
    .orderBy('t.name')
    .orderBy('e.name')
    .execute();
  const groups = new Map<string, typeof dues>();
  for (const d of dues) {
    const k = `${d.site_id}:${d.window_end.toISOString()}`;
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  let n = 0;
  for (const [k, list] of groups) {
    const end = timeOf(list[0]!.window_end, org.time_zone);
    n += await queue(db, org.id, to, 'due_reminder', `reminder:${k}`, (lang) => {
      const t = textsIn(lang);
      return {
        subject: list.length === 1 ? t('notify.reminder.subject.one', { time: end, what: where(list[0]!.template, list[0]!.unit) }) : t('notify.reminder.subject.many', { time: end, n: list.length }),
        body: [t('notify.reminder.body', { site: list[0]!.site, time: end }), '', ...list.map((d) => `- ${where(d.template, d.unit)}`), '', t('notify.reminder.link', { link: `${base}/` })].join('\n'),
      };
    });
  }
  return n;
}

async function escalations(db: Db, org: OrgRow, rs: Recipient[], now: Date, today: string, base: string) {
  const stage1 = rs.filter((r) => wants(r, 'escalation') && allows(r.grants, 'deviations', 'write'));
  const stage2 = rs.filter((r) => wants(r, 'escalation') && r.grants.some((g) => g.builtinKey === 'admin'));
  const h = org.escalation_hours;
  const devs = await db
    .selectFrom('deviation as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as e', 'e.id', 'd.equipment_id')
    .select(['d.id', 'd.summary', 'd.detected_at', 't.name as template', 'e.name as unit'])
    .where('d.organization_id', '=', org.id)
    .where('d.status', '=', 'open')
    .where('d.detected_at', '<=', new Date(now.getTime() - h * 3_600_000))
    .execute();
  let n = 0;
  for (const d of devs) {
    const age = hoursSince(d.detected_at, now);
    const what = where(d.template, d.unit);
    const mail = (stage: 'notify.escalation.subject' | 'notify.escalation.subject2') => (lang: UiLang) => {
      const t = textsIn(lang);
      return { subject: t(stage, { hours: age, what }), body: [t('notify.escalation.body', { hours: age }), '', d.summary, '', t('notify.escalation.link', { link: `${base}/abweichungen/${d.id}` })].join('\n') };
    };
    n += await queue(db, org.id, stage1, 'escalation', `esc1:${d.id}`, mail('notify.escalation.subject'));
    if (age >= 2 * h) n += await queue(db, org.id, stage2, 'escalation', `esc2:${d.id}`, mail('notify.escalation.subject2'));
  }
  const findings = await db.selectFrom('finding').select(['id', 'title', 'due_on', 'responsible']).where('organization_id', '=', org.id).where('status', '=', 'open').where('due_on', '<', today).execute();
  for (const f of findings) {
    const overdueSince = zonedInstant(addDays(f.due_on!, 1), '00:00', org.time_zone);
    const mail = (stage: 'notify.finding.subject' | 'notify.finding.subject2') => (lang: UiLang) => {
      const t = textsIn(lang);
      return {
        subject: t(stage, { title: f.title }),
        body: [t('notify.finding.body', { date: formatDate(f.due_on!) }), '', f.title, ...(f.responsible ? [t('notify.finding.responsible', { name: f.responsible })] : []), '', t('notify.finding.link', { link: `${base}/abweichungen/${f.id}?ansicht=maengel` })].join('\n'),
      };
    };
    n += await queue(db, org.id, stage1, 'escalation', `esc1:${f.id}`, mail('notify.finding.subject'));
    if (now.getTime() - overdueSince.getTime() >= h * 3_600_000) n += await queue(db, org.id, stage2, 'escalation', `esc2:${f.id}`, mail('notify.finding.subject2'));
  }
  return n;
}


/** The daily report body; sections for staff records and documents only for readers of those modules. */
export async function dailyReport(db: Db, org: OrgRow, now: Date, today: string, base: string) {
  const sites = await db.selectFrom('site').select(['id', 'name']).where('organization_id', '=', org.id).where('archived_at', 'is', null).orderBy('position').orderBy('name').execute();
  const dues = await db
    .selectFrom('check_due as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as e', 'e.id', 'd.equipment_id')
    .leftJoin('check_entry as ce', 'ce.id', 'd.entry_id')
    .select(['d.site_id', 'd.status', 'ce.late', 't.name as template', 'e.name as unit'])
    .where('d.organization_id', '=', org.id)
    .where('d.due_on', '=', today)
    .orderBy('t.name')
    .execute();
  const dayStart = zonedInstant(today, '00:00', org.time_zone);
  const devs = await db
    .selectFrom('deviation as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .select(['d.id', 'd.summary', 'd.status', 'd.detected_at'])
    .where('d.organization_id', '=', org.id)
    .where((w) => w.or([w('d.status', '=', 'open'), w('d.detected_at', '>=', dayStart)]))
    .orderBy('d.detected_at')
    .execute();
  const findings = await db.selectFrom('finding').select(['title', 'due_on']).where('organization_id', '=', org.id).where('status', '=', 'open').where('due_on', '<=', today).orderBy('due_on').execute();
  const alarms = await db
    .selectFrom('sensor_alarm as a')
    .innerJoin('sensor_source as s', 's.id', 'a.source_id')
    .select(['a.kind', 'a.status', 'a.since', 's.name'])
    .where('a.organization_id', '=', org.id)
    .where((w) => w.or([w('a.status', '=', 'open'), w('a.opened_at', '>=', dayStart)]))
    .execute();
  const docs = await db
    .selectFrom('file')
    .select(['name', 'valid_until'])
    .where('organization_id', '=', org.id)
    .where('purpose', '=', 'document')
    .where('person_id', 'is', null)
    .where('superseded_at', 'is', null)
    .where('valid_until', '>=', today)
    .where('valid_until', '<=', addDays(today, 30))
    .orderBy('valid_until')
    .execute();
  const settings = await db.selectFrom('haccp_settings').select(['ifsg_instruction_months', 'lmhv_refresh_months']).where('organization_id', '=', org.id).executeTakeFirst();
  const staff = await db.selectFrom('person').select(['id', 'initials', 'first_name', 'last_name']).where('organization_id', '=', org.id).where('is_staff', '=', true).where('staff_active', '=', true).where('status', '=', 'active').where('anonymised_at', 'is', null).execute();
  const records = staff.length ? await db.selectFrom('staff_record').select(['person_id', 'kind', 'done_on', 'next_due_on', 'exempt']).where('organization_id', '=', org.id).execute() : [];
  const staffLines = (lang: UiLang) => {
    const t = textsIn(lang);
    return staff.flatMap((p) =>
      kindStates(records.filter((r) => r.person_id === p.id), settings ?? { ifsg_instruction_months: 24, lmhv_refresh_months: null }, today, 14)
        .filter((k) => k.state !== 'ok')
        .map((k) => {
          const v = { initials: initials(p), kind: labelIn(lang, 'staffRecord', STAFF_RECORD_KIND, k.kind), date: k.nextDueOn ? formatDate(k.nextDueOn) : '' };
          return `- ${t(k.state === 'missing' ? 'notify.report.staffMissing' : 'notify.report.staffDue', v)}`;
        }),
    );
  };

  const openDevs = devs.filter((d) => d.status === 'open');
  const openAlarms = alarms.filter((a) => a.status === 'open');
  let allClosed = sites.length > 0;
  for (const s of sites) if (!isClosed(today, await loadClosedDays(db, org.id, s.id))) allClosed = false;
  if (allClosed && !dues.length && !openDevs.length && !findings.length && !openAlarms.length && !devs.length) return null;

  const build = (withStaff: boolean, withDocs: boolean, lang: UiLang = 'de') => {
    const t = textsIn(lang);
    const out: string[] = [t('notify.report.title', { date: formatDate(today) })];
    for (const s of sites) {
      const ds = dues.filter((d) => d.site_id === s.id);
      out.push('', `== ${s.name} ==`);
      if (!ds.length) {
        out.push(t('notify.report.noChecks'));
        continue;
      }
      const count = (st: 'done' | 'missed' | 'skipped' | 'open') => ds.filter((d) => d.status === st).length;
      const late = ds.filter((d) => d.status === 'done' && d.late).length;
      out.push(t('notify.report.counts', { done: count('done'), late: late ? t('notify.report.late', { n: late }) : '', missed: count('missed'), skipped: count('skipped'), open: count('open') }));
      for (const d of ds.filter((x) => x.status === 'missed' || x.status === 'open')) out.push(`- ${t(d.status === 'missed' ? 'notify.report.status.missed' : 'notify.report.status.open')}: ${where(d.template, d.unit)}`);
    }
    out.push('', `== ${t('notify.report.deviations')} ==`);
    if (!devs.length) out.push(t('notify.report.noDeviations'));
    for (const d of devs) out.push(`- ${t(d.status === 'open' ? 'notify.report.devOpen' : 'notify.report.devClosed')}: ${d.summary}`);
    if (findings.length) {
      out.push('', `== ${t('notify.report.findings')} ==`);
      for (const f of findings) out.push(`- ${t('notify.report.findingLine', { title: f.title, date: formatDate(f.due_on!) })}`);
    }
    if (alarms.length) {
      out.push('', `== ${t('notify.report.alarms')} ==`);
      for (const a of alarms) out.push(`- ${t('notify.report.alarmLine', { name: a.name, what: t(a.kind === 'silent' ? 'notify.report.alarmSilent' : 'notify.report.alarmLimit'), time: timeOf(a.since, org.time_zone), ended: a.status === 'open' ? '' : t('notify.report.alarmEnded') })}`);
    }
    const staffList = withStaff ? staffLines(lang) : [];
    if (staffList.length) out.push('', `== ${t('notify.report.staff')} ==`, ...staffList);
    if (withDocs && docs.length) {
      out.push('', `== ${t('notify.report.documents')} ==`);
      for (const d of docs) out.push(`- ${t('notify.report.documentLine', { name: d.name, date: formatDate(d.valid_until!) })}`);
    }
    out.push('', t('notify.report.log', { link: `${base}/protokoll` }), t('notify.report.deviationsLink', { link: `${base}/abweichungen` }));
    return out.join('\n');
  };
  return build;
}

async function reportAndDocuments(db: Db, org: OrgRow, rs: Recipient[], now: Date, today: string, base: string) {
  let n = 0;
  const build = await dailyReport(db, org, now, today, base);
  if (build) {
    const to = rs.filter((r) => wants(r, 'daily_report'));
    for (const withStaff of [true, false]) {
      for (const withDocs of [true, false]) {
        const group = to.filter((r) => allows(r.grants, 'staff', 'read') === withStaff && allows(r.grants, 'documents', 'read') === withDocs);
        n += await queue(db, org.id, group, 'daily_report', `daily:${today}`, (lang) => ({ subject: textsIn(lang)('notify.report.subject', { date: formatDate(today), organisation: org.name }), body: build(withStaff, withDocs, lang) }));
      }
    }
  }
  const to = rs.filter((r) => wants(r, 'document_expiry'));
  if (!to.length) return n;
  const docs = await db
    .selectFrom('file')
    .leftJoin('folder', 'folder.id', 'file.folder_id')
    .select(['file.id', 'file.name', 'file.valid_until', 'folder.name as folder'])
    .where('file.organization_id', '=', org.id)
    .where('file.purpose', '=', 'document')
    .where('file.person_id', 'is', null)
    .where('file.superseded_at', 'is', null)
    .where('file.valid_until', 'in', [today, addDays(today, 30)])
    .execute();
  for (const d of docs) {
    const expires = d.valid_until === today;
    n += await queue(db, org.id, to, 'document_expiry', `${expires ? 'doc0' : 'doc30'}:${d.id}`, (lang) => {
      const t = textsIn(lang);
      return {
        subject: t(expires ? 'notify.doc.subject.today' : 'notify.doc.subject.30', { name: d.name }),
        body: [
          t(expires ? 'notify.doc.today' : 'notify.doc.30', { name: d.name }),
          t('notify.doc.folder', { folder: d.folder ?? t('notify.doc.topLevel') }),
          t('notify.doc.validUntil', { date: formatDate(d.valid_until!) }),
          '',
          t('notify.doc.link', { link: `${base}/dokumente/${d.id}` }),
        ].join('\n'),
      };
    });
  }
  return n;
}

async function orgRow(db: Db, orgId: string) {
  return db
    .selectFrom('organization as o')
    .innerJoin('haccp_settings as h', 'h.organization_id', 'o.id')
    .select(['o.id', 'o.name', 'o.time_zone', 'o.hostname', 'h.daily_report_time', 'h.reminder_minutes', 'h.escalation_hours'])
    .where('o.id', '=', orgId)
    .executeTakeFirst();
}

/** One pass for every organisation that is not the demo: deviation alerts, sensor silence, reminders, escalations, report. */
export async function runNotifications(db: Db, now = new Date()): Promise<{ queued: number }> {
  await checkSilentSources(db, now);
  const orgs = await db.selectFrom('organization').select('id').where('is_demo', '=', false).execute();
  let queued = 0;
  for (const { id } of orgs) {
    const org = await orgRow(db, id);
    if (!org) continue;
    const rs = await recipients(db, id);
    const base = appUrlOf(org);
    const today = localDay(now, org.time_zone);
    queued += await deviationAlerts(db, org, rs, now, base);
    queued += await alarmNotices(db, id, now);
    queued += await reminders(db, org, rs, now, base);
    queued += await escalations(db, org, rs, now, today, base);
    if (now >= zonedInstant(today, org.daily_report_time, org.time_zone)) queued += await reportAndDocuments(db, org, rs, now, today, base);
  }
  return { queued };
}

// ---------- Sending ----------

const RETRY_MINUTES = [5, 15, 60];
/** Red is for a deviation only; amber says overdue (DESIGN.md). */
const TONES: Partial<Record<NotificationKindKey, Frame['tone']>> = { deviation_alert: 'red', escalation: 'amber' };

/** Claims queued rows (SKIP LOCKED, a claim older than 10 minutes counts as crashed) and sends them; paused organisations wait. */
export async function sendNotifications(db: Db, now = new Date()): Promise<{ sent: number; failed: number }> {
  const ids = await db.transaction().execute(async (tx) => {
    const rows = await sql<{ id: string }>`
      select n.id from notification n join organization o on o.id = n.organization_id
      where o.mail_paused_reason is null
        and ((n.status = 'queued' and n.next_attempt_at <= ${now})
          or (n.status = 'sending' and n.claimed_at < ${now}::timestamptz - interval '10 minutes'))
      order by n.next_attempt_at
      limit 100
      for update of n skip locked`.execute(tx);
    const list = rows.rows.map((r) => r.id);
    if (list.length) await tx.updateTable('notification').set((eb) => ({ status: 'sending', claimed_at: now, attempts: eb('attempts', '+', 1) })).where('id', 'in', list).execute();
    return list;
  });
  let sent = 0;
  let failed = 0;
  const people = new Map<string, Recipient[]>();
  for (const id of ids) {
    const n = await db
      .selectFrom('notification as n')
      .innerJoin('organization as o', 'o.id', 'n.organization_id')
      .select(['n.id', 'n.organization_id', 'n.user_id', 'n.kind', 'n.subject', 'n.body', 'n.attempts', 'o.name', 'o.hostname', 'o.mail_from_name', 'o.mail_from_address', 'o.mail_reply_to'])
      .where('n.id', '=', id)
      .executeTakeFirstOrThrow();
    if (!people.has(n.organization_id)) people.set(n.organization_id, await recipients(db, n.organization_id));
    const r = people.get(n.organization_id)!.find((x) => x.id === n.user_id);
    if (!r || !wants(r, n.kind)) {
      await db.updateTable('notification').set({ status: 'skipped', error: 'Zugang ohne Recht oder Adresse, oder abbestellt.' }).where('id', '=', id).execute();
      continue;
    }
    const base = appUrlOf(n);
    const settings = `${base}/einstellungen/benachrichtigungen`;
    const unsubscribe = `${base}/benachrichtigungen/abmelden?t=${unsubscribeTokenOf(n.id)}`;
    const text = `${n.body}\n\n${textsIn(r.lang)('notify.footer', { brand: BRAND.name, organisation: n.name, settings, unsubscribe })}`;
    const sender = senderOf(n);
    try {
      const t = textsIn(r.lang);
      const frame: Frame = { lang: r.lang, subject: n.subject, organisation: n.name, base, tone: TONES[n.kind], footer: [{ label: t('notify.report.settings'), url: settings }, { label: t('notify.report.unsubscribe'), url: unsubscribe }] };
      const html = n.kind === 'daily_report' ? reportHtml({ ...frame, body: n.body }) : mailHtml({ ...frame, text: n.body });
      await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to: r.email, subject: n.subject, text, html });
      await db.updateTable('notification').set({ status: 'sent', sent_at: new Date(), error: null }).where('id', '=', id).execute();
      sent++;
    } catch (err) {
      const message = String((err as Error).message).slice(0, 500);
      const retry = RETRY_MINUTES[n.attempts - 1];
      if (retry === undefined) failed++;
      await db
        .updateTable('notification')
        .set(retry === undefined ? { status: 'failed', error: message } : { status: 'queued', error: message, next_attempt_at: new Date(now.getTime() + retry * 60_000) })
        .where('id', '=', id)
        .execute();
    }
  }
  return { sent, failed };
}

/** The test mail of the settings page, sent at once (not through the outbox). */
export async function sendTestMail(db: Db, userId: string) {
  const u = await db.selectFrom('app_user as u').innerJoin('organization as o', 'o.id', 'u.organization_id').select(['u.email', 'u.ui_language', 'o.name', 'o.hostname', 'o.mail_from_name', 'o.mail_from_address', 'o.mail_reply_to']).where('u.id', '=', userId).executeTakeFirstOrThrow();
  const sender = senderOf(u);
  const lang = u.ui_language ?? 'de';
  const base = appUrlOf(u);
  const t = textsIn(lang);
  const subject = t('notify.test.subject', { brand: BRAND.name });
  const text = t('notify.test.body', { brand: BRAND.name, organisation: u.name, link: `${base}/einstellungen/benachrichtigungen` });
  await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to: u.email, subject, text, html: mailHtml({ lang, subject, text, base, organisation: u.name }) });
}
