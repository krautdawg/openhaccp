import { timingSafeEqual } from 'node:crypto';
import { sql } from 'kysely';
import { BRAND } from '../../shared/brand.ts';
import { formatDate, formatTemp, initialsOf } from '../../shared/haccp/format.ts';
import { STAFF_RECORD_KIND, type NotificationKindKey } from '../../shared/haccp/labels.ts';
import { textToHtml } from '../../shared/mail.ts';

/** The HTML part: "Label: URL" lines become a link on the label, so long tokens do not stretch a phone screen. */
export const mailHtml = (text: string) =>
  `<div style="max-width:40em;overflow-wrap:anywhere">${textToHtml(text).replace(/([^>\n:]+): <a href="([^"]+)">\2<\/a>/g, '<a href="$2">$1</a>')}</div>`;
import { blindIndex } from '../crypto.ts';
import type { Db } from '../db.ts';
import { addDays, isClosed, loadClosedDays, localDay, zonedInstant } from '../haccp/due.ts';
import { kindStates } from '../haccp/staffDue.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { can, isStation, type Actor, type Grant, type Module } from '../policy.ts';
import { baseUrlOf } from '../tenant.ts';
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
    .select(['id', 'email', 'name'])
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
      grants: grants.filter((g) => g.user_id === u.id).map((g) => ({ roleId: g.id, roleName: g.name, builtinKey: g.builtin_key, permissions: g.permissions, restricted: g.restricted_fields })),
      prefs: new Map(prefs.filter((p) => p.user_id === u.id).map((p) => [p.kind, p.enabled])),
    }))
    .filter((r) => r.email && r.grants.length && !isStation({ kind: 'user', grants: r.grants }));
}

async function queue(db: Db, org: string, to: Recipient[], kind: NotificationKindKey, key: string, subject: string, body: string) {
  if (!to.length) return 0;
  const r = await db
    .insertInto('notification')
    .values(to.map((u) => ({ organization_id: org, user_id: u.id, kind, dedupe_key: key.slice(0, 200), subject: subject.slice(0, 200), body: body.slice(0, 20000) })))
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
    const body = [
      `Um ${timeOf(d.detected_at, org.time_zone)} Uhr wurde eine Abweichung erfasst.`,
      '',
      `Kontrolle: ${where(d.template, d.unit)}`,
      `Befund: ${d.summary}`,
      `Sofortmaßnahme: ${d.corrective_action?.text ?? '–'}`,
      `Erfasst von: ${initials(d)}`,
      '',
      `Ansehen und abschließen: ${base}/abweichungen/${d.id}`,
    ].join('\n');
    n += await queue(db, org.id, to, 'deviation_alert', `deviation:${d.id}`, `Abweichung: ${where(d.template, d.unit)}`, body);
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
  const base = baseUrlOf(org);
  let n = 0;
  for (const a of alarms) {
    const minutes = Math.max(0, Math.round((now.getTime() - a.since.getTime()) / 60_000));
    const span = minutes < 120 ? `${minutes} Minuten` : `${Math.floor(minutes / 60)} Stunden`;
    const subject = a.kind === 'silent' ? `Fühler ${a.name} sendet seit ${span} nicht` : `Fühler ${a.name}: ${a.unit} außerhalb der Grenze`;
    const body = (a.kind === 'silent'
      ? [`Der Fühler ${a.name} (${a.unit}) hat seit ${timeOf(a.since, org.time_zone)} Uhr keinen Wert geschickt.`, 'Prüf Batterie, Empfang und Gateway. Bis dahin misst Ihr von Hand.']
      : [
          `Der Fühler ${a.name} (${a.unit}) meldet seit ${timeOf(a.since, org.time_zone)} Uhr Werte außerhalb des Grenzbereichs.`,
          `Extremwert: ${a.peak_value === null ? '–' : formatTemp(a.peak_value)}`,
          'Auf Heute steht jetzt eine Kontrolle „von Hand messen“. Die Handmessung entscheidet über eine Abweichung.',
        ]
    ).concat(['', `Zum Fühler: ${base}/sensoren/${a.sourceId}`]).join('\n');
    n += await queue(db, orgId, to, 'sensor_alarm', `alarm:${a.id}`, subject, body);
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
    const subject = list.length === 1 ? `Bis ${end} Uhr noch offen: ${where(list[0]!.template, list[0]!.unit)}` : `Bis ${end} Uhr noch offen: ${list.length} Kontrollen`;
    const body = [`Am Standort ${list[0]!.site} sind bis ${end} Uhr noch offen:`, '', ...list.map((d) => `- ${where(d.template, d.unit)}`), '', `Jetzt erfassen: ${base}/`].join('\n');
    n += await queue(db, org.id, to, 'due_reminder', `reminder:${k}`, subject, body);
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
    const body = [`Diese Abweichung ist seit ${age} Stunden offen:`, '', d.summary, '', `Bitte Maßnahme prüfen und abschließen: ${base}/abweichungen/${d.id}`].join('\n');
    n += await queue(db, org.id, stage1, 'escalation', `esc1:${d.id}`, `Seit ${age} Stunden offen: ${where(d.template, d.unit)}`, body);
    if (age >= 2 * h) n += await queue(db, org.id, stage2, 'escalation', `esc2:${d.id}`, `Stufe 2 – seit ${age} Stunden offen: ${where(d.template, d.unit)}`, body);
  }
  const findings = await db.selectFrom('finding').select(['id', 'title', 'due_on', 'responsible']).where('organization_id', '=', org.id).where('status', '=', 'open').where('due_on', '<', today).execute();
  for (const f of findings) {
    const overdueSince = zonedInstant(addDays(f.due_on!, 1), '00:00', org.time_zone);
    const body = [`Die Frist für diesen Mangel aus der Betriebsbegehung war der ${formatDate(f.due_on!)}:`, '', f.title, ...(f.responsible ? [`Zuständig: ${f.responsible}`] : []), '', `Zum Mangel: ${base}/abweichungen/${f.id}?ansicht=maengel`].join('\n');
    n += await queue(db, org.id, stage1, 'escalation', `esc1:${f.id}`, `Mangel überfällig: ${f.title}`, body);
    if (now.getTime() - overdueSince.getTime() >= h * 3_600_000) n += await queue(db, org.id, stage2, 'escalation', `esc2:${f.id}`, `Stufe 2 – Mangel überfällig: ${f.title}`, body);
  }
  return n;
}

