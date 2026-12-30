import type { z } from 'zod';
import { ALLERGENS, type AllergenKey } from '../../shared/haccp/labels.ts';
import { ingredientCreate, NUTRIENTS, type IngredientCreate, type Nutrient } from '../../shared/labels/ingredient.ts';
import { labelDraft, type LabelDraftPatch } from '../../shared/labels/label.ts';
import { recipeVersionCreate, type RecipeVersionCreate } from '../../shared/labels/recipe.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { freezeLabel, ingredientDataOf, insertRecipeVersion } from '../labels/store.ts';
import type { Actor } from '../policy.ts';

/** Two invented products (examples A and B in openspec/changes/food-labels/design.md §8). The tests use them too. */

export const answers = (yes: Partial<Record<AllergenKey, string[]>>) => Object.fromEntries(ALLERGENS.map((k) => [k, yes[k] ? { contains: true, ...(yes[k].length ? { names: yes[k] } : {}) } : { contains: false }])) as IngredientCreate['allergens'];
/** Values of an invented data sheet in the order fat, saturates, carbs, sugars, fibre, protein, salt; everything else 0. */
export const sheet = (v: number[], water?: number) => {
  const keys: Nutrient[] = ['fat', 'saturates', 'carbs', 'sugars', 'fibre', 'protein', 'salt'];
  return Object.fromEntries(NUTRIENTS.filter((k) => k !== 'water' || water !== undefined).map((k) => [k, { state: 'value' as const, amount: k === 'water' ? water! : (v[keys.indexOf(k)] ?? 0) }]));
};
const invented = { type: 'spec' as const, note: 'Erfundene Werte für die Demo', date: '2026-12-01' };
const bls = (code: string) => ({ type: 'bls' as const, code });

export const BREAD = {
  flour: { name: 'Weizenmehl', labelText: '[[Weizen]]mehl', kind: 'plain', source: invented, values: sheet([1, 0.2, 72, 0.7, 4, 10, 0]), allergens: answers({ gluten: ['wheat'] }) },
  water: { name: 'Wasser', labelText: 'Wasser', kind: 'water', source: bls('N110000'), allergens: answers({}) },
  hazelnuts: { name: 'Haselnüsse', labelText: '[[Haselnüsse]]', kind: 'plain', source: invented, values: sheet([61, 4.5, 10.5, 4, 8, 13, 0]), allergens: answers({ nuts: ['hazelnut'] }) },
  butter: { name: 'Butter', labelText: 'Butter ([[Milch]])', kind: 'plain', source: invented, values: sheet([82, 52, 0.7, 0.7, 0, 0.7, 0.03]), allergens: answers({ milk: [] }) },
  yeast: { name: 'Hefe', labelText: 'Hefe', kind: 'plain', source: invented, values: sheet([1.2, 0.2, 10, 0, 8, 12, 0.1]), allergens: answers({}) },
  salt: { name: 'Speisesalz', labelText: 'Speisesalz', kind: 'plain', source: invented, values: sheet([0, 0, 0, 0, 0, 0, 100]), allergens: answers({}) },
} satisfies Record<string, IngredientCreate>;
export const BAR = {
  spelt: { name: 'Dinkelmehl Type 630', labelText: '[[Dinkel]]mehl ([[Weizen]])', kind: 'plain', source: bls('C234000'), allergens: answers({ gluten: ['spelt'] }) },
  walnuts: { name: 'Walnüsse', labelText: '[[Walnüsse]]', kind: 'plain', source: bls('H120100'), allergens: answers({ nuts: ['walnut'] }) },
  sugar: { name: 'Brauner Zucker', labelText: 'brauner Zucker', kind: 'plain', source: bls('S112000'), allergens: answers({}) },
  oil: { name: 'Rapsöl', labelText: 'Rapsöl', kind: 'plain', source: bls('Q180000'), allergens: answers({}) },
  chocolate: { name: 'Kuvertüre', labelText: 'Zartbitterkuvertüre', kind: 'compound', subText: 'Kakaomasse, Zucker, Kakaobutter', source: invented, values: sheet([36, 21.6, 46, 42, 9, 6.5, 0.02]), allergens: answers({}) },
  tableSalt: { name: 'Siedesalz', labelText: 'Speisesalz', kind: 'plain', source: bls('R111000'), allergens: answers({}) },
} satisfies Record<string, IngredientCreate>;
/** The supplier changes the recipe of the couverture: the released bar becomes outdated. */
export const CHOCOLATE_WITH_MILK: IngredientCreate = { ...BAR.chocolate, subText: 'Kakaomasse, Zucker, Kakaobutter, [[Milch]]pulver', allergens: answers({ milk: [] }) };

