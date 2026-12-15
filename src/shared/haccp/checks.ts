import { z } from 'zod';
import { correctiveAction, entryValues, evaluation, resolvedLimit, templateDefinition } from './fields.ts';
import { TEMPLATE_CATEGORIES } from './labels.ts';

/** Capture: Heute, the capture form, performers, entries (lane L2). First version by L0. */

export const todayQuery = z.object({ date: z.iso.date().optional() });

export const dueView = z.object({
  id: z.uuid(),
  templateId: z.uuid(),
  templateName: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  equipmentId: z.uuid().nullable(),
  equipmentName: z.string().nullable(),
  dueOn: z.string(),
  slot: z.string(),
  windowStart: z.string(),
  windowEnd: z.string(),
  status: z.enum(['open', 'done', 'missed', 'skipped']),
  entryId: z.uuid().nullable(),
  outcome: z.enum(['ok', 'deviation']).nullable(),
  late: z.boolean().nullable(),
  skipReason: z.string().nullable(),
  followUpOfDeviationId: z.uuid().nullable(),
  limits: z.array(resolvedLimit),
});
export type DueView = z.infer<typeof dueView>;
export const due = dueView;

export const onDemandTemplate = z.object({
  id: z.uuid(),
  name: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  scope: z.enum(['organization', 'equipment']),
  equipment: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const todayView = z.object({
  date: z.string(),
  timeZone: z.string(),
  /** Open dues of today (and earlier, still in their window), then today's done and skipped ones. */
  dues: z.array(dueView),
  /** Missed dues of the last 7 days: "Versäumt – nachtragen". */
  missed: z.array(dueView),
  onDemand: z.array(onDemandTemplate),
});
export type TodayView = z.infer<typeof todayView>;

export const captureQuery = z.object({ equipmentId: z.uuid().optional() });
export const captureForm = z.object({
  templateId: z.uuid(),
  templateName: z.string(),
  versionId: z.uuid(),
  version: z.number(),
  definition: templateDefinition,
  equipment: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  limits: z.array(resolvedLimit),
  /** Active suppliers for choice fields with source "suppliers". */
  suppliers: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const performer = z.object({ id: z.uuid(), displayName: z.string(), initials: z.string(), hasPin: z.boolean(), locked: z.boolean() });
export const performerList = z.array(performer);

export const performerInput = z.object({ personId: z.uuid(), pin: z.string().regex(/^\d{4}$/, 'Vier Ziffern.') });

export const entryDraft = z.object({ templateId: z.uuid(), equipmentId: z.uuid().nullish(), values: entryValues });

export const entryCreate = z.object({
  templateId: z.uuid(),
  equipmentId: z.uuid().nullish(),
  dueId: z.uuid().nullish(),
  performedAt: z.iso.datetime({ offset: true }),
  values: entryValues,
  correctiveAction: correctiveAction.nullish(),
  performer: performerInput.nullish(),
});
export type EntryCreate = z.infer<typeof entryCreate>;

export const entryCorrection = z.object({
  values: entryValues,
  reason: z.string().trim().min(3).max(500),
  correctiveAction: correctiveAction.nullish(),
  performer: performerInput.nullish(),
});

export const entry = z.object({
  id: z.uuid(),
  seq: z.number(),
  templateId: z.uuid(),
  templateVersionId: z.uuid(),
  templateName: z.string().nullable(),
  equipmentId: z.uuid().nullable(),
  equipmentName: z.string().nullable(),
  dueId: z.uuid().nullable(),
  performedAt: z.string(),
  recordedAt: z.string(),
  performerId: z.uuid(),
  performerLabel: z.string().nullable(),
  recordedBy: z.string(),
  via: z.enum(['personal', 'station', 'api']),
  values: z.record(z.string(), z.unknown()),
  evaluation,
  outcome: z.enum(['ok', 'deviation']),
  correctiveAction: z.object({ key: z.string().optional(), text: z.string() }).nullable(),
  late: z.boolean(),
  correctsEntryId: z.uuid().nullable(),
  correctionReason: z.string().nullable(),
  correctedByEntryId: z.uuid().nullable(),
  deviationId: z.uuid().nullable(),
  hash: z.string(),
});
export type Entry = z.infer<typeof entry>;

export const dueSkip = z.object({ reason: z.string().trim().min(3).max(300), performer: performerInput.nullish() });

/** templateId sets how long the file is kept (the template's retention, default 2 years). */
export const fileUploadQuery = z.object({ purpose: z.enum(['photo', 'signature']), templateId: z.uuid().optional() });
export const uploadedFile = z.object({ id: z.uuid() });

export { evaluation };
