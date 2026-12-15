import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  closedDay,
  closedDayCreate,
  closedDayList,
  equipment,
  equipmentCreate,
  equipmentList,
  equipmentListQuery,
  equipmentPatch,
  haccpSettings,
  haccpSettingsPatch,
  limitProfile,
  limitProfileChange,
  limitProfileList,
  limitProfileVersions,
  templateCreate,
  templateDetail,
  templateList,
  templateListQuery,
  templatePatch,
  templateVersionCreate,
} from '../../../shared/haccp/plan.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['plan'];
const idParam = z.object({ id: z.uuid() });
const keyParam = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) });
const none = z.object({}).optional();

/** Plan (lane L1): equipment, limit profiles, templates, closed days, settings. L0 registered the routes with schemas and permissions. */
export const planRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/plan/equipment', { schema: { tags, summary: 'Geräte und Messstellen', querystring: equipmentListQuery, response: { 200: equipmentList } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/plan/equipment', { schema: { tags, summary: 'Gerät anlegen', body: equipmentCreate, response: { 201: equipment } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.patch('/plan/equipment/:id', { schema: { tags, summary: 'Gerät ändern (If-Match)', params: idParam, body: equipmentPatch, response: { 200: equipment } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.post('/plan/equipment/:id/archive', { schema: { tags, summary: 'Gerät archivieren (keine neuen Fälligkeiten, alte Einträge bleiben)', params: idParam, body: none, response: { 200: equipment } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });

  app.get('/plan/limit-profiles', { schema: { tags, summary: 'Grenzwertprofile (aktuelle Version, Zahl der Versionen)', response: { 200: limitProfileList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    // Cheap and needed by every page that shows a limit: a working list until L1 adds history and changes.
    const rows = await db.selectFrom('limit_profile').selectAll().where('organization_id', '=', actor.organizationId).orderBy('key').orderBy('version', 'desc').execute();
    const out = new Map<string, (typeof rows)[number] & { versions: number }>();
    for (const r of rows) {
      const cur = out.get(r.key);
      if (cur) cur.versions++;
      else out.set(r.key, { ...r, versions: 1 });
    }
    return [...out.values()].map((r) => ({ id: r.id, key: r.key, version: r.version, label: r.label, min: r.min_c, max: r.max_c, loosestMin: r.loosest_min_c, loosestMax: r.loosest_max_c, basis: r.legal_basis, sourceUrl: r.source_url, changeReason: r.change_reason, createdAt: r.created_at.toISOString(), versions: r.versions }));
  });
  app.get('/plan/limit-profiles/:key/versions', { schema: { tags, summary: 'Versionen eines Grenzwertprofils', params: keyParam, response: { 200: limitProfileVersions } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/plan/limit-profiles/:key/versions', { schema: { tags, summary: 'Grenzwert ändern: neue Profilversion mit Begründung (gesetzliche Profile nur strenger)', params: keyParam, body: limitProfileChange, response: { 201: limitProfile } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });

  app.get('/plan/templates', { schema: { tags, summary: 'Prüfvorlagen', querystring: templateListQuery, response: { 200: templateList } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.get('/plan/templates/:id', { schema: { tags, summary: 'Prüfvorlage mit Versionen und Geräten', params: idParam, response: { 200: templateDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/plan/templates', { schema: { tags, summary: 'Prüfvorlage anlegen (Version 1)', body: templateCreate, response: { 201: templateDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.patch('/plan/templates/:id', { schema: { tags, summary: 'Prüfvorlage ändern: Name, Zeitplan, aktiv, Reihenfolge, Geräte, Aufbewahrung (If-Match)', params: idParam, body: templatePatch, response: { 200: templateDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.post('/plan/templates/:id/versions', { schema: { tags, summary: 'Neue Version der Felder, Grenzwerte und Maßnahmen mit Änderungsnotiz', params: idParam, body: templateVersionCreate, response: { 201: templateDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.post('/plan/templates/:id/archive', { schema: { tags, summary: 'Prüfvorlage archivieren', params: idParam, body: none, response: { 200: templateDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });

  app.get('/plan/closed-days', { schema: { tags, summary: 'Ruhetage', response: { 200: closedDayList } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/plan/closed-days', { schema: { tags, summary: 'Ruhetag eintragen (offene Fälligkeiten an dem Tag entfallen)', body: closedDayCreate, response: { 201: closedDay } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.delete('/plan/closed-days/:id', { schema: { tags, summary: 'Ruhetag entfernen', params: idParam, body: none, response: { 204: z.null() } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });

  app.get('/plan/settings', { schema: { tags, summary: 'HACCP-Einstellungen (Spanne für „nachgetragen“, mündliche Allergenauskunft)', response: { 200: haccpSettings } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.patch('/plan/settings', { schema: { tags, summary: 'HACCP-Einstellungen ändern (If-Match)', body: haccpSettingsPatch, response: { 200: haccpSettings } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
};
