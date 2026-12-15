import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { allergenSheetQuery, dishCreate, dishDetail, dishList, dishListQuery, dishPatch, dishVersionCreate } from '../../../shared/haccp/allergens.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['allergens'];
const idParam = z.object({ id: z.uuid() });

/** Allergens (lane L5): dishes with immutable versions of the 14 groups, the allergen sheet PDF. */
export const allergenRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/allergens/dishes', { schema: { tags, summary: 'Gerichte mit aktuellen Allergenangaben', querystring: dishListQuery, response: { 200: dishList } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'read');
    throw notImplemented();
  });
  app.post('/allergens/dishes', { schema: { tags, summary: 'Gericht mit allen 14 Allergengruppen anlegen', body: dishCreate, response: { 201: dishDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'write');
    throw notImplemented();
  });
  app.get('/allergens/dishes/:id', { schema: { tags, summary: 'Gericht mit allen Fassungen', params: idParam, response: { 200: dishDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'read');
    throw notImplemented();
  });
  app.patch('/allergens/dishes/:id', { schema: { tags, summary: 'Name, Kategorie, Reihenfolge ändern (If-Match)', params: idParam, body: dishPatch, response: { 200: dishDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'write');
    throw notImplemented();
  });
  app.post('/allergens/dishes/:id/versions', { schema: { tags, summary: 'Neue Fassung der Allergenangaben', params: idParam, body: dishVersionCreate, response: { 201: dishDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'write');
    throw notImplemented();
  });
  app.post('/allergens/dishes/:id/archive', { schema: { tags, summary: 'Gericht archivieren', params: idParam, body: z.object({}).optional(), response: { 200: dishDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'write');
    throw notImplemented();
  });
  app.get('/allergens/sheet.pdf', { schema: { tags, summary: 'Allergenblatt als PDF-Mappe', querystring: allergenSheetQuery } }, async (req) => {
    requirePermission(requireActor(req), 'allergens', 'read');
    throw notImplemented();
  });
};
