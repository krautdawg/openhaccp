import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answers, BAR, BREAD, sheet } from '../../src/server/demo/labels.ts';
import { blsFoods, readState, searchBls } from '../../src/server/labels/bls.ts';
import { calculate, formatShare, printNutrient, printNutrition } from '../../src/shared/labels/calc.ts';
import { ingredientCreate, parseMarks, type IngredientCreate } from '../../src/shared/labels/ingredient.ts';
import { buildContent, dateLine, labelDraft, lotLine, shopText } from '../../src/shared/labels/label.ts';
import { rowsOf, type Row } from './fixtures.ts';

/** The acceptance examples of openspec/changes/food-labels/design.md §8. */
const breadRows: Row[] = [[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.hazelnuts, 300, { quid: true }], [BREAD.butter, 60], [BREAD.yeast, 30], [BREAD.salt, 20]];
const spec = (name: string, v: number[], extra: Partial<IngredientCreate> = {}): IngredientCreate => ({ name, labelText: name, kind: 'plain', source: { type: 'spec', note: 'Test', date: '2026-12-01' }, values: sheet(v), allergens: answers({}), ...extra });
const JAM: Row[] = [
  [{ name: 'Erdbeeren', labelText: 'Erdbeeren', kind: 'plain', source: { type: 'bls', code: 'F301100' }, allergens: answers({}) }, 550, { quidGroup: 'Früchte' }],
  [{ name: 'Zucker', labelText: 'Zucker', kind: 'plain', source: { type: 'bls', code: 'S111000' }, allergens: answers({}) }, 500],
  [{ name: 'Pektin', labelText: 'Pektin', kind: 'additive', additiveClass: 'Geliermittel', source: { type: 'bls', code: 'R466000' }, allergens: answers({}) }, 10],
  [{ name: 'Zitronensaft', labelText: 'Zitronensaft', kind: 'plain', source: { type: 'bls', code: 'F601600' }, allergens: answers({}) }, 20],
];

describe('acceptance examples', () => {
  it('A: hazelnut bread', () => {
    const c = calculate(rowsOf(breadRows), 1650);
    expect(printNutrition(c, true)).toEqual({ energy: '1501 kJ / 358 kcal', fat: '15 g', saturates: '2,8 g', carbs: '46 g', sugars: '1,2 g', fibre: '4,0 g', protein: '8,7 g', salt: '1,2 g' });
    expect(c.list.map((l) => [l.name, Math.round(l.weightG)])).toEqual([['Weizenmehl', 1000], ['Haselnüsse', 300], ['Wasser', 240], ['Butter (Milch)', 60], ['Hefe', 30], ['Speisesalz', 20]]);
    expect(buildContent(labelDraft.parse({}), c, printNutrition(c, true)).ingredients).toBe('Zutaten: [[Weizen]]mehl, [[Haselnüsse]] (18 %), Wasser, Butter ([[Milch]]), Hefe, Speisesalz.');
    expect(c.problems).toEqual([]);
  });

  it('B: bar from BLS values, with the unknown values named', () => {
    const c = calculate(rowsOf([[BAR.spelt, 420, { quid: true }], [BAR.walnuts, 210, { quid: true }], [BAR.sugar, 160], [BAR.oil, 130], [BAR.chocolate, 120], [BREAD.water, 90], [BAR.tableSalt, 4]]), 1050);
    expect(c.per100.fat).toBeCloseTo(31.167, 3);
    expect(c.energyKj).toBeCloseTo(2161.3, 1);
    expect(c.energyKcal).toBeCloseTo(518.2, 1);
    const missing = c.gaps.filter((g) => g.state === 'missing').map((g) => `${g.name} ${g.nutrient}`);
    expect(missing).toContain('Brauner Zucker polyols');
    expect(missing).toContain('Rapsöl acids');
  });

  it('C: 50 g butter in 170 g are 29 %', () => {
    const c = calculate(rowsOf([[BREAD.butter, 50, { quid: true }], [BREAD.flour, 150]]), 170);
    const butter = c.list.find((l) => l.name.startsWith('Butter'))!;
    expect(butter.percent).toBeCloseTo(29.41, 2);
    expect(butter.text).toContain('(29 %)');
  });

  it('D: a mistyped final weight is refused', () => {
    const c = calculate(rowsOf([[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.hazelnuts, 200], [BREAD.salt, 20]]), 148);
    expect(c.inputG).toBe(1720);
    expect(c.problems.map((p) => p.code)).toEqual(expect.arrayContaining(['final-weight-low', 'loss-too-high']));
    expect(c.problems.find((p) => p.code === 'final-weight-low')!.message).toContain('726 g je 100 g');
  });

  it('E: strawberry jam from BLS values', () => {
    const c = calculate(rowsOf(JAM), 1000);
    const n = printNutrition(c, false);
    expect(n).toEqual({ energy: '947 kJ / 223 kcal', fat: '< 0,5 g', saturates: '< 0,1 g', carbs: '54 g', sugars: '54 g', fibre: null, protein: '< 0,5 g', salt: '< 0,01 g' });
    const content = buildContent(labelDraft.parse({ productGroup: 'jam' }), c, n);
    expect(content.shares).toEqual(['hergestellt aus 55 g Früchten je 100 g']);
    expect(content.ingredients).toBe('Zutaten: Erdbeeren, Zucker, Zitronensaft, Geliermittel: Pektin.');
    expect(c.gaps.filter((g) => g.state === 'missing' && ['polyols', 'acids'].includes(g.nutrient)).map((g) => `${g.name} ${g.nutrient}`).sort()).toEqual(['Pektin acids', 'Pektin polyols', 'Zucker polyols']);
  });
});

