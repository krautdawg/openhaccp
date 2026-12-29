import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { initialsOf } from '../../../shared/haccp/format.ts';
import { templateDefinition } from '../../../shared/haccp/fields.ts';
import { isLang, LANGS, type Lang, type TemplateTexts } from '../../../shared/haccp/i18n.ts';
import { bundleQuery, offlineBundle, syncDiscard, syncRequest, syncResponse, type SyncResponse } from '../../../shared/haccp/sync.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { checkPhotos } from '../../haccp/checkPhotos.ts';
import { addDays, ensureDue, isClosed, loadClosedDays, localDay, orgTimeZone } from '../../haccp/due.ts';
import { recordEntry } from '../../haccp/entries.ts';
import { captureFormFor, textsFor } from '../../haccp/forms.ts';
import { currentProfiles } from '../../haccp/limits.ts';
import { resolvePerformer } from '../../haccp/performer.ts';
import { verifyPin } from '../../haccp/pin.ts';
import { siteChoice, todayFor } from '../../haccp/today.ts';
import { forbidden, Problem } from '../../http/problem.ts';
import { can, isStation, requirePermission, type Actor } from '../../policy.ts';

const tags = ['checks'];
type Result = SyncResponse['results'][number];

/** Active staff for the picker: display name, initials, PIN set, lock, language. No contact data. */
async function performersOf(db: Db, org: string) {
  const rows = await db
    .selectFrom('person')
    .select(['id', 'first_name', 'last_name', 'initials', 'pin_hash', 'pin_locked_until', 'preferred_language'])
    .where('organization_id', '=', org)
    .where('is_staff', '=', true)
    .where('staff_active', '=', true)
    .where('status', '=', 'active')
    .where('anonymised_at', 'is', null)
    .orderBy('first_name')
    .orderBy('last_name')
    .execute();
  const now = new Date();
  return rows.map((p) => ({
    id: p.id,
    displayName: [p.first_name, p.last_name?.[0] ? `${p.last_name[0]}.` : null].filter(Boolean).join(' ') || (p.initials ?? '?'),
    initials: p.initials ?? initialsOf(p.first_name, p.last_name),
    hasPin: !!p.pin_hash,
    locked: !!p.pin_locked_until && p.pin_locked_until > now,
    preferredLanguage: isLang(p.preferred_language) ? p.preferred_language : null,
  }));
}

/** Photo and signature values must name a photo taken for a check by this organisation (as the online capture route checks). */
async function filesProblem(db: Db, org: string, templateId: string, values: Record<string, unknown>) {
  const t = await db.selectFrom('check_template_version as v').innerJoin('check_template as t', (j) => j.onRef('t.id', '=', 'v.template_id').onRef('t.current_version', '=', 'v.version')).select('v.definition').where('t.id', '=', templateId).where('t.organization_id', '=', org).executeTakeFirst();
  if (!t) return null;
  const ids = templateDefinition.parse(t.definition).fields.filter((f) => f.type === 'photo' || f.type === 'signature').map((f) => values[f.key]).filter((v): v is string => typeof v === 'string');
  if (!ids.length) return null;
  const found = await checkPhotos(db, org).select('id').where('id', 'in', ids).execute().catch(() => []);
  return found.length === new Set(ids).size ? null : new Problem(400, 'validation', 'Das Foto oder die Unterschrift fehlt.');
}

/** A person of the organisation who can no longer perform checks (archived, inactive, anonymised). */
async function inactivePerson(db: Db, org: string, personId: string) {
  const p = await db.selectFrom('person').select(['is_staff', 'staff_active', 'status', 'anonymised_at']).where('id', '=', personId).where('organization_id', '=', org).executeTakeFirst();
  return !!p && (!p.is_staff || !p.staff_active || p.status !== 'active' || !!p.anonymised_at);
}

const conflictOf = (clientId: string, err: unknown): Result => {
  if (err instanceof Problem && err.status < 500) return { clientId, status: 'conflict', code: err.type, detail: err.detail ?? err.message };
  throw err;
};

