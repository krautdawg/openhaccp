import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { conceptDraftCreate, conceptDraftSave, conceptOverview, conceptRelease, conceptVersion } from '../../../shared/haccp/concept.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['haccp'];
const idParam = z.object({ id: z.uuid() });

/** HACCP concept (lane L5): one draft, frozen released versions, PDF. */
export const conceptRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/haccp/concept', { schema: { tags, summary: 'HACCP-Konzept: gültige Version, Entwurf, alle Versionen', response: { 200: conceptOverview } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'read');
    throw notImplemented();
  });
  app.get('/haccp/concept/versions/:id', { schema: { tags, summary: 'Eine Version mit ihren Schritten', params: idParam, response: { 200: conceptVersion } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'read');
    throw notImplemented();
  });
  app.post('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf anlegen (aus der gültigen Version oder der Startvorlage)', body: conceptDraftCreate, response: { 201: conceptVersion } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'write');
    throw notImplemented();
  });
  app.put('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf speichern (If-Match)', body: conceptDraftSave, response: { 200: conceptVersion } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'write');
    throw notImplemented();
  });
  app.delete('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf verwerfen', body: z.object({}).optional(), response: { 204: z.null() } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'write');
    throw notImplemented();
  });
  app.post('/haccp/concept/draft/release', { schema: { tags, summary: 'Entwurf freigeben (danach unveränderlich)', body: conceptRelease, response: { 200: conceptVersion } } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'write');
    throw notImplemented();
  });
  app.get('/haccp/concept/versions/:id/pdf', { schema: { tags, summary: 'Version als PDF', params: idParam } }, async (req) => {
    requirePermission(requireActor(req), 'haccp', 'read');
    throw notImplemented();
  });
};
