import { z } from 'zod';
import { entry } from './checks.ts';

/** Findings (Mängel) of audit entries: list, detail, patch, close (lane W5). First version by W0. */

export const findingListQuery = z.object({
  status: z.enum(['open', 'done']).optional(),
  siteId: z.uuid().optional(),
  overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  cursor: z.string().max(200).optional(),
});
export const finding = z.object({
  id: z.uuid(),
  entryId: z.uuid(),
  fieldKey: z.string(),
  title: z.string(),
  siteId: z.uuid(),
  siteName: z.string(),
  areaId: z.uuid().nullable(),
  areaName: z.string().nullable(),
  /** The audit the finding comes from: template name and day of the entry. */
  auditName: z.string(),
  auditAt: z.string(),
  responsible: z.string().nullable(),
  dueOn: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(['open', 'done']),
  overdue: z.boolean(),
  doneAt: z.string().nullable(),
  doneBy: z.string().nullable(),
  doneNote: z.string().nullable(),
  createdAt: z.string(),
  version: z.string(),
});
export type Finding = z.infer<typeof finding>;
export const findingList = z.object({ items: z.array(finding), nextCursor: z.string().nullable(), overdueCount: z.number() });
export const findingDetail = z.object({ finding, entry });
export const findingPatch = z.object({ responsible: z.string().trim().max(120).nullish(), dueOn: z.iso.date().nullish(), note: z.string().trim().max(1000).nullish() });
export const findingClose = z.object({ note: z.string().trim().min(3).max(1000) });
