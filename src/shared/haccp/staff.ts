import { z } from 'zod';
import { KITCHEN_ROLES, STAFF_RECORD_KINDS } from './labels.ts';

/** Team: staff members, PIN, records (IfSG, LMHV), due dates, settings (lane L4). First version by L0. */

const day = z.iso.date();
const dueState = z.enum(['ok', 'soon', 'due', 'missing']);

export const staffListQuery = z.object({ active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), q: z.string().trim().max(100).optional() });

export const staffMember = z.object({
  personId: z.uuid(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  displayName: z.string(),
  initials: z.string().nullable(),
  kitchenRole: z.enum(KITCHEN_ROLES).nullable(),
  staffActive: z.boolean(),
  preferredLanguage: z.string().nullable(),
  employedFrom: z.string().nullable(),
  employedUntil: z.string().nullable(),
  hasPin: z.boolean(),
  pinLocked: z.boolean(),
  userId: z.uuid().nullable(),
  userName: z.string().nullable(),
  due: z.array(z.object({ kind: z.enum(STAFF_RECORD_KINDS), state: dueState, doneOn: z.string().nullable(), nextDueOn: z.string().nullable() })),
  /** IfSG certificate older than three months at the start of employment (IfSG § 43 Abs. 1). */
  certificateWarning: z.boolean(),
  /** ETag value for If-Match. */
  version: z.string(),
  updatedAt: z.string(),
});
export type StaffMember = z.infer<typeof staffMember>;
export const staffList = z.array(staffMember);

export const staffCreate = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  initials: z.string().trim().regex(/^\p{L}[\p{L}.\- ]{0,5}$/u).optional(),
  kitchenRole: z.enum(KITCHEN_ROLES),
  employedFrom: day.optional(),
});
export const staffPatch = z.object({
  kitchenRole: z.enum(KITCHEN_ROLES).optional(),
  staffActive: z.boolean().optional(),
  initials: z.string().trim().regex(/^\p{L}[\p{L}.\- ]{0,5}$/u).nullable().optional(),
  preferredLanguage: z.string().regex(/^[a-z]{2}$/).nullable().optional(),
  employedFrom: day.nullable().optional(),
  employedUntil: day.nullable().optional(),
  userId: z.uuid().nullable().optional(),
});
export const pinSet = z.object({ pin: z.string().regex(/^\d{4}$/, 'Vier Ziffern.') });

export const staffRecord = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  kind: z.enum(STAFF_RECORD_KINDS),
  doneOn: z.string(),
  nextDueOn: z.string().nullable(),
  issuer: z.string().nullable(),
  topics: z.string().nullable(),
  durationMinutes: z.number().nullable(),
  exempt: z.boolean(),
  hasFile: z.boolean(),
  hasSignature: z.boolean(),
  note: z.string().nullable(),
  version: z.string(),
  updatedAt: z.string(),
});
export type StaffRecord = z.infer<typeof staffRecord>;
export const staffRecordList = z.array(staffRecord);
export const staffRecordCreate = z.object({
  kind: z.enum(STAFF_RECORD_KINDS),
  doneOn: day,
  nextDueOn: day.nullish(),
  issuer: z.string().trim().max(200).nullish(),
  topics: z.string().trim().max(2000).nullish(),
  durationMinutes: z.number().int().min(1).max(2400).nullish(),
  exempt: z.boolean().optional(),
  note: z.string().trim().max(1000).nullish(),
});
export const staffRecordPatch = staffRecordCreate.omit({ kind: true }).partial();
export const staffFileQuery = z.object({ slot: z.enum(['certificate', 'signature']) });

export const staffDueQuery = z.object({ withinDays: z.coerce.number().int().min(0).max(365).default(30) });
export const staffDueList = z.array(z.object({ personId: z.uuid(), displayName: z.string(), kind: z.enum(STAFF_RECORD_KINDS), state: dueState, nextDueOn: z.string().nullable() }));

export const staffSettings = z.object({ ifsgInstructionMonths: z.union([z.literal(12), z.literal(24)]), lmhvRefreshMonths: z.number().nullable(), version: z.string(), updatedAt: z.string() });
export const staffSettingsPatch = z.object({ ifsgInstructionMonths: z.union([z.literal(12), z.literal(24)]).optional(), lmhvRefreshMonths: z.number().int().min(1).max(60).nullable().optional() });
