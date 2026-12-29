import { NUTRIENTS, plainText, type IngredientData, type Nutrient, type NutrientValue } from './ingredient.ts';
import type { Calculation, PrintedNutrition } from './recipe.ts';

/** Version of the rules in this file and in checks.ts, stored with every release. Raise it when a result can change. */
export const RULES_VERSION = '2026-12-30';

export interface CalcItem {
  ingredientId: string;
  /** Internal name, for messages. */
  name: string;
  data: IngredientData;
  amountG: number;
  remainingG?: number | null;
  quid?: boolean;
  quidGroup?: string | null;
  /** Counts as fruit in „hergestellt aus … g Früchten je 100 g“. */
  fruit?: boolean;
}

/** Annex XIV of Regulation (EU) 1169/2011. Polyols are part of the carbohydrates and have their own factor. */
const KJ = { fat: 37, carbs: 17, protein: 17, fibre: 8, alcohol: 29, acids: 13 } as const;
const KCAL = { fat: 9, carbs: 4, protein: 4, fibre: 2, alcohol: 7, acids: 3 } as const;
const energy = (v: Record<Nutrient, number>, f: Record<keyof typeof KJ, number>, polyols: number) => f.fat * v.fat + f.carbs * (v.carbs - v.polyols) + polyols * v.polyols + f.protein * v.protein + f.fibre * v.fibre + f.alcohol * v.alcohol + f.acids * v.acids;

const zeros = () => Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) as Record<Nutrient, number>;
const EPS = 1e-9;
/** Commercial rounding; the epsilon catches 2.675 stored as 2.67499999… */
const round = (v: number, digits: number) => Math.round((v + EPS) * 10 ** digits) / 10 ** digits;
const de = (v: number, digits: number) => round(v, digits).toFixed(digits).replace('.', ',');
export const formatG = (v: number) => String(round(v, 3)).replace('.', ',');

/** Saturates are a part of the fat: without fat worth measuring, a missing value is „below the limit“ (BLS pectin R466000). */
function valueOf(d: IngredientData, k: Nutrient): NutrientValue {
  const v = d.values[k];
  const fat = d.values.fat;
  return k === 'saturates' && v.state === 'missing' && (fat.state === 'trace' || fat.state === 'below_limit' || (fat.state === 'value' && fat.amount === 0)) ? { state: 'below_limit' } : v;
}
const num = (d: IngredientData, k: Nutrient) => valueOf(d, k).amount ?? 0;

/** Text in the ingredient list, with allergen marks. */
const labelOf = (d: IngredientData) => (d.kind === 'additive' && !(d.additiveClass === 'modifizierte Stärke' && /modifizierte/i.test(d.labelText)) ? `${d.additiveClass}: ${d.labelText}` : d.labelText);

/** Same ingredient or same text in several rows: one entry of the list. */
const sameEntry = (a: Pick<CalcItem, 'ingredientId' | 'data'>, b: Pick<CalcItem, 'ingredientId' | 'data'>) => a.data.kind === b.data.kind && (a.ingredientId === b.ingredientId || (labelOf(a.data) === labelOf(b.data) && a.data.subText === b.data.subText));
/** Rows whose group differs from an earlier row of the same entry: an entry can only count in one group. */
export const groupConflicts = (items: Pick<CalcItem, 'ingredientId' | 'data' | 'quidGroup'>[]) =>
  items.flatMap((i, n) => (i.quidGroup && items.slice(0, n).some((b) => b.quidGroup && b.quidGroup !== i.quidGroup && sameEntry(b, i)) ? [n] : []));

/** Whole percent from 10 on, else one decimal (also for „x g je 100 g“). */
export const formatShare = (v: number) => (round(v, 1) >= 10 ? de(v, 0) : de(v, 1));

/**
 * Nutrition per 100 g, energy, ingredient order and shares of one recipe (design.md §4). Pure and without rounding;
 * `problems` are the findings of §4.7 that make the recipe impossible.
 */
