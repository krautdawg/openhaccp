import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { chainVerification, coverage, coverageQuery, entryDetail, entryList, entryListQuery } from '../../../shared/haccp/record.ts';
import { requireActor } from '../../auth/session.ts';
import { verifyChain } from '../../haccp/chain.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['record'];
const idParam = z.object({ id: z.uuid() });

/** Record (lane L3): entries with filters, detail with correction chain, coverage, chain check, entry files. */
export const recordRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/record/entries', { schema: { tags, summary: 'Protokoll: Einträge mit Filtern, neueste zuerst, seitenweise', querystring: entryListQuery, response: { 200: entryList } } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'read');
    throw notImplemented();
  });
  app.get('/record/entries/:id', { schema: { tags, summary: 'Eintrag mit Korrekturkette, Abweichung, Fälligkeit und Vorlagenversion', params: idParam, response: { 200: entryDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'read');
    throw notImplemented();
  });
  app.get('/record/coverage', { schema: { tags, summary: 'Lücken: je Tag und Vorlage fällig, erledigt, nachgetragen, versäumt, übersprungen', querystring: coverageQuery, response: { 200: coverage } } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'read');
    throw notImplemented();
  });
  app.get('/record/chain/verify', { schema: { tags, summary: 'Hash-Kette der Einträge nachrechnen', response: { 200: chainVerification } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    return verifyChain(db, actor.organizationId);
  });
  app.get('/record/files/:id', { schema: { tags, summary: 'Foto oder Unterschrift eines Eintrags der Organisation', params: idParam } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'read');
    throw notImplemented();
  });
};
