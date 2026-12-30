import { z } from 'zod';
import { ingredientData, NUTRIENTS, VALUE_STATES } from './ingredient.ts';

/** Recipes of food labels: amounts in grams, the weighed final product, immutable versions. */

const grams = z.number().positive().max(100_000_000).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-4, { message: 'Höchstens drei Nachkommastellen.' });
export const recipeItemInput = z
  .object({
    ingredientVersionId: z.uuid(),
    amountG: grams,
    /** What is left in the final product; only for volatile ingredients (rum), and required there. */
    remainingG: z.number().min(0).max(100_000_000).nullish(),
    /** Show the share of this ingredient in the list (Art. 22). */
    quid: z.boolean().default(false),
    /** Rows with the same text give one sum beside the name of the food: „Nüsse 25 %“. */
    quidGroup: z.string().trim().min(1).max(60).nullish(),
    /** Counts as fruit: jam states „hergestellt aus … g Früchten je 100 g“ from these rows. */
    fruit: z.boolean().default(false),
  })
  .refine((i) => i.remainingG == null || i.remainingG <= i.amountG, { path: ['remainingG'], message: 'Es kann nicht mehr übrig bleiben, als eingewogen wurde.' });
export const recipeVersionCreate = z.object({
  finalWeightG: grams,
  /** Broken pieces and dough rests, weighed after baking. */
  wasteG: z.number().min(0).max(100_000_000).default(0),
  note: z.string().trim().max(2000).nullish(),
  items: z.array(recipeItemInput).min(1).max(100),
});
export type RecipeVersionCreate = z.input<typeof recipeVersionCreate>;
export const recipeCreate = recipeVersionCreate.extend({ name: z.string().trim().min(1).max(120), dishId: z.uuid().nullish() });
export type RecipeCreate = z.input<typeof recipeCreate>;
export const recipePatch = z.object({ name: z.string().trim().min(1).max(120).optional(), dishId: z.uuid().nullable().optional() });
export const recipeCalculate = recipeVersionCreate.extend({ omitWater: z.boolean().default(false) });

const nutrientNumbers = z.object(Object.fromEntries(NUTRIENTS.map((k) => [k, z.number()])) as Record<(typeof NUTRIENTS)[number], z.ZodNumber>);
/** One open point. `block` stops the release, `confirm` needs the tick of the releasing person, `info` is shown only. */
export const checkSeverity = z.enum(['block', 'confirm', 'info']);
export const calculation = z.object({
  inputG: z.number(),
  effectiveG: z.number(),
  /** Per 100 g of the final product, not rounded. */
  per100: nutrientNumbers,
  energyKj: z.number(),
  energyKcal: z.number(),
  /** Every value that is not a plain number, by row. */
  gaps: z.array(z.object({ item: z.number(), name: z.string(), nutrient: z.enum(NUTRIENTS), state: z.enum(VALUE_STATES) })),
  /** Per recipe row: what counts (the remaining part for volatile ingredients) and its contribution in grams. */
  rows: z.array(z.object({ name: z.string(), amountG: z.number(), countedG: z.number(), contribution: nutrientNumbers })),
  /** Ingredient list in label order; `text` with allergen marks and the share, `percent` not rounded. */
  list: z.array(z.object({ text: z.string(), name: z.string(), weightG: z.number(), percent: z.number(), quid: z.boolean(), items: z.array(z.number()) })),
  /** Shares beside the name of the food, one per group. */
  groups: z.array(z.object({ name: z.string(), percent: z.number(), text: z.string() })),
  /** Share of the rows marked as fruit; null when none is. */
  fruitPercent: z.number().nullable(),
  problems: z.array(z.object({ code: z.string(), message: z.string() })),
});
export type Calculation = z.infer<typeof calculation>;

export const printedNutrition = z.object({ energy: z.string(), fat: z.string(), saturates: z.string(), carbs: z.string(), sugars: z.string(), fibre: z.string().nullable(), protein: z.string(), salt: z.string() });
export type PrintedNutrition = z.infer<typeof printedNutrition>;
export const recipeCalculation = z.object({ calculation, nutrition: printedNutrition });

export const recipeItem = z.object({ ingredientId: z.uuid(), ingredientVersionId: z.uuid(), ingredientName: z.string(), ingredientVersion: z.number(), /** The ingredient has a newer version. */ outdated: z.boolean(), data: ingredientData, amountG: z.number(), remainingG: z.number().nullable(), quid: z.boolean(), quidGroup: z.string().nullable(), fruit: z.boolean() });
export type RecipeItem = z.infer<typeof recipeItem>;
export const recipeVersion = z.object({ id: z.uuid(), version: z.number(), finalWeightG: z.number(), wasteG: z.number(), note: z.string().nullable(), createdBy: z.string().nullable(), createdAt: z.string() });
export const recipeVersionDetail = recipeVersion.extend({ items: z.array(recipeItem) });
export type RecipeVersion = z.infer<typeof recipeVersion>;
export type RecipeVersionDetail = z.infer<typeof recipeVersionDetail>;
export const recipeVersionList = z.array(recipeVersion);
/** Versions below this number, newest first, at most VERSION_PAGE. */
export const recipeVersionQuery = z.object({ before: z.coerce.number().int().min(1).max(1_000_000).optional() });
export const VERSION_PAGE = 20;
export const labelRecipe = z.object({ id: z.uuid(), name: z.string(), dishId: z.uuid().nullable(), dishName: z.string().nullable(), currentVersion: z.number(), finalWeightG: z.number(), /** An ingredient of the current version has a newer version. */ outdated: z.boolean(), archivedAt: z.string().nullable(), updatedAt: z.string(), etag: z.string() });
export type LabelRecipe = z.infer<typeof labelRecipe>;
export const labelRecipeList = z.array(labelRecipe);
export const labelRecipeDetail = z.object({ recipe: labelRecipe, current: recipeVersionDetail, /** The newest versions without their rows; older ones and rows on request. */ versions: z.array(recipeVersion), calculation, nutrition: printedNutrition, usedIn: z.array(z.object({ id: z.uuid(), productName: z.string() })) });
export type LabelRecipeDetail = z.infer<typeof labelRecipeDetail>;
