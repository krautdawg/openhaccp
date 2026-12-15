/**
 * Canonical JSON of a check entry for the hash chain (design.md §4): keys sorted by code unit, recursively, no
 * whitespace, strings NFC-normalised, finite numbers only, `undefined` refused.
 */
export function canonicalJson(v: unknown): string {
  if (v === null) return 'null';
  if (v === undefined) throw new Error('canonical: undefined is not allowed');
  if (typeof v === 'string') return JSON.stringify(v.normalize('NFC'));
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('canonical: numbers must be finite');
    return JSON.stringify(v);
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k.normalize('NFC'))}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  throw new Error(`canonical: unsupported type ${typeof v}`);
}

/** The columns of check_entry that the hash covers. Names never go in: anonymisation must not break the chain. */
export interface ChainRow {
  id: string;
  organization_id: string;
  seq: number;
  template_id: string;
  template_version_id: string;
  equipment_id: string | null;
  due_id: string | null;
  performed_at: Date;
  recorded_at: Date;
  performed_by_person_id: string | null;
  recorded_by_user_id: string | null;
  via: string;
  values: unknown;
  evaluation: unknown;
  outcome: string;
  corrective_action: unknown;
  late: boolean;
  corrects_entry_id: string | null;
  correction_reason: string | null;
  /** 1 for entries of haccp-core (absent = 1), 2 for new entries. */
  canonical_version?: number;
  site_id?: string | null;
  note?: string | null;
  capture?: unknown;
}

/** The capture object without absent keys (canonical JSON refuses undefined); null for online capture. */
export function cleanCapture<T extends object>(c: T | null | undefined): T | null {
  if (!c) return null;
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as T;
}

/** The payload of the row's own canonical form: verification recomputes each row with the form it was written in. */
export function entryPayload(r: ChainRow) {
  return Number(r.canonical_version ?? 1) === 2 ? entryPayloadV2(r) : entryPayloadV1(r);
}

/**
 * Form 2 (design.md of haccp-wave-2, D2): form 1 plus site, note and capture. Sensor entries have no performer and are
 * recorded by `sensor:<source id>`.
 */
export function entryPayloadV2(r: ChainRow) {
  const capture = cleanCapture(r.capture as Record<string, unknown> | null);
  const v1 = entryPayloadV1(r);
  return {
    ...v1,
    v: 2,
    recordedBy: r.via === 'sensor' ? `sensor:${String(capture?.sourceId ?? '')}` : v1.recordedBy,
    siteId: r.site_id ?? null,
    note: r.note ?? null,
    capture,
  };
}

/**
 * `recordedBy` is the user id. API keys leave recorded_by_user_id null and the table keeps no token id, so their entries
 * hash `"token"` (design.md said `token:<id>`; that id is not stored, so it could not be verified later).
 */
export function entryPayloadV1(r: ChainRow) {
  const recordedBy = r.recorded_by_user_id ?? (r.via === 'api' ? 'token' : null);
  return {
    v: 1,
    id: r.id,
    organizationId: r.organization_id,
    seq: Number(r.seq),
    templateId: r.template_id,
    templateVersionId: r.template_version_id,
    equipmentId: r.equipment_id,
    dueId: r.due_id,
    performedAt: r.performed_at.toISOString(),
    recordedAt: r.recorded_at.toISOString(),
    performedBy: r.performed_by_person_id,
    recordedBy,
    via: r.via,
    values: r.values,
    evaluation: r.evaluation,
    outcome: r.outcome,
    correctiveAction: r.corrective_action ?? null,
    late: r.late,
    correctsEntryId: r.corrects_entry_id,
    correctionReason: r.correction_reason,
  };
}
