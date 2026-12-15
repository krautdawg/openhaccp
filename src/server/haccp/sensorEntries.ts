import { audit } from '../audit.ts';
import type { Db, EntryCapture } from '../db.ts';
import { templateDefinition } from '../../shared/haccp/fields.ts';
import { cleanCapture } from './canonical.ts';
import { chainHash, lockChainHead } from './chain.ts';
import { isLate } from './due.ts';
import { evaluate, normaliseValues, resolveLimits } from './evaluate.ts';
import { currentProfiles } from './limits.ts';

export interface SensorSourceRef {
  id: string;
  organization_id: string;
  name: string;
  equipment_id: string;
  template_id: string;
  field_key: string;
}

/**
 * An entry from a sensor reading (design.md of haccp-wave-2, D7): via `sensor`, no performer, recorded by
 * "Fühler <name>", values `{ [field_key]: value }`, canonical form 2 with `capture.mode = 'sensor'`. Only an in-limit
 * reading may complete a due: anything but an `ok` evaluation returns null (a deviation needs a person). Call inside a
 * transaction; the due must be open.
 */
export async function recordSensorEntry(tx: Db, source: SensorSourceRef, reading: { id: string; measured_at: Date; value: number }, dueId: string) {
  const org = source.organization_id;
  const due = await tx.selectFrom('check_due').selectAll().where('id', '=', dueId).where('organization_id', '=', org).forUpdate().executeTakeFirst();
  if (!due || due.status !== 'open' || due.template_id !== source.template_id || due.equipment_id !== source.equipment_id) return null;
  const template = await tx.selectFrom('check_template').selectAll().where('id', '=', source.template_id).where('organization_id', '=', org).executeTakeFirst();
  if (!template || template.archived_at || !template.active) return null;
  const equipment = await tx.selectFrom('equipment').selectAll().where('id', '=', source.equipment_id).executeTakeFirstOrThrow();
  const version = await tx.selectFrom('check_template_version').selectAll().where('template_id', '=', template.id).where('version', '=', template.current_version).executeTakeFirstOrThrow();
  const def = templateDefinition.parse(version.definition);
  const { values, errors } = normaliseValues(def, { [source.field_key]: reading.value });
  if (errors.length) return null;
  let limits;
  try {
    limits = resolveLimits(def, await currentProfiles(tx, org), equipment.limit_profile_key);
  } catch {
    return null;
  }
  const ev = evaluate(def, limits, values);
  if (ev.outcome !== 'ok' || ev.missingRequired.length || !ev.checks.some((c) => c.field === source.field_key)) return null;

  const head = await lockChainHead(tx, org);
  const recordedAt = new Date();
  const settings = await tx.selectFrom('haccp_settings').select('late_grace_minutes').where('organization_id', '=', org).executeTakeFirst();
  const capture = cleanCapture<EntryCapture>({ mode: 'sensor', sourceId: source.id, readingId: reading.id })!;
  const label = `Fühler ${source.name}`.slice(0, 200);
  const row = {
    id: crypto.randomUUID(),
    organization_id: org,
    seq: head.seq,
    template_id: template.id,
    template_version_id: version.id,
    equipment_id: equipment.id,
    due_id: due.id,
    performed_at: reading.measured_at,
    recorded_at: recordedAt,
    performed_by_person_id: null,
    recorded_by_user_id: null,
    via: 'sensor' as const,
    values,
    evaluation: ev,
    outcome: 'ok' as const,
    corrective_action: null,
    late: isLate({ windowEnd: due.window_end, recordedAt, performedAt: reading.measured_at, graceMinutes: settings?.late_grace_minutes ?? 60 }),
    corrects_entry_id: null,
    correction_reason: null,
    canonical_version: 2 as const,
    site_id: due.site_id,
    note: null,
    capture,
  };
  const hash = chainHash(head.prevHash, row);
  const inserted = await tx
    .insertInto('check_entry')
    .values({ ...row, recorded_by_label: label, values: JSON.stringify(values), evaluation: JSON.stringify(ev), capture: JSON.stringify(capture), prev_hash: head.prevHash, hash })
    .returningAll()
    .executeTakeFirstOrThrow();
  await tx.updateTable('check_due').set({ status: 'done', entry_id: inserted.id, resolved_at: recordedAt }).where('id', '=', due.id).execute();
  await audit(tx, org, { userId: null, name: label }, { action: 'check.recorded', entityType: 'check', entityId: inserted.id, diff: { seq: [null, inserted.seq], template: [null, template.name], outcome: [null, 'ok'], late: [null, row.late], sensor: [null, source.id] } });
  return inserted;
}
