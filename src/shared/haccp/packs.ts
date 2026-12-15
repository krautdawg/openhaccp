import { z } from 'zod';
import { BUSINESS_TYPES, EQUIPMENT_KINDS } from './labels.ts';

/** Template packs per business type and the onboarding wizard (lane L7). First version by L0. */

export const equipmentSuggestion = z.object({ kind: z.enum(EQUIPMENT_KINDS), name: z.string(), limitProfileKey: z.string().optional() });
export const packSummary = z.object({
  key: z.string(),
  version: z.string(),
  label: z.string(),
  description: z.string(),
  templateNames: z.array(z.string()),
  equipmentSuggestions: z.array(equipmentSuggestion),
});
export const packList = z.array(packSummary);
export const packDetail = packSummary.extend({
  templates: z.array(z.object({ key: z.string(), name: z.string(), category: z.string(), scope: z.enum(['organization', 'equipment']), scheduleText: z.string(), legalBasis: z.string(), sourceUrl: z.string() })),
  furtherReading: z.array(z.object({ title: z.string(), url: z.string() })),
});
export const packInstall = z.object({
  equipment: z.array(z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(EQUIPMENT_KINDS), limitProfileKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional() })).max(100).default([]),
  businessType: z.enum(BUSINESS_TYPES).optional(),
});
export const packInstallResult = z.object({
  packKey: z.string(),
  packVersion: z.string(),
  templates: z.object({ added: z.array(z.string()), kept: z.array(z.string()) }),
  equipment: z.number(),
  profiles: z.number(),
  conceptDraft: z.boolean(),
});
export type PackInstallResult = z.infer<typeof packInstallResult>;

export const onboardingStatus = z.object({
  businessType: z.enum(BUSINESS_TYPES).nullable(),
  onboardedAt: z.string().nullable(),
  steps: z.object({ businessType: z.boolean(), equipment: z.boolean(), closedDays: z.boolean(), staff: z.boolean() }),
});