/**
 * Offline capture (lane W2, design.md of haccp-wave-2, §3 and §5): the bundle for the device, the sync of queued items
 * through `recordEntry(…, { fromSync })`, and discarding a queued item with reason.
 */
export const syncRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/sync/bundle', { schema: { tags, summary: 'Offline-Paket: Vorlagen, Grenzwerte, Heute und Morgen, Personen (ohne Kontaktdaten)', querystring: bundleQuery, response: { 200: offlineBundle } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const org = actor.organizationId;
    const { siteId } = await siteChoice(db, actor, req.query.siteId);
    const tz = await orgTimeZone(db, org);
    const day = localDay(new Date(), tz);
    const tomorrow = addDays(day, 1);
    await ensureDue(db, org, tomorrow); // idempotent; the hourly job would make them after midnight
    const today = [await todayFor(db, actor, day, siteId), await todayFor(db, actor, tomorrow, siteId)];

    const closed = await loadClosedDays(db, org, siteId ?? undefined);
    const closedDays = Array.from({ length: 7 }, (_, i) => addDays(day, i)).filter((d) => isClosed(d, closed));
    const settings = await db.selectFrom('haccp_settings').select('late_grace_minutes').where('organization_id', '=', org).executeTakeFirst();
    const sites = await db.selectFrom('site').select(['id', 'name']).where('organization_id', '=', org).where('archived_at', 'is', null).$if(isStation(actor), (q) => q.where('id', '=', siteId ?? '00000000-0000-0000-0000-000000000000')).orderBy('position').orderBy('name').execute();
    const areas = siteId ? await db.selectFrom('area').select(['id', 'name', 'color']).where('site_id', '=', siteId).where('archived_at', 'is', null).orderBy('position').orderBy('name').execute() : [];
    const equipment = await db.selectFrom('equipment').select(['id', 'name', 'area_id']).where('organization_id', '=', org).where('archived_at', 'is', null).$if(!!siteId, (q) => q.where('site_id', '=', siteId!)).orderBy('position').orderBy('name').execute();

    // Every active template of the site × each assigned unit of the site (one form without unit for the whole business).
    let tq = db.selectFrom('check_template').select(['id', 'key', 'name', 'pack_key', 'scope']).where('organization_id', '=', org).where('active', '=', true).where('archived_at', 'is', null);
    if (siteId) tq = tq.where((w) => w.or([w('site_id', 'is', null), w('site_id', '=', siteId)]));
    const templates = await tq.orderBy('position').orderBy('name').execute();
    const eqIds = new Set(equipment.map((e) => e.id));
    const assigned = await db.selectFrom('check_template_equipment').select(['template_id', 'equipment_id']).where('organization_id', '=', org).execute();
    const profiles = await currentProfiles(db, org);
    const forms = [];
    const langs = (req.query.langs ? req.query.langs.split(',').filter(isLang) : LANGS).filter((l): l is Exclude<Lang, 'de'> => l !== 'de');
    // Every language key is present (the schema's record is exhaustive); unrequested ones stay empty.
    const texts = Object.fromEntries(LANGS.map((l) => [l, {}])) as Record<Lang, Record<string, TemplateTexts>>;
    for (const t of templates) {
      const units = t.scope === 'equipment' ? assigned.filter((a) => a.template_id === t.id && eqIds.has(a.equipment_id)).map((a) => a.equipment_id) : [null];
      let definition;
      for (const u of units) {
        // A unit whose limit profile is missing cannot be captured online either; it stays out of the bundle.
        const form = await captureFormFor(db, org, t.id, u, 'de', profiles).catch((err: unknown) => {
          if (err instanceof Problem) return null;
          throw err;
        });
        if (!form) continue;
        forms.push(form);
        definition = form.definition;
      }
      if (definition) for (const l of langs) texts[l][t.id] = textsFor(t, definition, l);
    }

    return {
      generatedAt: new Date().toISOString(),
      serverNow: new Date().toISOString(),
      siteId,
      lateGraceMinutes: settings?.late_grace_minutes ?? 60,
      sites,
      areas,
      equipment: equipment.map((e) => ({ id: e.id, name: e.name, areaId: e.area_id })),
      closedDays,
      today,
      forms,
      texts,
      performers: await performersOf(db, org),
    };
  });

  app.post('/sync/entries', { schema: { tags, summary: 'Einträge aus der Warteschlange eines Geräts senden (bis 50, je Eintrag ein Ergebnis)', body: syncRequest, response: { 200: syncResponse } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    const org = actor.organizationId;
    const received = Date.now();
    const skewMs = Date.parse(req.body.deviceNow) - received;
    const station = actor.kind !== 'user' || isStation(actor);
    const idemActor = actor.kind === 'user' ? actor.id : `token:${actor.id}`;
    // Rule 3: one PIN check per (person, PIN) pair of this request, so a wrong PIN counts once toward the lockout.
    const pins = new Map<string, Problem | null>();
    const checkPerformer = async (p: { personId: string; pin: string } | undefined) => {
      if (!station) return null;
      if (!p) return new Problem(422, 'performer-required', 'Wer hat gemessen?');
      const k = `${p.personId}:${p.pin}`;
      if (!pins.has(k)) {
        if (await inactivePerson(db, org, p.personId)) pins.set(k, new Problem(409, 'performer-inactive', 'Diese Person ist nicht mehr im Team.'));
        else pins.set(k, await verifyPin(db, org, p.personId, p.pin).then(() => null, (err: unknown) => (err instanceof Problem ? err : Promise.reject(err))));
      }
      return pins.get(k)!;
    };

    const results: Result[] = [];
    for (const item of req.body.items) {
      const { clientId } = item;
      const receipt = await db.selectFrom('sync_receipt').select(['entry_id']).where('organization_id', '=', org).where('client_id', '=', clientId).executeTakeFirst();
      if (receipt) {
        results.push({ clientId, status: 'duplicate', ...(receipt.entry_id ? { entryId: receipt.entry_id } : {}) });
        continue;
      }
      // The device tried this item online first with Idempotency-Key = clientId; a timeout there may still have committed.
      const online = item.kind === 'entry' ? await db.selectFrom('idempotency_key').select(['status_code', 'response']).where('organization_id', '=', org).where('actor', '=', idemActor).where('key', '=', clientId).where('route', '=', 'POST /api/v1/checks/entries').executeTakeFirst() : undefined;
      if (online) {
        const id = online.status_code === 201 ? (JSON.parse(online.response ?? '{}') as { id?: string }).id : undefined;
        results.push(id ? { clientId, status: 'duplicate', entryId: id } : { clientId, status: 'conflict', code: 'idempotency-in-progress', detail: 'Der Eintrag wird gerade gespeichert. Später noch einmal senden.' });
        continue;
      }
      const writeReceipt = (status: 'recorded' | 'obsolete', entryId: string | null) =>
        db.insertInto('sync_receipt').values({ organization_id: org, client_id: clientId, device_id: req.body.deviceId, user_id: actor.userId, status, entry_id: entryId }).onConflict((oc) => oc.doNothing()).execute();
      try {
        const pinProblem = await checkPerformer(item.performer);
        if (pinProblem) throw pinProblem;
        if (item.kind === 'skip') {
          if (!item.skip) throw new Problem(400, 'validation', 'Überspringen ohne Fälligkeit.');
          // A recorded skip needs no receipt: sent again, it meets a skipped due and is obsolete.
          const status = await skipDue(db, actor, item.skip, item.performer);
          if (status === 'obsolete') await writeReceipt('obsolete', null);
          results.push({ clientId, status });
          continue;
        }
        if (!item.entry) throw new Problem(400, 'validation', 'Eintrag ohne Werte.');
        const files = await filesProblem(db, org, item.entry.templateId, item.entry.values);
        if (files) throw files;
        if (item.entry.dueId) {
          const due = await db.selectFrom('check_due').select('id').where('id', '=', item.entry.dueId).where('organization_id', '=', org).executeTakeFirst();
          if (!due) throw new Problem(404, 'due-not-found', 'Diese Kontrolle gibt es nicht mehr.');
        }
        const { entry } = await recordEntry(db, actor, { ...item.entry, performer: station ? item.performer : null }, undefined, { fromSync: { skewMs, deviceId: req.body.deviceId, queuedAt: item.queuedAt, clientId } });
        await writeReceipt('recorded', entry.id);
        results.push({ clientId, status: 'recorded', entryId: entry.id });
      } catch (err) {
        // A parallel request with the same item won the race (unique client_entry_id): answer with its entry.
        const twin = item.kind === 'entry' ? await db.selectFrom('check_entry').select('id').where('organization_id', '=', org).where('client_entry_id', '=', clientId).executeTakeFirst() : undefined;
        if (twin) {
          await writeReceipt('recorded', twin.id);
          results.push({ clientId, status: 'duplicate', entryId: twin.id });
          continue;
        }
        results.push(conflictOf(clientId, err));
      }
    }
    return { serverNow: new Date().toISOString(), clockSkewMs: skewMs, results };
  });

  app.post('/sync/discarded', { schema: { tags, summary: 'Einen Eintrag der Warteschlange mit Grund verwerfen (Inhalt bleibt im Protokoll)', body: syncDiscard } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    const org = actor.organizationId;
    const b = req.body;
    let approvedBy: string | null = null;
    if (!can(actor, 'deviations', 'write')) {
      if (!b.approver) throw forbidden('deviations:write');
      const p = await db.selectFrom('person').select('kitchen_role').where('id', '=', b.approver.personId).where('organization_id', '=', org).executeTakeFirst();
      if (!p || (p.kitchen_role !== 'owner' && p.kitchen_role !== 'kitchen_lead')) throw new Problem(403, 'approver-required', 'Verwerfen bestätigt die Küchenleitung oder Inhaber:in.', 'Wähl ihren Namen und gib ihre PIN ein.');
      await verifyPin(db, org, b.approver.personId, b.approver.pin);
      approvedBy = b.approver.personId;
    }
    await db.transaction().execute(async (tx) => {
      const done = await tx.insertInto('sync_receipt').values({ organization_id: org, client_id: b.clientId, device_id: b.deviceId, user_id: actor.userId, status: 'discarded', entry_id: null }).onConflict((oc) => oc.doNothing()).returning('client_id').executeTakeFirst();
      if (!done) return; // already recorded or discarded: nothing to throw away
      const diff = Object.fromEntries(Object.entries({ ...b.summary, deviceId: b.deviceId, reason: b.reason.normalize('NFC'), approvedBy }).map(([k, v]) => [k, [null, v ?? null]]));
      await audit(tx, org, actor, { action: 'sync.discarded', entityType: 'sync_receipt', entityId: b.clientId, diff });
    });
    reply.status(204);
  });
};

