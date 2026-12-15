import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import type { Actor } from '../policy.ts';
import type { Evaluation, StoredCorrectiveAction, TemplateDefinition } from '../../shared/haccp/fields.ts';
import { addDays, localDay, orgTimeZone } from './due.ts';

/** The corrective action an audit entry stores instead of a person's action: its failed lines are findings. */
export const FINDINGS_ACTION: StoredCorrectiveAction = { key: 'findings', text: 'In die Mängelliste übernommen' };

/** Days a new finding has until it is due. */
export const FINDING_DUE_DAYS = 7;

/**
 * One finding per failed check line of an audit entry (design.md of haccp-wave-2, §2): title = field label, due on the
 * entry's day + 7, site and area of the entry, audited `finding.created`. Call in the entry's transaction.
 */
export async function createFindings(
  tx: Db,
  actor: Actor | null,
  entry: { id: string; organization_id: string; site_id: string; performed_at: Date },
  def: TemplateDefinition,
  ev: Evaluation,
  areaId: string | null,
): Promise<string[]> {
  const failed = ev.checks.filter((c) => !c.ok);
  if (!failed.length) return [];
  const day = localDay(entry.performed_at, await orgTimeZone(tx, entry.organization_id));
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const c of failed) {
    if (seen.has(c.field)) continue;
    seen.add(c.field);
    const label = def.fields.find((f) => f.key === c.field)?.label ?? c.label;
    const f = await tx
      .insertInto('finding')
      .values({ organization_id: entry.organization_id, entry_id: entry.id, field_key: c.field, title: label.slice(0, 200), site_id: entry.site_id, area_id: areaId, due_on: addDays(day, FINDING_DUE_DAYS) })
      .returning('id')
      .executeTakeFirstOrThrow();
    ids.push(f.id);
    await audit(tx, entry.organization_id, actor, { action: 'finding.created', entityType: 'finding', entityId: f.id, diff: { entryId: [null, entry.id], title: [null, label] } });
  }
  return ids;
}
