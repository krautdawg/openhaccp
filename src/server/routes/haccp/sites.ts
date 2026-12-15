import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { area, areaCreate, areaList, areaListQuery, areaPatch, site, siteCreate, siteList, sitePatch, stationList, stationProfile } from '../../../shared/haccp/sites.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['plan'];
const idParam = z.object({ id: z.uuid() });

/**
 * Sites, areas (module plan) and station profiles (module settings), lane W4 (design.md of haccp-wave-2, §3). Stub by
 * W0: permissions and input are checked, the handlers answer 501.
 */
export const siteRoutes: FastifyPluginAsyncZod = async (app) => {
  const stub = (module: 'plan' | 'settings', need: 'read' | 'write') => async (req: Parameters<typeof requireActor>[0]) => {
    requirePermission(requireActor(req), module, need);
    throw notImplemented();
  };

  app.get('/sites', { schema: { tags, summary: 'Standorte', response: { 200: siteList } } }, stub('plan', 'read'));
  app.post('/sites', { schema: { tags, summary: 'Standort anlegen', body: siteCreate, response: { 201: site } } }, stub('plan', 'write'));
  app.patch('/sites/:id', { schema: { tags, summary: 'Standort ändern (If-Match)', params: idParam, body: sitePatch, response: { 200: site } } }, stub('plan', 'write'));
  app.post('/sites/:id/archive', { schema: { tags, summary: 'Standort archivieren (nicht den letzten, nicht mit aktiven Geräten)', params: idParam, response: { 200: site } } }, stub('plan', 'write'));

  app.get('/areas', { schema: { tags, summary: 'Bereiche eines Standorts', querystring: areaListQuery, response: { 200: areaList } } }, stub('plan', 'read'));
  app.post('/areas', { schema: { tags, summary: 'Bereich anlegen', body: areaCreate, response: { 201: area } } }, stub('plan', 'write'));
  app.patch('/areas/:id', { schema: { tags, summary: 'Bereich ändern (If-Match)', params: idParam, body: areaPatch, response: { 200: area } } }, stub('plan', 'write'));
  app.post('/areas/:id/archive', { schema: { tags, summary: 'Bereich archivieren (Geräte und Vorlagen verlieren den Bereich)', params: idParam, response: { 200: area } } }, stub('plan', 'write'));

  app.get('/stations', { schema: { tags: ['settings'], summary: 'Stationszugänge mit Standort und Sprachen', response: { 200: stationList } } }, stub('settings', 'read'));
  app.put('/stations/:userId', { schema: { tags: ['settings'], summary: 'Stationsprofil setzen: Standort und Sprachen', params: z.object({ userId: z.uuid() }), body: stationProfile } }, stub('settings', 'write'));
};
