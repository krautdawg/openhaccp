import { ingredientDataOf } from '../../src/server/labels/store.ts';
import type { CalcItem } from '../../src/shared/labels/calc.ts';
import { ingredientCreate, type IngredientCreate } from '../../src/shared/labels/ingredient.ts';

/** Rows for `calculate` without a database: [ingredient, grams, extras]. */
export type Row = [IngredientCreate, number, Partial<Pick<CalcItem, 'quid' | 'quidGroup' | 'remainingG' | 'fruit'>>?];
export const rowsOf = (rows: Row[]): (CalcItem & { outdated: boolean })[] =>
  rows.map(([i, amountG, extra]) => ({ ingredientId: i.name, name: i.name, data: ingredientDataOf(ingredientCreate.parse(i)), amountG, outdated: false, ...extra }));
