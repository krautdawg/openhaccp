import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { inspectionView } from '../../../shared/haccp/exports.ts';
import { notImplemented } from '../../http/problem.ts';

const tags = ['exports'];
const tokenParam = z.object({ token: z.string().min(20).max(200) });
const publicRoute = { security: [] };

/** Public inspector link (lane L6): no sign-in, rate limited, exactly the link's scope; 410 when expired or revoked. */
export const inspectRoutes: FastifyPluginAsyncZod = async (app) => {
  const limited = { config: { rateLimit: { max: Math.min(app.authRateLimit * 6, 600), timeWindow: '1 minute' } } };

  app.get('/inspect/:token', { ...limited, schema: { ...publicRoute, tags, summary: 'Ausschnitt des Protokolls für die Lebensmittelkontrolle', params: tokenParam, response: { 200: inspectionView } } }, async () => {
    throw notImplemented();
  });
  app.get('/inspect/:token/inspection.pdf', { ...limited, schema: { ...publicRoute, tags, summary: 'Kontroll-PDF genau dieses Ausschnitts', params: tokenParam } }, async () => {
    throw notImplemented();
  });
};
