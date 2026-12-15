import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { supplier, supplierCreate, supplierDetail, supplierList, supplierListQuery, supplierPatch } from '../../../shared/haccp/suppliers.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['suppliers'];
const idParam = z.object({ id: z.uuid() });

/** Suppliers (lane L4): list, create, detail with goods-in entries, change, archive. */
export const supplierRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/suppliers', { schema: { tags, summary: 'Lieferanten', querystring: supplierListQuery, response: { 200: supplierList } } }, async (req) => {
    requirePermission(requireActor(req), 'suppliers', 'read');
    throw notImplemented();
  });
  app.post('/suppliers', { schema: { tags, summary: 'Lieferant anlegen', body: supplierCreate, response: { 201: supplier } } }, async (req) => {
    requirePermission(requireActor(req), 'suppliers', 'write');
    throw notImplemented();
  });
  app.get('/suppliers/:id', { schema: { tags, summary: 'Lieferant mit den letzten 50 Wareneingängen', params: idParam, response: { 200: supplierDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'suppliers', 'read');
    throw notImplemented();
  });
  app.patch('/suppliers/:id', { schema: { tags, summary: 'Lieferant ändern (If-Match)', params: idParam, body: supplierPatch, response: { 200: supplier } } }, async (req) => {
    requirePermission(requireActor(req), 'suppliers', 'write');
    throw notImplemented();
  });
  app.post('/suppliers/:id/archive', { schema: { tags, summary: 'Lieferant archivieren (bleibt in alten Einträgen sichtbar)', params: idParam, body: z.object({}).optional(), response: { 200: supplier } } }, async (req) => {
    requirePermission(requireActor(req), 'suppliers', 'write');
    throw notImplemented();
  });
};
