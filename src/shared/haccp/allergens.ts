import { z } from 'zod';
import { UI_LANGS } from '../lang.ts';
import { ALLERGEN, ALLERGENS, type AllergenKey } from './labels.ts';

/** Allergen record per dish (VO (EU) 1169/2011 Anhang II, LMIDV § 4; lane L5). */

const day = z.iso.date();
export const allergenState = z.object({ contains: z.boolean(), source: z.string().trim().max(200).optional() });
export type AllergenState = z.infer<typeof allergenState>;
/** One group must be answered with yes or no; the message names the group (spec: "nennt Sesam"). */
const answered = (k: AllergenKey) => z.object(allergenState.shape, { error: (iss) => (iss.input === undefined ? `${ALLERGEN[k]}: Ja oder Nein fehlt.` : undefined) });
/** All 14 groups must be answered; a "contains" needs the ingredient it comes from. */
export const allergenSet = z
  .object(Object.fromEntries(ALLERGENS.map((k) => [k, answered(k)])) as Record<AllergenKey, ReturnType<typeof answered>>)
  .superRefine((a, ctx) => {
    for (const k of ALLERGENS) if (a[k].contains && !a[k].source) ctx.addIssue({ code: 'custom', path: [k, 'source'], message: `${ALLERGEN[k]}: Aus welcher Zutat stammt es?` });
  });

export const dishListQuery = z.object({ archived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), q: z.string().trim().max(100).optional() });

export const dishVersion = z.object({
  id: z.uuid(),
  version: z.number(),
  allergens: z.record(z.string(), allergenState),
  recipeNote: z.string().nullable(),
  validFrom: z.string(),
  /** Day before the next version starts; null for the newest. */
  validUntil: z.string().nullable(),
  responsible: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type DishVersion = z.infer<typeof dishVersion>;
/** `current` is the version valid today (the first one if none is valid yet); `next` a version that starts later. */
export const dish = z.object({ id: z.uuid(), name: z.string(), category: z.string().nullable(), position: z.number(), archivedAt: z.string().nullable(), current: dishVersion, next: dishVersion.nullable(), updatedAt: z.string(), etag: z.string() });
export type Dish = z.infer<typeof dish>;
export const dishList = z.array(dish);
export const dishDetail = z.object({ dish, versions: z.array(dishVersion) });
export type DishDetail = z.infer<typeof dishDetail>;
export const dishCreate = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).nullish(),
  allergens: allergenSet,
  recipeNote: z.string().trim().max(2000).nullish(),
  validFrom: day,
  responsible: z.string().trim().max(120).nullish(),
});
export type DishCreate = z.input<typeof dishCreate>;
export const dishPatch = z.object({ name: z.string().trim().min(1).max(120).optional(), category: z.string().trim().max(60).nullable().optional(), position: z.number().int().optional() });
export const dishVersionCreate = dishCreate.omit({ name: true, category: true });
export const allergenSheetQuery = z.object({ dishIds: z.string().max(4000).optional(), language: z.enum(UI_LANGS).optional() });
