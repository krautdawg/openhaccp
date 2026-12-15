import type { Db } from '../db.ts';
import type { StaffRecordKind } from '../../shared/haccp/labels.ts';

/** Adds whole months to a day, clamped to the month's last day ("2026-01-31" + 1 → "2026-02-28"). */
export function addMonths(day: string, months: number) {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export type DueState = 'ok' | 'soon' | 'due' | 'missing';
export interface KindState {
  kind: StaffRecordKind;
  state: DueState;
  doneOn: string | null;
  nextDueOn: string | null;
}

/**
 * Due state of one person's records. IfSG instruction: every 24 (or 12) months after the last one (IfSG § 43 Abs. 4).
 * LMHV training: only due again when the organisation set a refresh interval; missing if never recorded and not exempt.
 * IfSG certificate: missing if none. Hand-set next_due_on dates of any record count as well.
 */
export function kindStates(records: { kind: StaffRecordKind; done_on: string; next_due_on: string | null; exempt: boolean }[], settings: { ifsg_instruction_months: number; lmhv_refresh_months: number | null }, today: string, withinDays = 30): KindState[] {
  const soonLimit = new Date(`${today}T00:00:00Z`);
  soonLimit.setUTCDate(soonLimit.getUTCDate() + withinDays);
  const soon = soonLimit.toISOString().slice(0, 10);
  const newest = (k: StaffRecordKind) => records.filter((r) => r.kind === k).sort((a, b) => b.done_on.localeCompare(a.done_on))[0];
  const state = (next: string | null): DueState => (next === null ? 'ok' : next <= today ? 'due' : next <= soon ? 'soon' : 'ok');
  const out: KindState[] = [];
  const cert = newest('ifsg_certificate');
  out.push({ kind: 'ifsg_certificate', state: cert ? state(cert.next_due_on) : 'missing', doneOn: cert?.done_on ?? null, nextDueOn: cert?.next_due_on ?? null });
  const instr = newest('ifsg_instruction');
  const instrNext = instr ? (instr.next_due_on ?? addMonths(instr.done_on, settings.ifsg_instruction_months)) : null;
  out.push({ kind: 'ifsg_instruction', state: instr ? state(instrNext) : 'missing', doneOn: instr?.done_on ?? null, nextDueOn: instrNext });
  const lmhv = newest('lmhv_training');
  const lmhvNext = lmhv && !lmhv.exempt ? (lmhv.next_due_on ?? (settings.lmhv_refresh_months ? addMonths(lmhv.done_on, settings.lmhv_refresh_months) : null)) : null;
  out.push({ kind: 'lmhv_training', state: lmhv ? state(lmhvNext) : 'missing', doneOn: lmhv?.done_on ?? null, nextDueOn: lmhvNext });
  const other = records.filter((r) => r.kind === 'other_training' && r.next_due_on).sort((a, b) => a.next_due_on!.localeCompare(b.next_due_on!))[0];
  if (other) out.push({ kind: 'other_training', state: state(other.next_due_on), doneOn: other.done_on, nextDueOn: other.next_due_on });
  return out;
}

/** Active staff with at least one record that is due, due within `withinDays`, or missing. */
export async function staffDueCount(db: Db, organizationId: string, today: string, withinDays = 30) {
  const settings = await db.selectFrom('haccp_settings').select(['ifsg_instruction_months', 'lmhv_refresh_months']).where('organization_id', '=', organizationId).executeTakeFirst();
  const staff = await db.selectFrom('person').select('id').where('organization_id', '=', organizationId).where('is_staff', '=', true).where('staff_active', '=', true).where('status', '=', 'active').where('anonymised_at', 'is', null).execute();
  if (!staff.length) return 0;
  const records = await db.selectFrom('staff_record').select(['person_id', 'kind', 'done_on', 'next_due_on', 'exempt']).where('organization_id', '=', organizationId).execute();
  const s = settings ?? { ifsg_instruction_months: 24, lmhv_refresh_months: null };
  return staff.filter((p) => kindStates(records.filter((r) => r.person_id === p.id), s, today, withinDays).some((k) => k.state !== 'ok')).length;
}