const STATUS_WORD = { done: 'erledigt', missed: 'versäumt', skipped: 'übersprungen', open: 'offen' } as const;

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
  const staffLines = staff.flatMap((p) =>
    kindStates(records.filter((r) => r.person_id === p.id), settings ?? { ifsg_instruction_months: 24, lmhv_refresh_months: null }, today, 14)
      .filter((k) => k.state !== 'ok')
      .map((k) => `- ${initials(p)}: ${STAFF_RECORD_KIND[k.kind]} ${k.state === 'missing' ? 'fehlt' : `fällig am ${formatDate(k.nextDueOn!)}`}`),
  );

  const openDevs = devs.filter((d) => d.status === 'open');
  const openAlarms = alarms.filter((a) => a.status === 'open');
  let allClosed = sites.length > 0;
  for (const s of sites) if (!isClosed(today, await loadClosedDays(db, org.id, s.id))) allClosed = false;
  if (allClosed && !dues.length && !openDevs.length && !findings.length && !openAlarms.length && !devs.length) return null;

  const build = (withStaff: boolean, withDocs: boolean) => {
    const out: string[] = [`Tagesbericht vom ${formatDate(today)}`];
    for (const s of sites) {
      const ds = dues.filter((d) => d.site_id === s.id);
      out.push('', `== ${s.name} ==`);
      if (!ds.length) {
        out.push('Heute keine Kontrollen geplant.');
        continue;
      }
      const count = (st: keyof typeof STATUS_WORD) => ds.filter((d) => d.status === st).length;
      const late = ds.filter((d) => d.status === 'done' && d.late).length;
      out.push(`Erledigt: ${count('done')}${late ? ` (davon ${late} nachgetragen)` : ''} · Versäumt: ${count('missed')} · Übersprungen: ${count('skipped')} · Offen: ${count('open')}`);
      for (const d of ds.filter((x) => x.status === 'missed' || x.status === 'open')) out.push(`- ${STATUS_WORD[d.status]}: ${where(d.template, d.unit)}`);
    }
    out.push('', '== Abweichungen ==');
    if (!devs.length) out.push('Keine offenen und keine neuen.');
    for (const d of devs) out.push(`- ${d.status === 'open' ? 'offen' : 'heute abgeschlossen'}: ${d.summary}`);
    if (findings.length) {
      out.push('', '== Mängel fällig oder überfällig ==');
      for (const f of findings) out.push(`- ${f.title} (Frist ${formatDate(f.due_on!)})`);
    }
    if (alarms.length) {
      out.push('', '== Fühler-Alarme ==');
      for (const a of alarms) out.push(`- ${a.name}: ${a.kind === 'silent' ? 'sendet nicht' : 'außerhalb des Grenzbereichs'} seit ${timeOf(a.since, org.time_zone)} Uhr${a.status === 'open' ? '' : ' (beendet)'}`);
    }
    if (withStaff && staffLines.length) out.push('', '== Nachweise in den nächsten 14 Tagen ==', ...staffLines);
    if (withDocs && docs.length) {
      out.push('', '== Dokumente laufen in 30 Tagen ab ==');
      for (const d of docs) out.push(`- ${d.name}: gültig bis ${formatDate(d.valid_until!)}`);
    }
    out.push('', `Protokoll: ${base}/protokoll`, `Abweichungen: ${base}/abweichungen`);
    return out.join('\n');
  };
  return build;
}