describe('rounding (Commission guidance, table 4)', () => {
  it.each([
    ['fat', 0, '0 g'], ['fat', 0.5, '< 0,5 g'], ['fat', 0.5001, '0,5 g'], ['fat', 0.55, '0,6 g'], ['fat', 9.94, '9,9 g'], ['fat', 9.96, '10 g'], ['fat', 10, '10 g'], ['fat', 10.49, '10 g'], ['fat', 10.5, '11 g'],
    ['carbs', 0.5, '< 0,5 g'], ['sugars', 0.51, '0,5 g'], ['protein', 9.95, '10 g'], ['fibre', 0.4, '< 0,5 g'], ['fibre', 2.25, '2,3 g'],
    ['saturates', 0, '0 g'], ['saturates', 0.1, '< 0,1 g'], ['saturates', 0.1001, '0,1 g'], ['saturates', 0.15, '0,2 g'], ['saturates', 9.96, '10 g'],
    ['salt', 0, '0 g'], ['salt', 0.0125, '< 0,01 g'], ['salt', 0.0126, '0,01 g'], ['salt', 0.015, '0,02 g'], ['salt', 0.994, '0,99 g'], ['salt', 0.996, '1,0 g'], ['salt', 1, '1,0 g'], ['salt', 1.25, '1,3 g'], ['salt', 12.34, '12,3 g'],
  ] as const)('%s %d → %s', (k, v, out) => expect(printNutrient(k, v, false)).toBe(out));

  it('never prints „0 g“ when a row only has traces', () => {
    expect(printNutrient('fat', 0, true)).toBe('< 0,5 g');
    expect(printNutrient('saturates', 0, true)).toBe('< 0,1 g');
    expect(printNutrient('salt', 0, true)).toBe('< 0,01 g');
  });

  it('rounds shares: whole percent from 10 on, one decimal below', () => {
    expect([9.94, 9.95, 10, 10.5, 0.25].map(formatShare)).toEqual(['9,9', '10', '10', '11', '0,3']);
  });
});

