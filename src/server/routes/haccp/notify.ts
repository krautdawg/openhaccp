import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { notifyPrefs, notifyPrefsSet, notifySettings, notifySettingsPatch, outbox, outboxQuery, unsubscribeBody } from '../../../shared/haccp/notify.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented, Problem } from '../../http/problem.ts';
import { isStation, requirePermission, type Actor } from '../../policy.ts';

const tags = ['notify'];

/** Own notification settings: a signed-in account, not a station and not an API key. */
const requireOwnAccount = (actor: Actor) => {
  if (actor.kind !== 'user' || isStation(actor)) throw new Problem(403, 'forbidden', 'Benachrichtigungen stellt jeder Zugang für sich ein.', 'Stationen und API-Schlüssel bekommen keine E-Mails.');
};

/**
 * E-mail notifications, lane W3 (design.md of haccp-wave-2, §3 and §7). Stub by W0: permissions and input are checked,
 * the handlers answer 501. The jobs live in src/server/notify/.
 */
export const notifyRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/notify/prefs', { schema: { tags, summary: 'Eigene Benachrichtigungen', response: { 200: notifyPrefs } } }, async (req) => {
    requireOwnAccount(requireActor(req));
    throw notImplemented();
  });
  app.put('/notify/prefs', { schema: { tags, summary: 'Eigene Benachrichtigungen ein- und ausschalten', body: notifyPrefsSet, response: { 200: notifyPrefs } } }, async (req) => {
    requireOwnAccount(requireActor(req));
    throw notImplemented();
  });
  app.post('/notify/test', { schema: { tags, summary: 'Test-E-Mail an die eigene Adresse (höchstens 3 je Stunde)' } }, async (req) => {
    requireOwnAccount(requireActor(req));
    throw notImplemented();
  });
  app.get('/notify/settings', { schema: { tags, summary: 'Benachrichtigungen des Betriebs: Tagesbericht, Erinnerung, Eskalation', response: { 200: notifySettings } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    throw notImplemented();
  });
  app.patch('/notify/settings', { schema: { tags, summary: 'Benachrichtigungen des Betriebs ändern (If-Match)', body: notifySettingsPatch, response: { 200: notifySettings } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.get('/notify/outbox', { schema: { tags, summary: 'Die letzten 100 Benachrichtigungen (ohne Text)', querystring: outboxQuery, response: { 200: outbox } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'write');
    throw notImplemented();
  });
  app.post('/notify/unsubscribe', { schema: { tags, summary: 'Abmeldelink: diese Art Benachrichtigung für diesen Zugang abschalten', body: unsubscribeBody, security: [] } }, async () => {
    throw notImplemented();
  });
};
