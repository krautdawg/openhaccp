import { z } from 'zod';
import { captureForm, entryCreate, performerInput, performerList, todayView } from './checks.ts';
import { LANGS, templateTexts } from './i18n.ts';

/** Offline capture: bundle, sync of queued items, discard with reason (lane W2). First version by W0. design.md §3, §5. */

export const deviceId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/, 'Geräte-ID: 8 bis 64 Zeichen, Buchstaben, Ziffern und -.');

export const bundleQuery = z.object({ siteId: z.uuid().optional(), langs: z.string().max(40).optional() });
export const offlineBundle = z.object({
  generatedAt: z.string(),
  serverNow: z.string(),
  siteId: z.uuid().nullable(),
  lateGraceMinutes: z.number(),
  sites: z.array(z.object({ id: z.uuid(), name: z.string() })),
  areas: z.array(z.object({ id: z.uuid(), name: z.string(), color: z.string().nullable() })),
  equipment: z.array(z.object({ id: z.uuid(), name: z.string(), areaId: z.uuid().nullable() })),
  closedDays: z.array(z.string()),
  today: z.array(todayView),
  forms: z.array(captureForm),
  texts: z.record(z.enum(LANGS), z.record(z.string(), templateTexts)),
  performers: performerList,
});
export type OfflineBundle = z.infer<typeof offlineBundle>;

export const syncItem = z.object({
  clientId: z.uuid(),
  kind: z.enum(['entry', 'skip']),
  queuedAt: z.iso.datetime({ offset: true }),
  entry: entryCreate.omit({ performer: true }).optional(),
  skip: z.object({ dueId: z.uuid(), reason: z.string().trim().min(3).max(300) }).optional(),
  performer: performerInput.optional(),
});
export const syncRequest = z.object({ deviceId, deviceNow: z.iso.datetime({ offset: true }), items: z.array(syncItem).min(1).max(50) });
export type SyncRequest = z.infer<typeof syncRequest>;
export const syncResult = z.object({
  clientId: z.uuid(),
  status: z.enum(['recorded', 'duplicate', 'obsolete', 'conflict']),
  entryId: z.uuid().optional(),
  code: z.string().optional(),
  detail: z.string().optional(),
});
export const syncResponse = z.object({ serverNow: z.string(), clockSkewMs: z.number(), results: z.array(syncResult) });
export type SyncResponse = z.infer<typeof syncResponse>;

export const syncDiscard = z.object({
  deviceId,
  clientId: z.uuid(),
  reason: z.string().trim().min(3).max(300),
  summary: z.object({
    kind: z.enum(['entry', 'skip']),
    templateId: z.uuid(),
    equipmentId: z.uuid().nullish(),
    performedAt: z.string(),
    values: z.record(z.string(), z.unknown()),
    performerPersonId: z.uuid().nullish(),
  }),
  approver: performerInput.optional(),
});
