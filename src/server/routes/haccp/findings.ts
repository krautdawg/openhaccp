import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { findingClose, findingDetail, findingList, findingListQuery, findingPatch } from '../../../shared/haccp/findings.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['deviations'];
const idParam = z.object({ id: z.uuid() });

/**
 * Findings (Mängel) of audit entries, module deviations, lane W5 (design.md of haccp-wave-2, §3). Stub by W0:
 * permissions and input are checked, the handlers answer 501. Findings are created by the engine (findings.ts).
 */
export const findingRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/findings', { schema: { tags, summary: 'Mängelliste', querystring: findingListQuery, response: { 200: findingList } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'read');
    throw notImplemented();
  });
  app.get('/findings/:id', { schema: { tags, summary: 'Ein Mangel mit dem Eintrag der Begehung', params: idParam, response: { 200: findingDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'read');
    throw notImplemented();
  });
  app.patch('/findings/:id', { schema: { tags, summary: 'Verantwortlich, Frist und Notiz setzen (If-Match)', params: idParam, body: findingPatch, response: { 200: findingDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'write');
    throw notImplemented();
  });
  app.post('/findings/:id/close', { schema: { tags, summary: 'Mangel als erledigt abschließen (mit Notiz)', params: idParam, body: findingClose, response: { 200: findingDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'write');
    throw notImplemented();
  });
};