export function calculate(items: CalcItem[], finalWeightG: number, wasteG = 0, opts: { omitWater?: boolean } = {}): Calculation {
  const effective = finalWeightG + wasteG;
  const input = items.reduce((s, i) => s + i.amountG, 0);
  const counted = (i: CalcItem) => (i.data.kind === 'volatile' ? (i.remainingG ?? 0) : i.amountG);

  // 1. Sums
  const sum = zeros();
  const gaps: Calculation['gaps'] = [];
  const rows = items.map((i, item) => {
    const contribution = zeros();
    for (const k of NUTRIENTS) {
      const v = valueOf(i.data, k);
      if (v.state !== 'value' && counted(i) > 0) gaps.push({ item, name: i.name, nutrient: k, state: v.state });
      contribution[k] = (counted(i) * (v.amount ?? 0)) / 100;
      sum[k] += contribution[k];
    }
    return { name: i.name, amountG: i.amountG, countedG: counted(i), contribution };
  });
  const per100 = zeros();
  for (const k of NUTRIENTS) per100[k] = (sum[k] / effective) * 100;

  const merged: { text: string; name: string; kind: string; sub?: string; rows: CalcItem[]; weight: number; quid: boolean; fruit: boolean; group: string | null; items: number[] }[] = [];
  items.forEach((i, item) => {
    const text = labelOf(i.data);
    const same = merged.find((m) => m.rows.some((r) => sameEntry(r, i)));
    if (!same) return void merged.push({ text, name: plainText(i.data.labelText), kind: i.data.kind, sub: i.data.subText, rows: [i], weight: counted(i), quid: !!i.quid, fruit: !!i.fruit, group: i.quidGroup ?? null, items: [item] });
    same.rows.push(i);
    same.weight += counted(i);
    same.quid ||= !!i.quid;
    same.fruit ||= !!i.fruit;
    same.group ??= i.quidGroup ?? null;
    same.items.push(item);
  });

  // 4. Order: added water by what is left of it in the final product.
  const waterIn = merged.filter((m) => m.kind === 'water').reduce((s, m) => s + m.weight, 0);
  const others = merged.filter((m) => m.kind !== 'water').reduce((s, m) => s + m.weight, 0);
  const waterLeft = Math.min(waterIn, Math.max(0, effective - others));
  for (const m of merged) if (m.kind === 'water') m.weight = (m.weight / waterIn) * waterLeft;
  const dropWater = waterLeft <= EPS || (!!opts.omitWater && waterLeft <= effective * 0.05 + EPS);
  const ordered = merged.filter((m) => m.kind !== 'water' || !dropWater).sort((a, b) => b.weight - a.weight);

  // 5. Shares of the final product (Annex VIII no. 4); above 100 % in grams per 100 g.
  const percent = (g: number) => (g / effective) * 100;
  const grams = merged.filter((m) => m.quid || m.group).reduce((s, m) => s + percent(m.weight), 0) > 100 + EPS;
  const share = (p: number) => (grams ? `${formatShare(p)} g je 100 g Enderzeugnis` : `${formatShare(p)} %`);
  const list = ordered.map((m) => ({ text: `${m.text}${m.quid ? ` (${share(percent(m.weight))})` : ''}${m.sub ? ` (${m.sub})` : ''}`, name: m.name, weightG: m.weight, percent: percent(m.weight), quid: m.quid || !!m.group || m.fruit, items: m.items }));
  const groupNames = [...new Set(merged.map((m) => m.group).filter((g): g is string => !!g))];
  const groups = groupNames.map((name) => {
    const p = percent(merged.filter((m) => m.group === name).reduce((s, m) => s + m.weight, 0));
    return { name, percent: p, text: `${name} ${share(p)}` };
  });

  const fruit = merged.filter((m) => m.fruit);
  const fruitPercent = fruit.length ? percent(fruit.reduce((s, m) => s + m.weight, 0)) : null;

  // 7. Impossible
  const problems: Calculation['problems'] = [];
  const problem = (code: string, message: string) => problems.push({ code, message });
  if (groupConflicts(items).length) problem('group-conflict', 'Dieselbe Zutat steht in zwei verschiedenen gemeinsamen Mengenangaben. Gib allen ihren Zeilen dieselbe.');
  if (effective > input * 1.01 + EPS) problem('final-weight-high', `Das Fertiggewicht von ${formatG(effective)} g ist größer als die Einwaage von ${formatG(input)} g. Wieg das fertige Produkt noch einmal.`);
  const solids = per100.fat + per100.carbs + per100.protein + per100.fibre + per100.salt;
  if (solids > 100.5 + EPS) problem('final-weight-low', `Das Fertiggewicht ist zu klein: Fett, Kohlenhydrate, Eiweiß, Ballaststoffe und Salz ergäben zusammen ${de(solids, 0)} g je 100 g.`);
  if (per100.saturates > per100.fat + 0.05 + EPS) problem('saturates-over-fat', 'Es gibt mehr gesättigte Fettsäuren als Fett. Prüfe die Werte der Zutaten.');
  if (per100.sugars > per100.carbs + 0.05 + EPS) problem('sugars-over-carbs', 'Es gibt mehr Zucker als Kohlenhydrate. Prüfe die Werte der Zutaten.');
  const unknown: string[] = [];
  let water = 0;
  for (const i of items) {
    const v = i.data.values.water;
    let w = v.amount ?? 0;
    if (v.state === 'missing') {
      w = i.data.kind === 'water' ? 100 : Math.max(0, 100 - (['fat', 'carbs', 'protein', 'fibre', 'salt'] as const).reduce((s, k) => s + num(i.data, k), 0));
      if (i.data.kind !== 'water') unknown.push(i.name);
    }
    water += (counted(i) * w) / 100 + (i.amountG - counted(i));
  }
  const loss = input - effective;
  if (loss > water + input * 0.01 + EPS) problem('loss-too-high', unknown.length
    ? `Das Fertiggewicht ist zu klein: Es fehlen ${formatG(loss)} g, die Zutaten können aber höchstens ${de(water, 0)} g Wasser verlieren. Der Wassergehalt ist unbekannt bei: ${unknown.join(', ')}.`
    : `Das Fertiggewicht ist zu klein: Es fehlen ${formatG(loss)} g, die Zutaten enthalten aber nur ${de(water, 0)} g Wasser.`);

  return { inputG: input, effectiveG: effective, per100, energyKj: energy(per100, KJ, 10), energyKcal: energy(per100, KCAL, 2.4), gaps, rows, list, groups, fruitPercent, problems };
}

