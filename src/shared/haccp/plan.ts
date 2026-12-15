import { z } from 'zod';
import { httpsUrl, legalBasis, templateDefinition, temperatureValue } from './fields.ts';
import { BUSINESS_TYPES, EQUIPMENT_KINDS, TEMPLATE_CATEGORIES } from './labels.ts';
import { isoWeekday, schedule } from './schedule.ts';

/** Plan: equipment, limit profiles, templates, closed days, settings (lane L1). First version by L0. */

const day = z.iso.date();
const profileKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);

export const equipmentListQuery = z.object({ archived: z.coerce.boolean().optional() });
export const equipment = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(EQUIPMENT_KINDS),
  location: z.string().nullable(),
  limitProfileKey: z.string().nullable(),
  identifier: z.string().nullable(),
  note: z.string().nullable(),
  position: z.number(),
  archivedAt: z.string().nullable(),
  templateIds: z.array(z.uuid()),
  siteId: z.uuid(),
  areaId: z.uuid().nullable(),
  updatedAt: z.string(),
  /** ETag for If-Match. */
  version: z.string(),
});
export type Equipment = z.infer<typeof equipment>;
export const equipmentList = z.array(equipment);
export const equipmentCreate = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(EQUIPMENT_KINDS),
  location: z.string().trim().max(80).nullish(),
  limitProfileKey: profileKey.nullish(),
  identifier: z.string().trim().max(80).nullish(),
  note: z.string().trim().max(1000).nullish(),
  position: z.number().int().optional(),
  templateIds: z.array(z.uuid()).max(50).optional(),
  /** Absent: the default site. */
  siteId: z.uuid().optional(),
  areaId: z.uuid().nullish(),
});
export const equipmentPatch = equipmentCreate.partial();

export const limitProfile = z.object({
  id: z.uuid(),
  key: z.string(),
  version: z.number(),
  label: z.string(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  loosestMin: z.number().nullable(),
  loosestMax: z.number().nullable(),
  basis: z.string(),
  sourceUrl: z.string(),
  changeReason: z.string().nullable(),
  createdAt: z.string(),
});
export type LimitProfileDto = z.infer<typeof limitProfile>;
export const limitProfileList = z.array(limitProfile.extend({ versions: z.number() }));
export type LimitProfileListItem = z.infer<typeof limitProfileList>[number];
export const limitProfileVersions = z.array(limitProfile);
export const limitProfileChange = z.object({ min: temperatureValue.nullable(), max: temperatureValue.nullable(), reason: z.string().trim().min(3).max(500) });

export const templateListQuery = z.object({ archived: z.coerce.boolean().optional(), category: z.enum(TEMPLATE_CATEGORIES).optional() });
export const template = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  category: z.enum(TEMPLATE_CATEGORIES),
  scope: z.enum(['organization', 'equipment']),
  equipmentKinds: z.array(z.string()),
  schedule,
  currentVersion: z.number(),
  retentionYears: z.number(),
  position: z.number(),
  active: z.boolean(),
  archivedAt: z.string().nullable(),
  packKey: z.string().nullable(),
  equipmentIds: z.array(z.uuid()),
  /** null = every site. */
  siteId: z.uuid().nullable(),
  areaId: z.uuid().nullable(),
  updatedAt: z.string(),
  /** ETag for If-Match. */
  version: z.string(),
});
export type Template = z.infer<typeof template>;
export const templateList = z.array(template);
export const templateVersion = z.object({ id: z.uuid(), version: z.number(), definition: templateDefinition, changeNote: z.string().nullable(), createdAt: z.string() });
export const templateDetail = z.object({ template, versions: z.array(templateVersion) });
export type TemplateDetail = z.infer<typeof templateDetail>;
export type TemplateVersion = z.infer<typeof templateVersion>;
export const templateCreate = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/).optional(),
  name: z.string().trim().min(1).max(120),
  category: z.enum(TEMPLATE_CATEGORIES),
  scope: z.enum(['organization', 'equipment']),
  equipmentKinds: z.array(z.enum(EQUIPMENT_KINDS)).max(15).optional(),
  schedule,
  retentionYears: z.number().int().min(1).max(30).optional(),
  equipmentIds: z.array(z.uuid()).max(100).optional(),
  siteId: z.uuid().nullish(),
  areaId: z.uuid().nullish(),
  definition: templateDefinition,
});
export const templatePatch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  schedule: schedule.optional(),
  active: z.boolean().optional(),
  position: z.number().int().optional(),
  equipmentIds: z.array(z.uuid()).max(100).optional(),
  retentionYears: z.number().int().min(1).max(30).optional(),
  siteId: z.uuid().nullish(),
  areaId: z.uuid().nullish(),
});
export const templateVersionCreate = z.object({ definition: templateDefinition, changeNote: z.string().trim().min(3).max(500) });

export const closedDay = z.object({ id: z.uuid(), kind: z.enum(['weekly', 'dates']), weekday: z.number().nullable(), dateFrom: z.string().nullable(), dateTo: z.string().nullable(), reason: z.string().nullable(), siteId: z.uuid().nullable() });
export type ClosedDay = z.infer<typeof closedDay>;
export const closedDayList = z.array(closedDay);
export const closedDayCreate = z.union([
  z.object({ kind: z.literal('weekly'), weekday: isoWeekday, reason: z.string().trim().max(200).optional(), siteId: z.uuid().nullish() }),
  z.object({ kind: z.literal('dates'), dateFrom: day, dateTo: day, reason: z.string().trim().max(200).optional(), siteId: z.uuid().nullish() }),
]);

export const haccpSettings = z.object({
  businessType: z.enum(BUSINESS_TYPES).nullable(),
  onboardedAt: z.string().nullable(),
  lateGraceMinutes: z.number(),
  oralAllergenNotice: z.boolean(),
  defaultSiteId: z.uuid().nullable(),
  updatedAt: z.string(),
  /** ETag for If-Match. */
  version: z.string(),
});
export type HaccpSettings = z.infer<typeof haccpSettings>;
export const haccpSettingsPatch = z.object({ lateGraceMinutes: z.number().int().min(5).max(1440).optional(), oralAllergenNotice: z.boolean().optional(), defaultSiteId: z.uuid().optional() });

/** Re-exported for forms that edit inline limits. */
export { httpsUrl, legalBasis };

// ---------- Wave 2 schema names (lane W4 fills the routes) ----------

export const templateCopy = z.object({ name: z.string().trim().min(1).max(120), siteId: z.uuid().nullish() });
export const equipmentCopy = z.object({ name: z.string().trim().min(1).max(80).optional(), siteId: z.uuid().nullish(), areaId: z.uuid().nullish() });