describe('calculation', () => {
  const sugar = spec('Zucker', [0, 0, 100, 100, 0, 0, 0]);
  const meat = spec('Fleisch', [10, 4, 0, 0, 0, 20, 0], { values: sheet([10, 4, 0, 0, 0, 20, 0], 70) });
  const rum = spec('Rum', [], { kind: 'volatile', values: { ...sheet([]), alcohol: { state: 'value', amount: 33 } } });

  it('counts polyols, alcohol, acids and fibre with their own factors', () => {
    const v = { ...sheet([0, 0, 50, 0, 10, 0, 0]), polyols: { state: 'value' as const, amount: 20 }, alcohol: { state: 'value' as const, amount: 5 }, acids: { state: 'value' as const, amount: 2 } };
    const c = calculate(rowsOf([[spec('Mix', [], { values: v }), 100]]), 100);
    expect(c.energyKj).toBeCloseTo(17 * 30 + 10 * 20 + 8 * 10 + 29 * 5 + 13 * 2, 6);
    expect(c.energyKcal).toBeCloseTo(4 * 30 + 2.4 * 20 + 2 * 10 + 7 * 5 + 3 * 2, 6);
  });

  it('leaves water out only when none is left, or up to 5 % on request', () => {
    const list = (water: number, final: number, omitWater: boolean) => calculate(rowsOf([[sugar, 95], [BREAD.water, water]]), final, 0, { omitWater }).list.map((l) => l.name);
    expect(list(20, 95, false)).toEqual(['Zucker']);
    expect(list(5, 100, false)).toEqual(['Zucker', 'Wasser']);
    expect(list(5, 100, true)).toEqual(['Zucker']);
    expect(list(5.2, 100.2, true)).toEqual(['Zucker', 'Wasser']);
  });

  it('counts only what is left of a volatile ingredient and allows its loss', () => {
    const c = calculate(rowsOf([[sugar, 100], [rum, 50, { remainingG: 10 }]]), 110);
    expect(c.per100.alcohol).toBeCloseTo(3, 6);
    expect(c.list.map((l) => l.weightG)).toEqual([100, 10]);
    expect(c.problems).toEqual([]);
  });

  it('states shares over 100 % in grams per 100 g', () => {
    const c = calculate(rowsOf([[meat, 120, { quid: true }]]), 100);
    expect(c.list[0]!.text).toBe('Fleisch (120 g je 100 g Enderzeugnis)');
  });

  it('takes the waste out of the base weight and merges the same ingredient', () => {
    const c = calculate(rowsOf([[sugar, 60, { quid: true }], [sugar, 40]]), 80, 20);
    expect(c.effectiveG).toBe(100);
    expect(c.list).toHaveLength(1);
    expect(c.list[0]!.percent).toBe(100);
  });

  it('refuses a final weight above the input, from just over 1 %', () => {
    const codes = (final: number) => calculate(rowsOf([[meat, 100]]), final).problems.map((p) => p.code);
    expect(codes(101)).toEqual([]);
    expect(codes(101.1)).toEqual(['final-weight-high']);
    // 70 g water and 1 % tolerance: 29 g is the smallest possible weight.
    expect(codes(30)).toEqual([]);
    expect(codes(28)).toContain('loss-too-high');
  });

  it('finds more saturates than fat and more sugar than carbohydrates', () => {
    expect(calculate(rowsOf([[spec('X', [1, 2, 1, 2, 0, 0, 0]), 100]]), 100).problems.map((p) => p.code)).toEqual(['saturates-over-fat', 'sugars-over-carbs']);
  });
});

describe('BLS 4.0', () => {
  it('holds every food of the original file', () => {
    expect(blsFoods().size).toBe(7140);
    expect(gunzipSync(readFileSync('src/server/labels/bls/bls-4.0.csv.gz')).length).toBeGreaterThan(100_000);
  });
  it('finds plain flours first and folds umlauts', () => {
    expect(searchBls('Weizenmehl')[0]!.name).toMatch(/Weizen/);
    expect(searchBls('Dinkelmehl').map((h) => h.code)).toContain('C234000');
    expect(searchBls('walnusse').map((h) => h.code)).toContain('H120100');
    expect(searchBls('xyzxyz')).toEqual([]);
  });
  it('keeps the state of each spelling', () => {
    expect(readState('')).toEqual({ state: 'missing' });
    expect(readState('1.5')).toEqual({ state: 'value', amount: 1.5 });
    expect(readState('0')).toEqual({ state: 'value', amount: 0 });
    // The states that occur in the file.
    const states = new Set([...blsFoods().values()].flatMap((f) => Object.values(f.values).map((v) => v.state)));
    expect(states).toEqual(new Set(['value', 'trace', 'below_limit', 'missing']));
  });
});