/** A nutrient that is 0 although a row only has traces or lies below a limit prints „< …“ instead of „0 g“. */
const uncertain = (c: Calculation, k: Nutrient) => c.gaps.some((g) => g.nutrient === k && g.state !== 'value');

/** Rounding of the Commission guidance (table 4); the class follows the unrounded value. */
export function printNutrient(k: 'fat' | 'saturates' | 'carbs' | 'sugars' | 'protein' | 'fibre' | 'salt', v: number, notZero: boolean): string {
  const [limit, low] = k === 'salt' ? [0.0125, '< 0,01 g'] : k === 'saturates' ? [0.1, '< 0,1 g'] : [0.5, '< 0,5 g'];
  if (v <= limit + EPS) return v <= 0 && !notZero ? '0 g' : low;
  // A value that rounds up to the next class takes that class's format (9.96 → 10 g, 0.996 g salt → 1,0 g).
  if (k === 'salt') return `${round(v, 2) >= 1 ? de(v, 1) : de(v, 2)} g`;
  return `${round(v, 1) >= 10 ? de(v, 0) : de(v, 1)} g`;
}

export function printNutrition(c: Calculation, showFibre: boolean): PrintedNutrition {
  const p = (k: 'fat' | 'saturates' | 'carbs' | 'sugars' | 'protein' | 'fibre' | 'salt') => printNutrient(k, c.per100[k], uncertain(c, k));
  const fibreKnown = !c.gaps.some((g) => g.nutrient === 'fibre' && g.state === 'missing');
  return { energy: `${de(c.energyKj, 0)} kJ / ${de(c.energyKcal, 0)} kcal`, fat: p('fat'), saturates: p('saturates'), carbs: p('carbs'), sugars: p('sugars'), fibre: showFibre && fibreKnown ? p('fibre') : null, protein: p('protein'), salt: p('salt') };
}
