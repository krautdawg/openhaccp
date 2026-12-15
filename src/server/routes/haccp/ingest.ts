import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ingestBody, ingestResult } from '../../../shared/haccp/sensors.ts';
import { notImplemented } from '../../http/problem.ts';

/**
 * Sensor ingest, lane W3 (design.md of haccp-wave-2, §4): `Authorization: Bearer ohs_<prefix>_<secret>` of one source,
 * no session, no cookie (app.ts skips session auth for this path). Stub by W0: validates the body, answers 501.
 */
export const ingestRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/ingest/readings', { bodyLimit: 256 * 1024, schema: { tags: ['ingest'], summary: 'Messwerte einer Messquelle einliefern (Token der Quelle)', body: ingestBody, security: [{ sensorToken: [] }], response: { 202: ingestResult } } }, async () => {
    throw notImplemented();
  });
};
