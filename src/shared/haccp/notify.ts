import { z } from 'zod';
import { NOTIFICATION_KINDS } from './labels.ts';

/** E-mail notifications: own preferences, organisation settings, outbox, unsubscribe (lane W3). First version by W0. */

export const notifyPrefs = z.object({
  email: z.string().nullable(),
  kinds: z.array(z.object({ kind: z.enum(NOTIFICATION_KINDS), enabled: z.boolean(), default: z.boolean() })),
});
export const notifyPrefsSet = z.object({ kinds: z.array(z.object({ kind: z.enum(NOTIFICATION_KINDS), enabled: z.boolean() })).min(1).max(NOTIFICATION_KINDS.length) });
export const notifySettings = z.object({
  dailyReportTime: z.string(),
  reminderMinutes: z.number().int(),
  escalationHours: z.number().int(),
  mailPaused: z.boolean(),
  version: z.string(),
});
export const notifySettingsPatch = z.object({
  dailyReportTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Uhrzeit als HH:MM.').optional(),
  reminderMinutes: z.number().int().min(0).max(240).optional(),
  escalationHours: z.number().int().min(1).max(168).optional(),
});
export const outboxQuery = z.object({ status: z.enum(['queued', 'sending', 'sent', 'failed', 'skipped']).optional() });
export const outboxItem = z.object({
  id: z.uuid(),
  kind: z.enum(NOTIFICATION_KINDS),
  recipient: z.string(),
  subject: z.string(),
  status: z.enum(['queued', 'sending', 'sent', 'failed', 'skipped']),
  attempts: z.number(),
  error: z.string().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});
export const outbox = z.array(outboxItem);
export const unsubscribeBody = z.object({ token: z.string().min(10).max(200) });