export const breadRecipe = (id: Record<keyof typeof BREAD, string>): RecipeVersionCreate => ({
  finalWeightG: 1650,
  items: [{ ingredientVersionId: id.flour, amountG: 1000 }, { ingredientVersionId: id.water, amountG: 500 }, { ingredientVersionId: id.hazelnuts, amountG: 300, quid: true }, { ingredientVersionId: id.butter, amountG: 60 }, { ingredientVersionId: id.yeast, amountG: 30 }, { ingredientVersionId: id.salt, amountG: 20 }],
});
export const barRecipe = (id: Record<keyof typeof BAR | 'water', string>): RecipeVersionCreate => ({
  finalWeightG: 1050,
  items: [{ ingredientVersionId: id.spelt, amountG: 420, quid: true }, { ingredientVersionId: id.walnuts, amountG: 210, quid: true }, { ingredientVersionId: id.sugar, amountG: 160 }, { ingredientVersionId: id.oil, amountG: 130 }, { ingredientVersionId: id.chocolate, amountG: 120 }, { ingredientVersionId: id.water, amountG: 90 }, { ingredientVersionId: id.tableSalt, amountG: 4 }],
});
export const BREAD_DRAFT: LabelDraftPatch = { productName: 'Haselnussbrot', productGroup: 'bread', netQuantityG: 500, storage: 'Trocken lagern und nach dem Öffnen bald verbrauchen.', largestSurfaceCm2: 200, widthMm: 100, heightMm: 80 };
export const BAR_DRAFT: LabelDraftPatch = { productName: 'Walnuss-Dinkel-Riegel', productGroup: 'snacks', netQuantityG: 60, storage: 'Kühl und trocken lagern.', largestSurfaceCm2: 70, widthMm: 80, heightMm: 60 };

/** Adds the two products once; false when the organisation already has recipes for labels. */
export async function seedDemoLabels(db: Db, org: string, owner: Actor): Promise<boolean> {
  if (await db.selectFrom('label_recipe').select('id').where('organization_id', '=', org).executeTakeFirst()) return false;
  await db.transaction().execute(async (tx) => {
    const o = await tx.selectFrom('organization').select(['name', 'street', 'postal_code', 'city']).where('id', '=', org).executeTakeFirstOrThrow();
    const version = async (id: string, n: number, b: z.input<typeof ingredientCreate>) =>
      (await tx.insertInto('label_ingredient_version').values({ organization_id: org, ingredient_id: id, version: n, data: JSON.stringify(ingredientDataOf(ingredientCreate.parse(b))), confirmed_by: owner.userId, confirmed_name: owner.name }).returning('id').executeTakeFirstOrThrow()).id;
    const versions: Record<string, string> = {};
    const ingredients: Record<string, string> = {};
    for (const [key, b] of Object.entries({ ...BREAD, ...BAR })) {
      const g = await tx.insertInto('label_ingredient').values({ organization_id: org, name: b.name, supplier_id: null }).returning('id').executeTakeFirstOrThrow();
      ingredients[key] = g.id;
      versions[key] = await version(g.id, 1, b);
      await audit(tx, org, owner, { action: 'label_ingredient.created', entityType: 'label_ingredient', entityId: g.id, diff: { name: [null, b.name], version: [null, 1] } });
    }
    const ids = versions as Record<keyof typeof BREAD | keyof typeof BAR, string>;
    for (const [name, recipe, draft] of [['Haselnussbrot', breadRecipe(ids), BREAD_DRAFT], ['Walnuss-Dinkel-Riegel', barRecipe(ids), BAR_DRAFT]] as const) {
      const r = await tx.insertInto('label_recipe').values({ organization_id: org, name, dish_id: null }).returning('id').executeTakeFirstOrThrow();
      await insertRecipeVersion(tx, org, owner.userId, r.id, 1, recipeVersionCreate.parse(recipe));
      await audit(tx, org, owner, { action: 'label_recipe.created', entityType: 'label_recipe', entityId: r.id, diff: { name: [null, name], version: [null, 1] } });
      const full = labelDraft.parse({ operatorName: o.name, operatorAddress: [o.street, [o.postal_code, o.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Musterstraße 1, 12345 Musterstadt', ...draft });
      const l = await tx.insertInto('food_label').values({ organization_id: org, recipe_id: r.id, draft: JSON.stringify(full) }).returning(['id', 'recipe_id', 'draft']).executeTakeFirstOrThrow();
      await audit(tx, org, owner, { action: 'food_label.created', entityType: 'food_label', entityId: l.id, diff: { productName: [null, full.productName] } });
      await freezeLabel(tx, org, owner, l, (e) => {
        const open = e.checks.find((c) => c.severity === 'block');
        if (open) throw new Error(`Demo label ${name}: ${open.message}`);
      });
    }
    await version(ingredients.chocolate!, 2, CHOCOLATE_WITH_MILK);
    await tx.updateTable('label_ingredient').set({ current_version: 2 }).where('id', '=', ingredients.chocolate!).execute();
    await audit(tx, org, owner, { action: 'label_ingredient.version_created', entityType: 'label_ingredient', entityId: ingredients.chocolate!, diff: { version: [1, 2] } });
  });
  return true;
}
