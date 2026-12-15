import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { deviationClose, deviationDetail, deviationList, deviationListQuery, deviationPatch, followUpCreate } from '../../../shared/haccp/deviations.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['deviations'];
const idParam = z.object({ id: z.uuid() });

/** Deviations (lane L3): list, detail, note, follow-up check, close. */
export const deviationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/deviations', { schema: { tags, summary: 'Abweichungen, offene zuerst', querystring: deviationListQuery, response: { 200: deviationList } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'read');
    throw notImplemented();
  });
  app.get('/deviations/:id', { schema: { tags, summary: 'Abweichung mit Eintrag und Nachkontrolle', params: idParam, response: { 200: deviationDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'read');
    throw notImplemented();
  });
  app.patch('/deviations/:id', { schema: { tags, summary: 'Notiz zur Abweichung (If-Match)', params: idParam, body: deviationPatch, response: { 200: deviationDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'write');
    throw notImplemented();
  });
  app.post('/deviations/:id/follow-up', { schema: { tags, summary: 'Nachkontrolle anfordern (erscheint als Fälligkeit auf Heute)', params: idParam, body: followUpCreate, response: { 200: deviationDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'write');
    throw notImplemented();
  });
  app.post('/deviations/:id/close', { schema: { tags, summary: 'Abweichung mit Abschlussnotiz schließen (nicht vor der Nachkontrolle)', params: idParam, body: deviationClose, response: { 200: deviationDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'deviations', 'write');
    throw notImplemented();
  });
};
