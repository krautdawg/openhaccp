import { z } from 'zod';
import { LANGS } from './i18n.ts';
import { AREA_COLORS } from './labels.ts';

/** Sites (Standorte), areas (Bereiche) and station profiles (lane W4). First version by W0. */

export const site = z.object({
  id: z.uuid(),
  name: z.string(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  position: z.number(),
  archived: z.boolean(),
  isDefault: z.boolean(),
  /** Echo as If-Match when changing it. */
  version: z.string(),
});
export type Site = z.infer<typeof site>;
export const siteList = z.array(site);
export const siteCreate = z.object({
  name: z.string().trim().min(1).max(120),
  street: z.string().trim().max(200).nullish(),
  postalCode: z.string().trim().max(10).nullish(),
  city: z.string().trim().max(120).nullish(),
  position: z.number().int().min(0).max(10_000).optional(),
});
export const sitePatch = siteCreate.partial();

export const areaListQuery = z.object({ siteId: z.uuid().optional(), archived: z.coerce.boolean().optional() });
export const area = z.object({
  id: z.uuid(),
  siteId: z.uuid(),
  name: z.string(),
  color: z.enum(AREA_COLORS).nullable(),
  position: z.number(),
  archived: z.boolean(),
  version: z.string(),
});
export type Area = z.infer<typeof area>;
export const areaList = z.array(area);
export const areaCreate = z.object({ siteId: z.uuid(), name: z.string().trim().min(1).max(80), color: z.enum(AREA_COLORS).nullish(), position: z.number().int().min(0).max(10_000).optional() });
export const areaPatch = areaCreate.omit({ siteId: true }).partial();

export const stationProfile = z
  .object({ siteId: z.uuid(), defaultLanguage: z.enum(LANGS), languages: z.array(z.enum(LANGS)).min(1).max(7) })
  .refine((p) => p.languages.includes(p.defaultLanguage), { path: ['defaultLanguage'], message: 'Die Startsprache muss unter den Sprachen sein.' });
export type StationProfile = z.infer<typeof stationProfile>;
export const station = z.object({ userId: z.uuid(), name: z.string(), email: z.string(), status: z.string(), profile: stationProfile.nullable() });
export const stationList = z.array(station);
