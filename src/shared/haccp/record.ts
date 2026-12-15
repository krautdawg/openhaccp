import { z } from 'zod';
import { dueView, entry } from './checks.ts';
import { templateDefinition } from './fields.ts';

/** Record: entry list, detail with correction chain, coverage, chain check (lane L3). First version by L0. */

const day = z.iso.date();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const entryListQuery = z.object({
  from: day.optional().describe('Day YYYY-MM-DD'),
  to: day.optional().describe('Day YYYY-MM-DD'),
  templateId: z.uuid().optional(),
  equipmentId: z.uuid().optional(),
  personId: z.uuid().optional(),
  outcome: z.enum(['ok', 'deviation']).optional(),
  late: flag.optional(),
  corrected: flag.optional(),
  siteId: z.uuid().optional(),
  areaId: z.uuid().optional(),
  /** online = typed in directly; offline = through a device queue; sensor = from a sensor. */
  capture: z.enum(['online', 'offline', 'sensor', 'agent']).optional(),
  /** Only entries whose device clock was off by more than two minutes. */
  clockSkew: flag.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const entryList = z.object({ items: z.array(entry), nextCursor: z.string().nullable() });

export const entryDetail = z.object({
  entry,
  /** The whole correction chain, oldest first; the last one counts. */
  chain: z.array(entry),
  deviation: z.object({ id: z.uuid(), status: z.enum(['open', 'closed']), summary: z.string() }).nullable(),
  due: dueView.nullable(),
  templateVersion: z.object({ id: z.uuid(), version: z.number(), definition: templateDefinition }),
});

export const coverageQuery = z.object({ from: day.describe('Day YYYY-MM-DD'), to: day.describe('Day YYYY-MM-DD') });
export const coverage = z.object({
  from: z.string(),
  to: z.string(),
  days: z.array(
    z.object({
      date: z.string(),
      closed: z.boolean(),
      templates: z.array(z.object({ templateId: z.uuid(), templateName: z.string(), due: z.number(), done: z.number(), late: z.number(), missed: z.number(), skipped: z.number() })),
    }),
  ),
});

/** Choices for the Protokoll filters: templates, units and people that appear in the organisation's plan or entries. */
export const recordFilters = z.object({
  templates: z.array(z.object({ id: z.uuid(), name: z.string() })),
  equipment: z.array(z.object({ id: z.uuid(), name: z.string() })),
  persons: z.array(z.object({ id: z.uuid(), name: z.string() })),
  sites: z.array(z.object({ id: z.uuid(), name: z.string() })),
  areas: z.array(z.object({ id: z.uuid(), name: z.string(), siteId: z.uuid() })),
  /** Units with a temperature field in one of their templates: the choices of the temperature chart. */
  chartUnits: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const chainVerification = z.object({
  ok: z.boolean(),
  count: z.number(),
  headSeq: z.number().nullable(),
  headHash: z.string().nullable(),
  brokenAtSeq: z.number().nullable(),
  reason: z.string().nullable(),
  verifiedAt: z.string(),
});
export type ChainVerificationDto = z.infer<typeof chainVerification>;

// ---------- Wave 2 schema names (lane W5 fills the routes) ----------

/** Temperature series of one unit, at most 92 days. */
export const seriesQuery = z.object({ equipmentId: z.uuid(), from: day, to: day });
export const series = z.object({
  equipmentId: z.uuid(),
  equipmentName: z.string(),
  from: z.string(),
  to: z.string(),
  points: z.array(z.object({ at: z.string(), value: z.number(), entryId: z.uuid().nullable(), ok: z.boolean(), late: z.boolean(), sensor: z.boolean() })),
  readings: z.array(z.object({ at: z.string(), value: z.number() })),
  limit: z.object({ min: z.number().nullable(), max: z.number().nullable(), basis: z.string() }).nullable(),
  gaps: z.array(z.object({ from: z.string(), to: z.string(), reason: z.enum(['missed', 'closed']) })),
});