describe('ingredients', () => {
  const fields = (extra: object) => {
    const r = ingredientCreate.safeParse({ ...BREAD.flour, ...extra });
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };
  it('takes a complete answer only', () => {
    expect(fields({})).toEqual([]);
    const { milk: _, ...rest } = BREAD.flour.allergens;
    expect(fields({ allergens: rest })).toEqual(['allergens.milk']);
    expect(fields({ allergens: answers({ gluten: [] }) })).toContain('allergens.gluten');
    expect(fields({ allergens: answers({ gluten: ['nonsense'] }) })).toContain('allergens.gluten');
  });
  it('wants the name of Annex II inside a mark', () => {
    expect(fields({ labelText: 'Weizenmehl' })).toContain('allergens.gluten');
    expect(fields({ labelText: '[[Butter]]', allergens: answers({ milk: [] }) })).toContain('allergens.milk');
    expect(fields({ labelText: '[[Dinkel]]mehl', allergens: answers({ gluten: ['spelt'] }) })).toContain('allergens.gluten');
    expect(fields({ labelText: '[[Dinkel]]mehl ([[Weizen]])', allergens: answers({ gluten: ['spelt'] }) })).toEqual([]);
    expect(fields({ labelText: '[[Buchweizen]]mehl' })).toContain('allergens.gluten');
    expect(fields({ labelText: '[[Weizen]]mehl', allergens: answers({}) })).toEqual(['labelText']);
    expect(fields({ labelText: '[[Weizen]mehl' })).toContain('labelText');
  });
  it('ties sub-ingredients and class names to their kinds', () => {
    expect(fields({ kind: 'compound' })).toContain('subText');
    expect(fields({ kind: 'additive' })).toContain('additiveClass');
    expect(fields({ subText: 'x' })).toContain('subText');
    expect(fields({ additiveClass: 'Emulgator' })).toContain('additiveClass');
  });
  it('wants a note for each replaced BLS value', () => {
    expect(fields({ source: { type: 'bls', code: 'C234000' }, values: { fat: { state: 'value', amount: 1 } } })).toContain('values.fat.note');
  });
  it('splits marks', () => expect(parseMarks('a [[b]]c')).toEqual([{ text: 'a ', bold: false }, { text: 'b', bold: true }, { text: 'c', bold: false }]));
});

describe('date, lot and shop text', () => {
  it('writes the lines of the label', () => {
    expect(dateLine('best_before', '2027-03-31')).toBe('mindestens haltbar bis 31.03.2027');
    expect(dateLine('use_by', null, 'Deckel')).toBe('zu verbrauchen bis siehe Deckel');
    expect([lotLine('42'), lotLine('L42')]).toEqual(['L 42', 'L42']);
  });
  it('keeps allergens visible in the shop and escapes html', () => {
    const c = calculate(rowsOf(breadRows), 1650);
    const s = shopText(buildContent(labelDraft.parse({ productName: 'Brot <b>', netQuantityG: 1500 }), c, printNutrition(c, false)));
    expect(s.text).toContain('Zutaten: WEIZENmehl, HASELNÜSSE (18 %)');
    expect(s.text).toContain('Nettofüllmenge: 1,5 kg');
    expect(s.html).toContain('<strong>Weizen</strong>mehl');
    expect(s.html).toContain('Brot &lt;b&gt;');
    expect(s.text).not.toMatch(/haltbar|Los/);
  });
});
