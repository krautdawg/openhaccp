import { describe, expect, it } from 'vitest';
import { BREAD, BREAD_DRAFT } from '../../src/server/demo/labels.ts';
import { digitMinimum, layoutLabel, perSheet, renderLabels, xMinimum } from '../../src/server/pdf/label.ts';
import { calculate, printNutrition } from '../../src/shared/labels/calc.ts';
import { buildContent, dateLine, labelDraft, type LabelDraftPatch } from '../../src/shared/labels/label.ts';
import { rowsOf } from './fixtures.ts';

const calc = calculate(rowsOf([[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.hazelnuts, 300, { quid: true }], [BREAD.butter, 60], [BREAD.yeast, 30], [BREAD.salt, 20]]), 1650);
const layout = (d: LabelDraftPatch = {}) => {
  const draft = labelDraft.parse({ operatorName: 'Musterbäckerei', operatorAddress: 'Musterstraße 1, 12345 Musterstadt', ...BREAD_DRAFT, ...d });
  return layoutLabel({ content: buildContent(draft, calc, printNutrition(calc, true)), draft, dateText: dateLine('best_before', '2027-03-31'), lot: 'L 4711' });
};
const pages = (b: Buffer) => b.toString('latin1').match(/\/Type \/Page\b/g)!.length;

describe('label layout', () => {
  it('knows the smallest letters and digits', () => {
    expect([50, 50.1, 200, 200.1, 1000, 1000.1].map(digitMinimum)).toEqual([2, 3, 3, 4, 4, 6]);
    expect([79.9, 80, null].map(xMinimum)).toEqual([0.9, 1.2, 1.2]);
  });

  it.each([[200, 500], [70, 60], [200, 1500], [80, 200]])('keeps the heights at %d cm² and %d g', (largestSurfaceCm2, netQuantityG) => {
    const l = layout({ largestSurfaceCm2, netQuantityG });
    expect(l.missingMm).toBeNull();
    expect(l.xHeightMm).toBeGreaterThanOrEqual(xMinimum(largestSurfaceCm2));
    expect(l.digitMm).toBeGreaterThanOrEqual(digitMinimum(netQuantityG));
    for (const i of l.items) expect(i.x).toBeGreaterThanOrEqual(0);
  });

  it('puts the values in a row before it gives up, and says how much is missing', () => {
    expect(layout({ widthMm: 100, heightMm: 60 }).sizes.linear).toBe(true);
    // A value keeps its unit when the row breaks.
    expect(layout({ widthMm: 60, heightMm: 90, largestSurfaceCm2: 70 }).items.map((i) => i.text)).not.toContain('g');
    const small = layout({ widthMm: 50, heightMm: 25 });
    expect(small.missingMm).toBeGreaterThan(0);
    expect(small.xHeightMm).toBeGreaterThanOrEqual(1.2);
  });

  it('makes one page per copy, or fills A4 sheets', async () => {
    const l = layout();
    expect(pages(await renderLabels(l, { title: 't', copies: 3, layout: 'single' }))).toBe(3);
    const { count } = perSheet(l.widthMm, l.heightMm);
    expect(pages(await renderLabels(l, { title: 't', copies: count + 1, layout: 'a4' }))).toBe(2);
    expect(perSheet(250, 80).count).toBe(0);
  });
});
