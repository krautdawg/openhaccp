import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { bundleQuery, offlineBundle, syncDiscard, syncRequest, syncResponse } from '../../../shared/haccp/sync.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['checks'];

/**
 * Offline capture (lane W2, design.md of haccp-wave-2, §3): the bundle for the device, the sync of queued items through
 * `recordEntry(…, { fromSync })`, and discarding a queued item with reason. Stub by W0: permissions and input are
 * checked, the handlers answer 501.
 */
export const syncRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/sync/bundle', { schema: { tags, summary: 'Offline-Paket: Vorlagen, Grenzwerte, Heute und Morgen, Personen (ohne Kontaktdaten)', querystring: bundleQuery, response: { 200: offlineBundle } } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'read');
    throw notImplemented();
  });

  app.post('/sync/entries', { schema: { tags, summary: 'Einträge aus der Warteschlange eines Geräts senden (bis 50, je Eintrag ein Ergebnis)', body: syncRequest, response: { 200: syncResponse } } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'write');
    throw notImplemented();
  });

  app.post('/sync/discarded', { schema: { tags, summary: 'Einen Eintrag der Warteschlange mit Grund verwerfen (Inhalt bleibt im Protokoll)', body: syncDiscard } }, async (req) => {
    requirePermission(requireActor(req), 'checks', 'write');
    throw notImplemented();
  });
};
