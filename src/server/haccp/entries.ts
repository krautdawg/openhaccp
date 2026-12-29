import { audit } from '../audit.ts';
import type { Db, EntryCapture } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { templateDefinition, type Evaluation, type StoredCorrectiveAction, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { formatMinutes, formatTemp, formatNumber } from '../../shared/haccp/format.ts';
import { cleanCapture } from './canonical.ts';
import { chainHash, lockChainHead } from './chain.ts';
import { isLate } from './due.ts';
import { createFindings, FINDINGS_ACTION } from './findings.ts';
import { evaluate, LimitProfileMissing, normaliseValues, resolveLimits } from './evaluate.ts';
import { currentProfiles } from './limits.ts';
import { resolvePerformer } from './performer.ts';

export interface EntryInput {
  templateId: string;
  equipmentId?: string | null;
  dueId?: string | null;
  /** ISO 8601 from the device clock. */
  performedAt: string;
  values: Record<string, unknown>;
  correctiveAction?: { key?: string; text?: string; photoFileId?: string } | null;
  performer?: { personId: string; pin: string } | null;
  /** Free remark of the person capturing (1..1000 characters, in the hash). */
  note?: string | null;
  /** Used only when neither the due nor the unit names a site. */
  siteId?: string | null;
}

/** An entry that came through a device queue (design.md of haccp-wave-2, §3 sync rules). */
export interface FromSync {
  /** deviceNow − server receive time */
  skewMs: number;
  deviceId: string;
  queuedAt: string;
  /** The queue item's client id; the database refuses a second entry with it. */
  clientId?: string;
}

export interface RecordOptions {
  fromSync?: FromSync;
}

export interface CorrectionInput {
  values: Record<string, unknown>;
  reason: string;
  correctiveAction?: { key?: string; text?: string } | null;
  performer?: { personId: string; pin: string } | null;
}

export const FUTURE_TOLERANCE_MS = 5 * 60_000;
/** How old a measurement an agent (personal token, MCP) may still record. */
export const AGENT_MAX_AGE_MS = 60 * 60_000;
export const MAX_AGE_MS = 30 * 86_400_000;

const validation = (errors: { field: string; message: string }[]) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', errors[0]?.message, { errors });

/** "Kühlschrank 1: 9,1 °C über 7,0 °C" — what was wrong, for lists and the PDF. */
export function deviationSummary(where: string, def: TemplateDefinition, ev: Evaluation) {
  const parts = ev.checks
    .filter((c) => !c.ok)
    .map((c) => {
      const f = def.fields.find((x) => x.key === c.field);
      const fmt = (v: number) => (c.unit === '°C' ? formatTemp(v) : formatNumber(v, c.unit));
      if (c.rule === 'max_duration' && typeof c.value === 'number') return `${c.label} ${formatMinutes(c.value)} statt höchstens ${formatMinutes(c.max!)}`;
      if (typeof c.value === 'number' && c.max !== null && c.value > c.max) return `${fmt(c.value)} über ${fmt(c.max)}`;
      if (typeof c.value === 'number' && c.min !== null && c.value < c.min) return `${fmt(c.value)} unter ${fmt(c.min)}`;
      if (typeof c.value === 'boolean') return `${f?.label ?? c.label}: ${c.value ? 'Ja' : 'Nein'}`;
      return `${f?.label ?? c.label}: ${String(c.value)}`;
    });
  return `${where}: ${parts.join('; ')}`.slice(0, 300);
}

/**
 * The single write path for check entries and corrections (design.md D2): performer and PIN, template version and
 * limits, evaluation, corrective action, time checks, late flag, chain lock and hash, due done, deviation, audit.
 */
export async function recordEntry(db: Db, actor: Actor, input: EntryInput, correction?: { entryId: string; reason: string }, opts: RecordOptions = {}) {
  const performer = await resolvePerformer(db, actor, input.performer);
  const sync = correction ? undefined : opts.fromSync;
  const org = actor.organizationId;
  return db.transaction().execute(async (tx) => {
    const head = await lockChainHead(tx, org);
    const recordedAt = new Date();

    // A correction targets the newest entry of its chain and keeps its template version, unit, due and time.
    const original = correction ? await tx.selectFrom('check_entry').selectAll().where('id', '=', correction.entryId).where('organization_id', '=', org).executeTakeFirst() : undefined;
    if (correction) {
      if (!original) throw notFound('Eintrag');
      const newer = await tx.selectFrom('check_entry').select('id').where('corrects_entry_id', '=', original.id).executeTakeFirst();
      if (newer) throw new Problem(409, 'not-newest', 'Dieser Eintrag ist schon korrigiert.', 'Korrigiere den neuesten Eintrag der Kette.', { newestEntryId: await newestOf(tx, newer.id) });
    }

    const template = await tx.selectFrom('check_template').selectAll().where('id', '=', original?.template_id ?? input.templateId).where('organization_id', '=', org).executeTakeFirst();
    if (!template) throw notFound('Vorlage');
    if (!original && (template.archived_at || !template.active)) throw new Problem(409, 'template-inactive', 'Diese Vorlage ist nicht aktiv.', 'Aktiviere sie im Plan, um damit zu erfassen.');

    let due = original?.due_id ? await tx.selectFrom('check_due').selectAll().where('id', '=', original.due_id).executeTakeFirst() : undefined;
    let dueConflict: 'done' | 'skipped' | undefined;
    if (!original && input.dueId) {
      due = await tx.selectFrom('check_due').selectAll().where('id', '=', input.dueId).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!due || due.template_id !== template.id || (input.equipmentId && due.equipment_id !== input.equipmentId)) throw notFound('Fälligkeit');
      if (due.status === 'done' || due.status === 'skipped') {
        // A queued measurement is a record of its own: it is kept without the due (sync rule 4).
        if (!sync) {
          if (due.status === 'done') throw new Problem(409, 'due-done', 'Diese Kontrolle ist schon erfasst.', 'Wenn der Wert falsch ist, korrigiere den Eintrag im Protokoll.', { entryId: due.entry_id });
          throw new Problem(409, 'due-skipped', 'Diese Kontrolle wurde übersprungen.');
        }
        dueConflict = due.status;
        due = undefined;
      }
    }

    const equipmentId = original ? original.equipment_id : (input.equipmentId ?? due?.equipment_id ?? null);
    if (!original && template.scope === 'equipment' && !equipmentId) throw validation([{ field: 'equipmentId', message: 'Wähle das Gerät.' }]);
    if (!original && template.scope === 'organization' && equipmentId) throw validation([{ field: 'equipmentId', message: 'Diese Vorlage gilt für den ganzen Betrieb, nicht für ein Gerät.' }]);
    const equipment = equipmentId ? await tx.selectFrom('equipment').selectAll().where('id', '=', equipmentId).where('organization_id', '=', org).executeTakeFirst() : undefined;
    if (equipmentId && !equipment) throw notFound('Gerät');
    if (!original && equipment?.archived_at) throw new Problem(409, 'equipment-archived', 'Dieses Gerät ist archiviert.');

    const performedAt = original ? original.performed_at : new Date(input.performedAt);
    if (Number.isNaN(performedAt.getTime())) throw validation([{ field: 'performedAt', message: 'Zeitpunkt fehlt.' }]);

    // Offline captures are judged by the version that was current when they were measured (conflict rules).
    const atPerformed = sync
      ? await tx.selectFrom('check_template_version').selectAll().where('template_id', '=', template.id).where('created_at', '<=', performedAt).orderBy('version', 'desc').limit(1).executeTakeFirst()
      : undefined;
    const version = original
      ? await tx.selectFrom('check_template_version').selectAll().where('id', '=', original.template_version_id).executeTakeFirstOrThrow()
      : (atPerformed ?? (await tx.selectFrom('check_template_version').selectAll().where('template_id', '=', template.id).where('version', '=', template.current_version).executeTakeFirstOrThrow()));
    const def = templateDefinition.parse(version.definition);
    const auditFindings = !!def.findings && template.category === 'audit';

    const { values, errors } = normaliseValues(def, input.values);
    if (errors.length) throw validation(errors);
    let limits;
    try {
      limits = resolveLimits(def, await currentProfiles(tx, org), equipment?.limit_profile_key ?? null);
    } catch (err) {
      if (err instanceof LimitProfileMissing) throw new Problem(409, 'limit-profile-missing', `Das Grenzwertprofil ${err.profile} fehlt.`, 'Lege es im Plan unter Grenzwerte an.');
      throw err;
    }
    const ev = evaluate(def, limits, values);
    if (ev.missingRequired.length) throw validation(ev.missingRequired.map((k) => ({ field: `values.${k}`, message: 'Bitte ausfüllen.' })));

    let action: StoredCorrectiveAction | null = null;
    if (ev.outcome === 'deviation' && auditFindings) {
      // Failed lines of an audit go to the findings list; that is the action, no deviation row.
      action = FINDINGS_ACTION;
    } else if (ev.outcome === 'deviation') {
      const a = input.correctiveAction;
      const suggestion = a?.key ? def.correctiveActions.find((c) => c.key === a.key) : undefined;
      if (a?.key && !suggestion) throw validation([{ field: 'correctiveAction.key', message: 'Diese Maßnahme gibt es in der Vorlage nicht.' }]);
      const text = a?.text?.trim() || suggestion?.label;
      if (!text) throw new Problem(422, 'corrective-action-required', 'Was hast Du sofort getan?', 'Bei einer Abweichung gehört die Sofortmaßnahme dazu.', { evaluation: ev, suggestions: def.correctiveActions });
      if (def.photoOnDeviation && !a?.photoFileId) throw new Problem(422, 'photo-required', 'Mach ein Foto von der Abweichung.', 'Bei dieser Kontrolle gehört zur Sofortmaßnahme ein Foto.', { evaluation: ev, suggestions: def.correctiveActions });
      if (a?.photoFileId) {
        const f = await tx.selectFrom('file').select('id').where('id', '=', a.photoFileId).where('organization_id', '=', org).where('purpose', '=', 'signature').executeTakeFirst();
        if (!f) throw validation([{ field: 'correctiveAction.photoFileId', message: 'Das Foto fehlt. Nimm es noch einmal auf.' }]);
      }
      action = { ...(a?.key ? { key: a.key } : {}), text: text.normalize('NFC'), ...(a?.photoFileId ? { photoFileId: a.photoFileId.toLowerCase() } : {}) };
    }

    if (!original) {
      // A device clock that runs ahead must not turn a fresh measurement into one "in the future" (sync rule 2).
      if (performedAt.getTime() - (sync?.skewMs ?? 0) > recordedAt.getTime() + FUTURE_TOLERANCE_MS) throw new Problem(422, 'performed-in-future', 'Die Messzeit liegt in der Zukunft.', 'Prüf die Uhr dieses Geräts.');
      if (performedAt.getTime() < recordedAt.getTime() - MAX_AGE_MS) throw new Problem(422, 'performed-too-old', 'Die Messzeit ist älter als 30 Tage.', 'So alte Messungen lassen sich nicht mehr erfassen.');
      // An agent records only what was just measured, so nobody fills in past days through it (rule: records stay credible).
      if (actor.kind === 'user' && actor.via === 'token' && performedAt.getTime() < recordedAt.getTime() - AGENT_MAX_AGE_MS) throw new Problem(422, 'agent-performed-now', 'Ein Agent erfasst nur, was gerade gemessen wurde.', 'Trag ältere Messungen selbst in der App nach.');
    }
    const settings = await tx.selectFrom('haccp_settings').select(['late_grace_minutes', 'default_site_id']).where('organization_id', '=', org).executeTakeFirst();

    // A queued entry without due for a scheduled template belongs to the open or missed due whose window holds it.
    let matchedDue = false;
    if (sync && !due && !dueConflict && !input.dueId) {
      const siteOf = equipment?.site_id ?? (await siteFor(tx, org, input.siteId)) ?? settings?.default_site_id ?? null;
      let q = tx.selectFrom('check_due').selectAll().where('organization_id', '=', org).where('template_id', '=', template.id).where('status', 'in', ['open', 'missed']).where('window_start', '<=', performedAt).where('window_end', '>', performedAt);
      q = equipmentId ? q.where('equipment_id', '=', equipmentId) : q.where('equipment_id', 'is', null);
      if (siteOf) q = q.where('site_id', '=', siteOf);
      const found = await q.orderBy('window_start').limit(1).forUpdate().executeTakeFirst();
      if (found) {
        due = found;
        matchedDue = true;
      }
    }

    const late = original ? false : isLate({ windowEnd: due?.window_end ?? null, recordedAt, performedAt, graceMinutes: settings?.late_grace_minutes ?? 60 });
    const siteId = original?.site_id ?? due?.site_id ?? equipment?.site_id ?? (await siteFor(tx, org, input.siteId)) ?? settings?.default_site_id ?? null;
    if (!siteId) throw new Problem(409, 'no-site', 'Der Betrieb hat keinen Standort.', 'Lege im Plan einen Standort an.');
    const note = input.note?.trim() ? input.note.trim().normalize('NFC') : null;
    if (note && note.length > 1000) throw validation([{ field: 'note', message: 'Höchstens 1000 Zeichen.' }]);
    // Recorded through an agent connection: the mark is part of the hashed entry, so the record shows it for good.
    const agent = actor.kind === 'user' && actor.via === 'token' ? (actor.tokenName ?? 'Agent').normalize('NFC').slice(0, 80) : undefined;
    const capture: EntryCapture | null = sync
      ? cleanCapture<EntryCapture>({ mode: 'offline', agent, deviceId: sync.deviceId, queuedAt: sync.queuedAt, clockSkewMs: Math.round(sync.skewMs), matchedDue: matchedDue || undefined, dueConflict })
      : agent
        ? { mode: 'agent', agent }
        : null;

    const row = {
      id: crypto.randomUUID(),
      organization_id: org,
      seq: head.seq,
      template_id: template.id,
      template_version_id: version.id,
      equipment_id: equipmentId,
      due_id: due?.id ?? null,
      performed_at: performedAt,
      recorded_at: recordedAt,
      performed_by_person_id: performer.personId,
      recorded_by_user_id: actor.userId,
      via: performer.via,
      values,
      evaluation: ev,
      outcome: ev.outcome,
      corrective_action: action,
      late,
      corrects_entry_id: original?.id ?? null,
      correction_reason: correction ? correction.reason.trim().normalize('NFC') : null,
      canonical_version: 2 as const,
      site_id: siteId,
      note,
      capture,
    };
    const hash = chainHash(head.prevHash, row);
    const inserted = await tx
      .insertInto('check_entry')
      .values({ ...row, client_entry_id: sync?.clientId ?? null, recorded_by_label: performer.label.slice(0, 200), values: JSON.stringify(values), evaluation: JSON.stringify(ev), corrective_action: action ? JSON.stringify(action) : null, capture: capture ? JSON.stringify(capture) : null, prev_hash: head.prevHash, hash })
      .returningAll()
      .executeTakeFirstOrThrow()
      .catch((err: { constraint?: string }) => {
        if (err.constraint === 'person_archived' || err.constraint === 'person_anonymised') throw new Problem(409, 'performer-inactive', 'Diese Person ist nicht mehr im Team.');
        throw err;
      });

    if (due && !original) {
      await tx.updateTable('check_due').set({ status: 'done', entry_id: inserted.id, resolved_at: recordedAt, resolved_by: actor.userId }).where('id', '=', due.id).execute();
      if (due.follow_up_of_deviation_id) await tx.updateTable('deviation').set({ follow_up_entry_id: inserted.id }).where('id', '=', due.follow_up_of_deviation_id).execute();
    }

    let deviationId: string | null = null;
    const findingIds = auditFindings && !original && ev.outcome === 'deviation' ? await createFindings(tx, actor, { id: inserted.id, organization_id: org, site_id: siteId, performed_at: performedAt }, def, ev, equipment?.area_id ?? template.area_id ?? null) : [];
    if (ev.outcome === 'deviation' && !auditFindings) {
      const d = await tx
        .insertInto('deviation')
        .values({ organization_id: org, entry_id: inserted.id, template_id: template.id, equipment_id: equipmentId, detected_at: recordedAt, summary: deviationSummary(equipment?.name ?? template.name, def, ev), corrective_action: JSON.stringify(action) })
        .returning('id')
        .executeTakeFirstOrThrow();
      deviationId = d.id;
    }

    await audit(tx, org, actor, {
      action: original ? 'check.corrected' : 'check.recorded',
      entityType: 'check',
      entityId: inserted.id,
      diff: { seq: [null, inserted.seq], template: [null, template.name], outcome: [null, ev.outcome], late: [null, late], ...(original ? { correctsEntryId: [null, original.id] } : {}) },
    });
    if (deviationId) await audit(tx, org, actor, { action: 'deviation.created', entityType: 'deviation', entityId: deviationId, diff: { entryId: [null, inserted.id] } });
    return { entry: inserted, deviationId, findingIds };
  });
}

/** A site named by the client, if it belongs to the organisation and is active. */
async function siteFor(tx: Db, org: string, siteId: string | null | undefined) {
  if (!siteId) return null;
  const s = await tx.selectFrom('site').select('id').where('id', '=', siteId).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst();
  if (!s) throw notFound('Standort');
  return s.id;
}

/** The newest entry of the correction chain that contains this entry. */
async function newestOf(tx: Db, id: string): Promise<string> {
  for (let cur = id; ; ) {
    const next = await tx.selectFrom('check_entry').select('id').where('corrects_entry_id', '=', cur).executeTakeFirst();
    if (!next) return cur;
    cur = next.id;
  }
}
