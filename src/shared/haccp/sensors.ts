import { z } from 'zod';
import { fieldKey } from './fields.ts';

/** Sensor sources, readings and alarms (lane W3). First version by W0. Ingest contract: design.md §4. */

export const sensorSource = z.object({
  id: z.uuid(),
  name: z.string(),
  equipmentId: z.uuid(),
  equipmentName: z.string(),
  templateId: z.uuid(),
  templateName: z.string(),
  fieldKey: z.string(),
  tokenPrefix: z.string(),
  alarmAfterMinutes: z.number(),
  silenceMinutes: z.number(),
  lastSeenAt: z.string().nullable(),
  lastValue: z.number().nullable(),
  openAlarms: z.number(),
  archived: z.boolean(),
  version: z.string(),
});
export const sensorSourceList = z.array(sensorSource);
export const sensorCreate = z.object({
  name: z.string().trim().min(1).max(80),
  equipmentId: z.uuid(),
  templateId: z.uuid(),
  fieldKey,
  alarmAfterMinutes: z.number().int().min(5).max(240).optional(),
  silenceMinutes: z.number().int().min(15).max(1440).optional(),
});
export const sensorPatch = sensorCreate.pick({ name: true, alarmAfterMinutes: true, silenceMinutes: true }).partial();
/** The token is shown once, here and after a rotation. */
export const sensorCreated = z.object({ source: sensorSource, token: z.string() });
export const readingsQuery = z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) });
export const reading = z.object({ id: z.uuid(), measuredAt: z.string(), receivedAt: z.string(), value: z.number() });
export const readingList = z.array(reading);
export const alarmListQuery = z.object({ status: z.enum(['open', 'closed']).optional() });
export const sensorAlarm = z.object({
  id: z.uuid(),
  sourceId: z.uuid(),
  sourceName: z.string(),
  kind: z.enum(['limit', 'silent']),
  openedAt: z.string(),
  since: z.string(),
  peakValue: z.number().nullable(),
  dueId: z.uuid().nullable(),
  status: z.enum(['open', 'closed']),
  closedAt: z.string().nullable(),
  closeReason: z.enum(['recovered', 'acknowledged', 'source_archived']).nullable(),
  closeNote: z.string().nullable(),
});
export const sensorAlarmList = z.array(sensorAlarm);
export const alarmClose = z.object({ note: z.string().trim().min(3).max(300) });

/** POST /ingest/readings (bearer token of one source). */
export const ingestBody = z.object({ readings: z.array(z.object({ at: z.iso.datetime({ offset: true }), value: z.number() })).min(1).max(500) });
export const ingestResult = z.object({
  accepted: z.number(),
  duplicates: z.number(),
  rejected: z.array(z.object({ index: z.number(), code: z.enum(['at-in-future', 'at-too-old', 'value-out-of-range']) })),
});