/** Rule 5: an open or missed due is skipped as online; a due done or skipped meanwhile makes the skip obsolete. */
async function skipDue(db: Db, actor: Actor, skip: { dueId: string; reason: string }, performer: { personId: string; pin: string } | undefined): Promise<'recorded' | 'obsolete'> {
  const org = actor.organizationId;
  // The PIN pair is checked already; personal accounts resolve to their linked person here.
  const who = isStation(actor) || actor.kind !== 'user' ? performer?.personId ?? null : (await resolvePerformer(db, actor, null)).personId;
  return db.transaction().execute(async (tx) => {
    const d = await tx.selectFrom('check_due').select(['id', 'status']).where('id', '=', skip.dueId).where('organization_id', '=', org).forUpdate().executeTakeFirst();
    if (!d) throw new Problem(404, 'due-not-found', 'Diese Kontrolle gibt es nicht mehr.');
    if (d.status === 'done' || d.status === 'skipped') return 'obsolete' as const;
    const reason = skip.reason.normalize('NFC');
    await tx.updateTable('check_due').set({ status: 'skipped', skip_reason: reason, resolved_at: new Date(), resolved_by: actor.userId }).where('id', '=', d.id).execute();
    await audit(tx, org, actor, { action: 'due.skipped', entityType: 'check_due', entityId: d.id, diff: { status: [d.status, 'skipped'], reason: [null, reason], performedBy: [null, who], offline: [null, true] } });
    return 'recorded' as const;
  });
}

