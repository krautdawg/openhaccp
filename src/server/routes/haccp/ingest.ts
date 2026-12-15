import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ingestBody, ingestResult } from '../../../shared/haccp/sensors.ts';
import { Problem } from '../../http/problem.ts';
import { hashToken } from '../../sensors/index.ts';
import { ingestReadings } from '../../sensors/process.ts';

const bearer = (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7).trim() : '');

/**
 * Sensor ingest (design.md of haccp-wave-2, §4): `Authorization: Bearer ohs_<prefix>_<secret>` of one source, no
 * session, no cookie (app.ts skips session auth for this path). 256 KB, 120 requests per minute per token.
 */
export const ingestRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  app.post(
    '/ingest/readings',
    {
      bodyLimit: 256 * 1024,
      config: { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: (req) => `ingest:${hashToken(bearer(req.headers.authorization)).slice(0, 32)}` } },
      schema: { tags: ['ingest'], summary: 'Messwerte einer Messquelle einliefern (Token der Quelle)', body: ingestBody, security: [{ sensorToken: [] }], response: { 202: ingestResult } },
    },
    async (req, reply) => {
      const token = bearer(req.headers.authorization);
      const source = token.startsWith('ohs_')
        ? await db.selectFrom('sensor_source').selectAll().where('token_hash', '=', hashToken(token)).where('archived_at', 'is', null).executeTakeFirst()
        : undefined;
      if (!source) throw new Problem(401, 'invalid-token', 'Das Token gehört zu keiner aktiven Messquelle.', 'Leg das Token unter Sensoren neu an und trag es im Gateway ein.');
      reply.status(202);
      return ingestReadings(db, source, req.body.readings);
    },
  );
};
