import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { csvExportQuery, inspectionExportRequest, inspectorLink, inspectorLinkCreate, inspectorLinkCreated, inspectorLinkList } from '../../../shared/haccp/exports.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['exports'];
const idParam = z.object({ id: z.uuid() });

/** Exports for the food inspector (lane L6): PDF, CSV, inspector links. */
export const exportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/exports/inspection.pdf', { schema: { tags, summary: 'Kontroll-PDF für einen Zeitraum (höchstens 366 Tage)', body: inspectionExportRequest } }, async (req) => {
    requirePermission(requireActor(req), 'exports', 'read');
    throw notImplemented();
  });
  app.get('/exports/checks.csv', { schema: { tags, summary: 'Einträge als CSV (UTF-8 mit BOM, Semikolon)', querystring: csvExportQuery } }, async (req) => {
    requirePermission(requireActor(req), 'exports', 'read');
    throw notImplemented();
  });
  app.get('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Links', response: { 200: inspectorLinkList } } }, async (req) => {
    requirePermission(requireActor(req), 'exports', 'write');
    throw notImplemented();
  });
  app.post('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Link erzeugen (das Token wird nur einmal angezeigt)', body: inspectorLinkCreate, response: { 201: inspectorLinkCreated } } }, async (req) => {
    requirePermission(requireActor(req), 'exports', 'write');
    throw notImplemented();
  });
  app.post('/exports/inspector-links/:id/revoke', { schema: { tags, summary: 'Prüf-Link widerrufen', params: idParam, body: z.object({}).optional(), response: { 200: inspectorLink } } }, async (req) => {
    requirePermission(requireActor(req), 'exports', 'write');
    throw notImplemented();
  });
};
