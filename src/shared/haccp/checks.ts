import { z } from 'zod';
import { correctiveAction, entryValues, evaluation, resolvedLimit, templateDefinition } from './fields.ts';
import { templateTexts, LANGS } from './i18n.ts';
import { AREA_COLORS, TEMPLATE_CATEGORIES } from './labels.ts';

/** Capture: Heute, the capture form, performers, entries (lane L2). First version by L0. */

export const todayQuery = z.object({ date: z.iso.date().optional(), siteId: z.uuid().optional(), lang: z.enum(LANGS).optional() });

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
  /** Wave 2: site and area (of the unit, else of the template), where the due came from, its note and postponement. */
  siteId: z.uuid().nullable().default(null),
  areaId: z.uuid().nullable().default(null),
  origin: z.enum(['plan', 'follow_up', 'one_off', 'sensor']).default('plan'),
  note: z.string().nullable().default(null),
  postponedFrom: z.string().nullable().default(null),
  postponeReason: z.string().nullable().default(null),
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
  /** Wave 2: the site shown, the sites this account may switch to, the site's areas with completable dues of today. */
  siteId: z.uuid().nullable().default(null),
  sites: z.array(z.object({ id: z.uuid(), name: z.string() })).default([]),
  areas: z.array(z.object({ id: z.uuid(), name: z.string(), color: z.enum(AREA_COLORS).nullable(), completable: z.number().int() })).default([]),
});
export type TodayView = z.infer<typeof todayView>;

export const captureQuery = z.object({ equipmentId: z.uuid().optional(), lang: z.enum(LANGS).optional() });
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
  /** Translated strings for the requested language (only texts still equal to the shipped pack text). */
  texts: templateTexts.default({}),
});
export type CaptureForm = z.infer<typeof captureForm>;

export const performer = z.object({ id: z.uuid(), displayName: z.string(), initials: z.string(), hasPin: z.boolean(), locked: z.boolean(), preferredLanguage: z.enum(LANGS).nullable().default(null) });
export const performerList = z.array(performer);
export type PerformerList = z.infer<typeof performerList>;

export const performerInput = z.object({ personId: z.uuid(), pin: z.string().regex(/^\d{4}$/, 'Vier Ziffern.') });

export const entryDraft = z.object({ templateId: z.uuid(), equipmentId: z.uuid().nullish(), values: entryValues });

export const entryCreate = z.object({
  templateId: z.uuid(),
  equipmentId: z.uuid().nullish(),
  dueId: z.uuid().nullish().describe('From getChecksToday'),
  performedAt: z.iso.datetime({ offset: true }).describe('When the person measured: now, ISO 8601 with offset'),
  values: entryValues.describe('Field key → value, keys from the template definition (getChecksTemplatesId)'),
  correctiveAction: correctiveAction.nullish().describe('Required when a value breaks its limit (422 corrective-action-required): what was done straight away'),
  performer: performerInput.nullish().describe('Only for station accounts and API keys: person and PIN'),
  /** Wave 2: remark (in the hash) and the site, used only when neither due nor unit names one. */
  note: z.string().trim().min(1).max(1000).nullish(),
  siteId: z.uuid().nullish(),
});
export type EntryCreate = z.infer<typeof entryCreate>;

export const entryCorrection = z.object({
  values: entryValues,
  reason: z.string().trim().min(3).max(500),
  correctiveAction: correctiveAction.nullish(),
  performer: performerInput.nullish(),
});

/** How an entry was captured (design.md of haccp-wave-2, D2). */
export const entryCapture = z.object({
  mode: z.enum(['offline', 'sensor', 'agent']),
  agent: z.string().optional(),
  deviceId: z.string().optional(),
  queuedAt: z.string().optional(),
  clockSkewMs: z.number().optional(),
  matchedDue: z.boolean().optional(),
  dueConflict: z.enum(['done', 'skipped']).optional(),
  sourceId: z.string().optional(),
  readingId: z.string().optional(),
});
export type EntryCaptureView = z.infer<typeof entryCapture>;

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
  /** null for sensor entries (via 'sensor'). */
  performerId: z.uuid().nullable(),
  performerLabel: z.string().nullable(),
  recordedBy: z.string(),
  via: z.enum(['personal', 'station', 'api', 'sensor']),
  values: z.record(z.string(), z.unknown()),
  evaluation,
  outcome: z.enum(['ok', 'deviation']),
  correctiveAction: z.object({ key: z.string().optional(), text: z.string(), photoFileId: z.string().optional() }).nullable(),
  late: z.boolean(),
  correctsEntryId: z.uuid().nullable(),
  correctionReason: z.string().nullable(),
  correctedByEntryId: z.uuid().nullable(),
  deviationId: z.uuid().nullable(),
  hash: z.string(),
  /** Wave 2: site of the entry, remark, and how it was captured (null = online). */
  siteId: z.uuid().nullable().default(null),
  note: z.string().nullable().default(null),
  capture: entryCapture.nullable().default(null),
});
export type Entry = z.infer<typeof entry>;

export const dueSkip = z.object({ reason: z.string().trim().min(3).max(300), performer: performerInput.nullish() });

/** templateId sets how long the file is kept (the template's retention, default 2 years). */
export const fileUploadQuery = z.object({ purpose: z.enum(['photo', 'signature']), templateId: z.uuid().optional() });
export const uploadedFile = z.object({ id: z.uuid() });

export { evaluation };

// ---------- Wave 2 schema names (lane W1 fills the routes) ----------

export const duePostpone = z.object({ reason: z.string().trim().min(3).max(300) });
export const dueCreate = z.object({
  templateId: z.uuid(),
  equipmentId: z.uuid().nullish(),
  siteId: z.uuid().nullish(),
  dueOn: z.iso.date(),
  time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Uhrzeit als HH:MM.').nullish(),
  note: z.string().trim().max(300).nullish(),
});
export const areaComplete = z.object({ performer: performerInput.nullish() });
export const areaCompleteResult = z.object({
  recorded: z.array(z.object({ dueId: z.uuid(), entryId: z.uuid() })),
  skipped: z.array(z.object({ dueId: z.uuid(), reason: z.string() })),
});
export const languageSet = z.object({ language: z.enum(LANGS) });