async function reportAndDocuments(db: Db, org: OrgRow, rs: Recipient[], now: Date, today: string, base: string) {
  let n = 0;
  const build = await dailyReport(db, org, now, today, base);
  if (build) {
    const to = rs.filter((r) => wants(r, 'daily_report'));
    const subject = `Tagesbericht ${formatDate(today)} – ${org.name}`;
    for (const withStaff of [true, false]) {
      for (const withDocs of [true, false]) {
        const group = to.filter((r) => allows(r.grants, 'staff', 'read') === withStaff && allows(r.grants, 'documents', 'read') === withDocs);
        n += await queue(db, org.id, group, 'daily_report', `daily:${today}`, subject, build(withStaff, withDocs));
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
    const body = [
      expires ? `Das Dokument „${d.name}“ ist nur noch heute gültig.` : `Das Dokument „${d.name}“ läuft in 30 Tagen ab.`,
      `Ordner: ${d.folder ?? 'Oberste Ebene'}`,
      `Gültig bis: ${formatDate(d.valid_until!)}`,
      '',
      `Neue Fassung ablegen: ${base}/dokumente/${d.id}`,
    ].join('\n');
    n += await queue(db, org.id, to, 'document_expiry', `${expires ? 'doc0' : 'doc30'}:${d.id}`, `${expires ? 'Läuft heute ab' : 'Läuft in 30 Tagen ab'}: ${d.name}`, body);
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
    const base = baseUrlOf(org);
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
    const base = baseUrlOf(n);
    const text = `${n.body}\n\n--\n${BRAND.name} · ${n.name}\nEinstellungen: ${base}/einstellungen/benachrichtigungen\nDiese E-Mails abbestellen: ${base}/benachrichtigungen/abmelden?t=${unsubscribeTokenOf(n.id)}`;
    const sender = senderOf(n);
    try {
      await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to: r.email, subject: n.subject, text, html: mailHtml(text) });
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
  const u = await db.selectFrom('app_user as u').innerJoin('organization as o', 'o.id', 'u.organization_id').select(['u.email', 'o.name', 'o.hostname', 'o.mail_from_name', 'o.mail_from_address', 'o.mail_reply_to']).where('u.id', '=', userId).executeTakeFirstOrThrow();
  const sender = senderOf(u);
  const text = `Diese Test-E-Mail kommt von ${BRAND.name} (${u.name}).\n\nWenn Du sie liest, kommen Meldungen zu Abweichungen, Erinnerungen und der Tagesbericht bei Dir an. Landet sie im Spam, markier sie als „Kein Spam“.\n\nEinstellungen: ${baseUrlOf(u)}/einstellungen/benachrichtigungen`;
  await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to: u.email, subject: `Test-E-Mail von ${BRAND.name}`, text, html: mailHtml(text) });
}
