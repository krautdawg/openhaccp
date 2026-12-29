import { describe, expect, it } from 'vitest';
import { answers, BAR, BREAD, BREAD_DRAFT } from '../../src/server/demo/labels.ts';
import { ALLERGENS } from '../../src/shared/haccp/labels.ts';
import { calculate } from '../../src/shared/labels/calc.ts';
import { NO_OPEN_POINTS, PRINT_NOTICE, runChecks, type CheckInput } from '../../src/shared/labels/checks.ts';
import { ALLERGEN_NAMES } from '../../src/shared/labels/ingredient.ts';
import { labelDraft, PRODUCT_GROUPS, type LabelDraftPatch } from '../../src/shared/labels/label.ts';
import { rowsOf, type Row } from './fixtures.ts';

const rows: Row[] = [[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.hazelnuts, 300, { quid: true }], [BREAD.salt, 20]];
const check = (draft: LabelDraftPatch = {}, r: Row[] = rows, extra: Partial<CheckInput> = {}) => {
  const items = rowsOf(r);
  return runChecks({ draft: labelDraft.parse({ operatorName: 'Testbetrieb', operatorAddress: 'Weg 1, 12345 Ort', ...BREAD_DRAFT, ...draft }), items, calculation: calculate(items, 1650), missingMm: null, dish: null, ...extra });
};
const codes = (severity: string, ...a: Parameters<typeof check>) => check(...a).filter((c) => c.severity === severity).map((c) => c.code);

describe('label checks', () => {
  it('has nothing to stop a complete draft', () => expect(codes('block')).toEqual([]));

  it.each<[string, LabelDraftPatch]>([
    ['name-missing', { productName: '' }], ['net-missing', { netQuantityG: null }], ['operator-missing', { operatorName: '' }], ['address-missing', { operatorAddress: '' }],
    ['storage-missing', { dateKind: 'use_by', storage: '' }], ['origin-missing', { productGroup: 'honey' }], ['fruit-missing', { productGroup: 'jam' }],
    ['surface-missing', { largestSurfaceCm2: null }], ['surface-tiny', { largestSurfaceCm2: 9.9 }], ['omit-reason-missing', { nutrition: 'omit' }],
    ['omit-note-missing', { nutrition: 'omit', omitReason: 'annex_v_other' }], ['surface-not-small', { nutrition: 'omit', omitReason: 'small_surface', largestSurfaceCm2: 25 }],
    ['precaution-note', { precaution: 'Kann Spuren von Sesam enthalten.' }],
    ['claim', { productName: 'Bio-Brot' }], ['claim', { extraStatements: ['zuckerarm'] }], ['claim', { extraStatements: ['Proteinquelle'] }], ['claim', { nameAddition: 'glutenfrei' }], ['claim', { extraStatements: ['geprüft'] }],
  ])('stops with %s', (code, draft) => expect(codes('block', draft)).toContain(code));

  it('stops every product group with labelling law of its own', () => {
    for (const [k, g] of Object.entries(PRODUCT_GROUPS)) expect(codes('block', { productGroup: k as keyof typeof PRODUCT_GROUPS }).includes('group-blocked'), k).toBe('blocked' in g);
  });

  it('stops a too small label, outdated ingredients and a missing main value', () => {
    expect(check({}, rows, { missingMm: 3.25 }).find((c) => c.code === 'too-small')!.message).toContain('mm Höhe');
    const items = rowsOf(rows);
    items[0]!.outdated = true;
    expect(codes('block', {}, rows, { items })).toEqual(['ingredient-outdated']);
    const { fat: _, ...values } = BREAD.flour.values;
    const gap: Row[] = [[{ ...BREAD.flour, values }, 1000], ...rows.slice(1)];
    expect(codes('block', {}, gap)).toEqual(['value-missing']);
    expect(codes('block', { nutrition: 'omit', omitReason: 'direct_sale' }, gap)).toEqual([]);
  });

  it('asks about unknown secondary values, named ingredients and the missing table', () => {
    expect(codes('confirm', {}, [[BAR.sugar, 400], [BREAD.flour, 1000], [BREAD.water, 400]])).toContain('secondary-missing');
    expect(check({}, [[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.hazelnuts, 300]]).find((c) => c.code === 'quid')!.message).toContain('Haselnüsse');
    expect(codes('confirm', { nutrition: 'omit', omitReason: 'annex_v_19' })).toContain('nutrition-omitted');
    // An organic word in the company name is a question, not a stop.
    expect(codes('confirm', { operatorName: 'Bio-Hof' })).toContain('operator-claim');
    expect(codes('block', { operatorName: 'Bio-Hof' })).toEqual([]);
  });

  it('compares with the allergen sheet in both directions', () => {
    const dish = answers({ gluten: ['wheat'], milk: [] });
    const r = check({}, rows, { dish });
    expect(r.find((c) => c.code === 'dish-recipe-only')!.message).toContain('Schalenfrüchte');
    expect(r.find((c) => c.code === 'dish-only')!.message).toContain('Milch');
    expect(codes('confirm', {}, rows, { dish: answers({ gluten: ['wheat'], nuts: ['hazelnut'] }) })).not.toContain('dish-only');
  });

  it('knows a name for each cereal and nut, and never promises a result', () => {
    expect(ALLERGENS).toEqual(expect.arrayContaining(Object.keys(ALLERGEN_NAMES)));
    for (const t of [NO_OPEN_POINTS, PRINT_NOTICE, ...check().map((c) => c.message)]) expect(t).not.toMatch(/konform|rechtssicher|(ist|sind) (korrekt|richtig|geprüft)/i);
  });
});
