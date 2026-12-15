import { z } from 'zod';
import { entry } from './checks.ts';

/** Deviations: list, detail, note, follow-up, close (lane L3). First version by L0. */

export const deviationListQuery = z.object({
  status: z.enum(['open', 'closed']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  templateId: z.uuid().optional(),
  /** check = from a planned or on-demand check; incident = from "Vorfall melden". */
  kind: z.enum(['check', 'incident', 'all']).optional(),
  siteId: z.uuid().optional(),
  cursor: z.string().max(200).optional(),
});

export const deviation = z.object({
  id: z.uuid(),
  entryId: z.uuid(),
  templateId: z.uuid(),
  templateName: z.string(),
  equipmentId: z.uuid().nullable(),
  equipmentName: z.string().nullable(),
  kind: z.enum(['check', 'incident']),
  siteId: z.uuid().nullable(),
  siteName: z.string().nullable(),
  /** Only for kind incident: the chosen kind ("Fremdkörper gefunden") and the description. */
  incident: z.object({ kind: z.string(), description: z.string() }).nullable(),
  detectedAt: z.string(),
  summary: z.string(),
  correctiveAction: z.object({ key: z.string().optional(), text: z.string() }),
  followUpRequired: z.boolean(),
  followUpDueId: z.uuid().nullable(),
  /** Start of the follow-up window (when to measure again). */
  followUpDueAt: z.string().nullable(),
  followUpEntryId: z.uuid().nullable(),
  note: z.string().nullable(),
  status: z.enum(['open', 'closed']),
  closedAt: z.string().nullable(),
  closedBy: z.string().nullable(),
  closeNote: z.string().nullable(),
  updatedAt: z.string(),
  /** Echo as If-Match when changing the note. */
  version: z.string(),
});
export type Deviation = z.infer<typeof deviation>;
export const deviationList = z.object({ items: z.array(deviation), nextCursor: z.string().nullable() });
export const deviationDetail = z.object({ deviation, entry, followUpEntry: entry.nullable() });
export const deviationPatch = z.object({ note: z.string().trim().max(2000).nullable() });
export const followUpCreate = z.object({ dueAt: z.iso.datetime({ offset: true }), equipmentId: z.uuid().optional() });
export const deviationClose = z.object({ note: z.string().trim().min(3).max(1000) });
