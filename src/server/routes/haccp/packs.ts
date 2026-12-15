import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { onboardingStatus, packDetail, packInstall, packInstallResult, packList } from '../../../shared/haccp/packs.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['packs'];
const keyParam = z.object({ key: z.string().regex(/^[a-z_]{2,40}$/) });

/** Packs and the onboarding wizard (lane L7). */
export const packRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/packs', { schema: { tags, summary: 'Vorlagenpakete je Betriebsart', response: { 200: packList } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.get('/packs/:key', { schema: { tags, summary: 'Ein Vorlagenpaket mit Vorlagen und weiterführenden Quellen', params: keyParam, response: { 200: packDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/packs/:key/install', { schema: { tags, summary: 'Paket installieren (nur fehlende Vorlagen kommen hinzu)', params: keyParam, body: packInstall, response: { 200: packInstallResult } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.get('/onboarding', { schema: { tags, summary: 'Stand der Einrichtung', response: { 200: onboardingStatus } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.post('/onboarding/complete', { schema: { tags, summary: 'Einrichtung abschließen', body: z.object({}).optional(), response: { 200: onboardingStatus } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
};
