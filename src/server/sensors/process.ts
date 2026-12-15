import { sql, type Selectable } from 'kysely';
import { formatTemp } from '../../shared/haccp/format.ts';
import { audit } from '../audit.ts';
import type { Db, SensorSourceTable } from '../db.ts';
import { createSensorDue, ensureDue, orgDay } from '../haccp/due.ts';
import { recordSensorEntry } from '../haccp/sensorEntries.ts';
import { alarmNotices } from '../notify/index.ts';
import { inLimit, sourceLimit } from './index.ts';

type Source = Selectable<SensorSourceTable>;
type Rejection = { index: number; code: 'at-in-future' | 'at-too-old' | 'value-out-of-range' };

const FUTURE_MS = 5 * 60_000;
const MAX_AGE_MS = 7 * 86_400_000;

/**
 * Stores the readings of one source and runs steps 1-4 of design.md §4: last value, auto-record of open plan dues
 * with in-limit values, limit alarm after `alarm_after_minutes`, recovery. Never creates a deviation (D7).
 */
export async function ingestReadings(db: Db, source: Source, readings: { at: string; value: number }[], now = new Date()) {
  const rejected: Rejection[] = [];
  const valid: { measured_at: Date; value: number }[] = [];
  readings.forEach((r, index) => {
    const at = new Date(r.at);
    const value = Math.round(r.value * 10) / 10;
    if (at.getTime() > now.getTime() + FUTURE_MS) rejected.push({ index, code: 'at-in-future' });
    else if (at.getTime() < now.getTime() - MAX_AGE_MS) rejected.push({ index, code: 'at-too-old' });
    else if (!Number.isFinite(value) || value < -50 || value > 300) rejected.push({ index, code: 'value-out-of-range' });
    else valid.push({ measured_at: at, value });
  });
  if (!valid.length) return { accepted: 0, duplicates: 0, rejected };

  const org = source.organization_id;
  // Today's dues exist before a reading can complete one (the hourly job may not have run yet).
  await ensureDue(db, org, await orgDay(db, org, now));
  const limit = await sourceLimit(db, source);

  const inserted = await db.transaction().execute(async (tx) => {
    // One ingest per source at a time: alarm and auto-record decisions see every earlier reading.
    const locked = await tx.selectFrom('sensor_source').selectAll().where('id', '=', source.id).forUpdate().executeTakeFirstOrThrow();
    const rows = await tx
      .insertInto('sensor_reading')
      .values(valid.map((v) => ({ organization_id: org, source_id: source.id, ...v })))
      .onConflict((oc) => oc.columns(['source_id', 'measured_at']).doNothing())
      .returning(['id', 'measured_at', 'value'])
      .execute();
    if (!rows.length) return rows;
    rows.sort((a, b) => a.measured_at.getTime() - b.measured_at.getTime());
    const newest = rows[rows.length - 1]!;

    // 1. Last value and last seen; a silence alarm ends.
    if (!locked.last_seen_at || newest.measured_at > locked.last_seen_at) {
      await tx.updateTable('sensor_source').set({ last_seen_at: newest.measured_at, last_value: newest.value }).where('id', '=', source.id).execute();
    }
    await closeAlarms(tx, source, 'silent', 'recovered');

    // 2. Auto-record: the first in-limit reading inside an open plan due's window completes it.
    for (const r of rows) {
      if (!inLimit(limit, r.value)) continue;
      const due = await tx
        .selectFrom('check_due')
        .select('id')
        .where('organization_id', '=', org)
        .where('template_id', '=', source.template_id)
        .where('equipment_id', '=', source.equipment_id)
        .where('origin', '=', 'plan')
        .where('status', '=', 'open')
        .where('window_start', '<=', r.measured_at)
        .where('window_end', '>', r.measured_at)
        .orderBy('window_start')
        .executeTakeFirst();
      if (due) await recordSensorEntry(tx, source, r, due.id);
    }

    // 3. Limit alarm: the newest run of out-of-limit readings lasts at least alarm_after_minutes.
    const recent = await tx
      .selectFrom('sensor_reading')
      .select(['measured_at', 'value'])
      .where('source_id', '=', source.id)
      .where('measured_at', '>=', sql<Date>`(select max(measured_at) from sensor_reading where source_id = ${source.id}) - interval '24 hours'`)
      .orderBy('measured_at', 'desc')
      .execute();
    const latest = recent[0]!;
    const run: typeof recent = [];
    for (const r of recent) {
      if (inLimit(limit, r.value)) break;
      run.push(r);
    }
    const openLimit = await tx.selectFrom('sensor_alarm').select(['id', 'due_id']).where('source_id', '=', source.id).where('kind', '=', 'limit').where('status', '=', 'open').executeTakeFirst();
    const runStart = run[run.length - 1];
    if (!openLimit && runStart && latest.measured_at.getTime() - runStart.measured_at.getTime() >= locked.alarm_after_minutes * 60_000) {
      const hot = limit?.max !== null && limit?.max !== undefined && latest.value > limit.max;
      const peak = run.reduce((p, r) => (hot ? Math.max(p, r.value) : Math.min(p, r.value)), latest.value);
      const minutes = Math.round((latest.measured_at.getTime() - runStart.measured_at.getTime()) / 60_000);
      const due = await createSensorDue(tx, source, `Fühler meldet ${formatTemp(latest.value)} seit ${minutes} Minuten – bitte von Hand messen`, now);
      const alarm = await tx
        .insertInto('sensor_alarm')
        .values({ organization_id: org, source_id: source.id, kind: 'limit', since: runStart.measured_at, peak_value: peak, due_id: due.id, opened_at: now })
        .returning('id')
        .executeTakeFirstOrThrow();
      await audit(tx, org, { userId: null, name: `Fühler ${source.name}` }, { action: 'sensor_alarm.opened', entityType: 'sensor_alarm', entityId: alarm.id, diff: { kind: [null, 'limit'], value: [null, latest.value], since: [null, runStart.measured_at.toISOString()] } });
    }

    // 4. Recovery: back in limit and the hand measurement is recorded.
    if (openLimit && inLimit(limit, latest.value)) {
      const due = openLimit.due_id ? await tx.selectFrom('check_due').select('status').where('id', '=', openLimit.due_id).executeTakeFirst() : null;
      if (!due || due.status === 'done') await closeAlarms(tx, source, 'limit', 'recovered');
    }
    return rows;
  });
  await alarmNotices(db, org, now);
  return { accepted: inserted.length, duplicates: valid.length - inserted.length, rejected };
}

/** Closes the open alarm of a kind (or every kind) of a source, with audit. */
export async function closeAlarms(tx: Db, source: Pick<Source, 'id' | 'organization_id' | 'name'>, kind: 'limit' | 'silent' | null, reason: 'recovered' | 'source_archived', actor: { userId: string | null; name: string } | null = null) {
  let q = tx.updateTable('sensor_alarm').set({ status: 'closed', closed_at: new Date(), close_reason: reason, closed_by: actor?.userId ?? null }).where('source_id', '=', source.id).where('status', '=', 'open');
  if (kind) q = q.where('kind', '=', kind);
  const closed = await q.returning(['id', 'kind']).execute();
  for (const a of closed) {
    await audit(tx, source.organization_id, actor ?? { userId: null, name: `Fühler ${source.name}` }, { action: 'sensor_alarm.closed', entityType: 'sensor_alarm', entityId: a.id, diff: { kind: [null, a.kind], reason: [null, reason] } });
  }
  return closed.length;
}
