import { z } from 'zod';
import { ALLERGENS, type AllergenKey } from './labels.ts';

/** Allergen record per dish (VO (EU) 1169/2011 Anhang II, LMIDV § 4; lane L5). First version by L0. */

const day = z.iso.date();
export const allergenState = z.object({ contains: z.boolean(), source: z.string().trim().max(200).optional() });
/** All 14 groups must be answered; a "contains" needs the ingredient it comes from. */
export const allergenSet = z
  .object(Object.fromEntries(ALLERGENS.map((k) => [k, allergenState])) as Record<AllergenKey, typeof allergenState>)
  .superRefine((a, ctx) => {
    for (const k of ALLERGENS) if (a[k].contains && !a[k].source) ctx.addIssue({ code: 'custom', path: [k, 'source'], message: 'Aus welcher Zutat stammt es?' });
  });

export const dishListQuery = z.object({ archived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), q: z.string().trim().max(100).optional() });

export const dishVersion = z.object({ id: z.uuid(), version: z.number(), allergens: z.record(z.string(), allergenState), recipeNote: z.string().nullable(), validFrom: z.string(), responsible: z.string().nullable(), createdAt: z.string() });
export const dish = z.object({ id: z.uuid(), name: z.string(), category: z.string().nullable(), position: z.number(), archivedAt: z.string().nullable(), current: dishVersion, updatedAt: z.string() });
export type Dish = z.infer<typeof dish>;
export const dishList = z.array(dish);
export const dishDetail = z.object({ dish, versions: z.array(dishVersion) });
export const dishCreate = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).nullish(),
  allergens: allergenSet,
  recipeNote: z.string().trim().max(2000).nullish(),
  validFrom: day,
  responsible: z.string().trim().max(120).nullish(),
});
export const dishPatch = z.object({ name: z.string().trim().min(1).max(120).optional(), category: z.string().trim().max(60).nullable().optional(), position: z.number().int().optional() });
export const dishVersionCreate = dishCreate.omit({ name: true, category: true });
export const allergenSheetQuery = z.object({ dishIds: z.string().max(4000).optional() });
