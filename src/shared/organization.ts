import { z } from 'zod';

export const organization = z.object({
  id: z.uuid(),
  /** send back as If-Match when changing (412 when someone changed it meanwhile) */
  version: z.string(),
  name: z.string(),
  timeZone: z.string(),
  isDemo: z.boolean(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  email: z.string().nullable(),
  mailFromName: z.string().nullable(),
  mailFromAddress: z.string().nullable(),
  mailReplyTo: z.string().nullable(),
  mailPerMinute: z.number(),
  mailPausedReason: z.string().nullable(),
});
export type Organization = z.infer<typeof organization>;

// Absent keys must stay absent (undefined): a PATCH of one field may not clear the others.
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
const optEmail = z.email('Bitte eine gültige E-Mail-Adresse angeben.').max(254).nullish().or(z.literal('').transform(() => null)).optional();

export const organizationPatch = z.object({
  name: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(200).optional(),
  street: optText(200),
  postalCode: optText(20),
  city: optText(100),
  email: optEmail,
  mailFromName: optText(100),
  mailFromAddress: optEmail,
  mailReplyTo: optEmail,
  mailPerMinute: z.number().int().min(1).max(1000).optional(),
});
