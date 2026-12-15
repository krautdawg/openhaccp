import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  pinSet,
  staffCreate,
  staffDueList,
  staffDueQuery,
  staffFileQuery,
  staffList,
  staffListQuery,
  staffMember,
  staffPatch,
  staffRecord,
  staffRecordCreate,
  staffRecordList,
  staffRecordPatch,
  staffSettings,
  staffSettingsPatch,
} from '../../../shared/haccp/staff.ts';
import { requireActor } from '../../auth/session.ts';
import { notImplemented } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['staff'];
const idParam = z.object({ id: z.uuid() });
const personParam = z.object({ personId: z.uuid() });
const none = z.object({}).optional();

/** Team (lane L4): staff members, PIN, records with files, due dates, settings. */
export const staffRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/staff', { schema: { tags, summary: 'Mitarbeitende mit Stand der Nachweise', querystring: staffListQuery, response: { 200: staffList } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.post('/staff', { schema: { tags, summary: 'Mitarbeiter:in anlegen (eine Person im Team)', body: staffCreate, response: { 201: staffMember } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.get('/staff/due', { schema: { tags, summary: 'Fällige, bald fällige und fehlende Nachweise', querystring: staffDueQuery, response: { 200: staffDueList } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.get('/staff/settings', { schema: { tags, summary: 'Abstände der IfSG-Belehrung und der Hygieneschulung', response: { 200: staffSettings } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.patch('/staff/settings', { schema: { tags, summary: 'Abstände ändern (If-Match)', body: staffSettingsPatch, response: { 200: staffSettings } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.patch('/staff/records/:id', { schema: { tags, summary: 'Nachweis ändern (If-Match)', params: idParam, body: staffRecordPatch, response: { 200: staffRecord } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.put('/staff/records/:id/file', { schema: { tags, summary: 'Bescheinigung oder Unterschrift zum Nachweis hochladen (PDF, JPEG, PNG; application/octet-stream mit X-File-Type)', params: idParam, querystring: staffFileQuery, response: { 200: staffRecord } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.get('/staff/records/:id/file', { schema: { tags, summary: 'Datei eines Nachweises', params: idParam, querystring: staffFileQuery } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.get('/staff/:personId', { schema: { tags, summary: 'Mitarbeiter:in', params: personParam, response: { 200: staffMember } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.patch('/staff/:personId', { schema: { tags, summary: 'Mitarbeiter:in ändern, Zugang verknüpfen (If-Match)', params: personParam, body: staffPatch, response: { 200: staffMember } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.put('/staff/:personId/pin', { schema: { tags, summary: 'PIN setzen (Team schreiben, oder die eigene verknüpfte Person)', params: personParam, body: pinSet, response: { 204: z.null() } } }, async (req) => {
    requireActor(req);
    throw notImplemented();
  });
  app.post('/staff/:personId/pin/unlock', { schema: { tags, summary: 'Gesperrte PIN entsperren', params: personParam, body: none, response: { 204: z.null() } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
  app.get('/staff/:personId/records', { schema: { tags, summary: 'Nachweise einer Person', params: personParam, response: { 200: staffRecordList } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'read');
    throw notImplemented();
  });
  app.post('/staff/:personId/records', { schema: { tags, summary: 'Nachweis erfassen', params: personParam, body: staffRecordCreate, response: { 201: staffRecord } } }, async (req) => {
    requirePermission(requireActor(req), 'staff', 'write');
    throw notImplemented();
  });
};
