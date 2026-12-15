import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { alarmClose, alarmListQuery, readingList, readingsQuery, sensorAlarm, sensorAlarmList, sensorCreate, sensorCreated, sensorPatch, sensorSource, sensorSourceList } from '../../../shared/haccp/sensors.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['sensors'];
const idParam = z.object({ id: z.uuid() });

/**
 * Sensor sources, readings and alarms, module plan, lane W3 (design.md of haccp-wave-2, §3 and §4). Stub by W0:
 * permissions and input are checked, the handlers answer 501. Processing lives in src/server/sensors/.
 */
export const sensorRoutes: FastifyPluginAsyncZod = async (app) => {
  const stub = (need: 'read' | 'write') => async (req: Parameters<typeof requireActor>[0]) => {
    requirePermission(requireActor(req), 'plan', need);
    throw notImplemented();
  };
  app.get('/sensors', { schema: { tags, summary: 'Messquellen mit letztem Wert und offenen Alarmen', response: { 200: sensorSourceList } } }, stub('read'));
  app.post('/sensors', { schema: { tags, summary: 'Messquelle anlegen (das Token wird einmal gezeigt)', body: sensorCreate, response: { 201: sensorCreated } } }, stub('write'));
  app.get('/sensors/alarms', { schema: { tags, summary: 'Fühler-Alarme', querystring: alarmListQuery, response: { 200: sensorAlarmList } } }, stub('read'));
  app.post('/sensors/alarms/:id/close', { schema: { tags, summary: 'Alarm mit Notiz quittieren', params: idParam, body: alarmClose, response: { 200: sensorAlarm } } }, stub('write'));
  app.patch('/sensors/:id', { schema: { tags, summary: 'Messquelle ändern (If-Match)', params: idParam, body: sensorPatch, response: { 200: sensorSource } } }, stub('write'));
  app.post('/sensors/:id/rotate-token', { schema: { tags, summary: 'Neues Token (das alte gilt sofort nicht mehr)', params: idParam, response: { 200: sensorCreated } } }, stub('write'));
  app.post('/sensors/:id/archive', { schema: { tags, summary: 'Messquelle archivieren (offene Alarme schließen)', params: idParam, response: { 200: sensorSource } } }, stub('write'));
  app.get('/sensors/:id/readings', { schema: { tags, summary: 'Messwerte einer Quelle (höchstens 31 Tage)', params: idParam, querystring: readingsQuery, response: { 200: readingList } } }, stub('read'));
};
