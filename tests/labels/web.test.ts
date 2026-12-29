import { describe, expect, it } from 'vitest';
import { append, edit, fromApi, pieces, toApi, toggle } from '../../src/web/pages/haccp/labels/marks.ts';
import { parseNumber } from '../../src/web/pages/haccp/labels/numbers.ts';
import { parseRecipe, sameIngredient, similarIngredients } from '../../src/web/pages/haccp/labels/parseRecipe.ts';
import { navCount } from '../../src/web/lib/nav.ts';
import { waitingRows } from '../../src/web/lib/waiting.ts';
import type { OverviewCounts } from '../../src/shared/auth.ts';

describe('recipe as text', () => {
  const one = (l: string, lang: 'de' | 'en' = 'de') => { const r = parseRecipe(l, lang)[0]!; return [r.name, r.grams]; };
  it('reads grams and kilograms before and after the name', () => {
    expect(one('500 g Weizenmehl Type 550')).toEqual(['Weizenmehl Type 550', 500]);
    expect(one('- Weizenmehl Type 550: 1,5 kg')).toEqual(['Weizenmehl Type 550', 1500]);
    expect(one('Salz 12,5g')).toEqual(['Salz', 12.5]);
    expect(one('0.125 kg Butter')).toEqual(['Butter', 125]);
    expect(one('Haselnüsse (200 g)')).toEqual(['Haselnüsse', 200]);
    expect(one('Haselnüsse (200 g, geröstet)')).toEqual(['Haselnüsse, geröstet', 200]);
    expect(one('Kuvertüre 70 % 200 g')).toEqual(['Kuvertüre 70 %', 200]);
    expect(one('1.5 kg flour', 'en')).toEqual(['flour', 1500]);
  });
  it('leaves every other unit open and converts nothing', () => {
    expect(one('2 EL Honig')).toEqual(['Honig', null]);
    expect(one('3 Eier')).toEqual(['Eier', null]);
    expect(one('250 ml Milch')).toEqual(['Milch', null]);
    expect(one('1 Prise Salz')).toEqual(['Salz', null]);
    expect(one('500 mg Safran')).toEqual(['Safran', null]);
    expect(one('Mehl')).toEqual(['Mehl', null]);
    expect(one('½ TL Zimt')).toEqual(['Zimt', null]);
  });
  it('leaves a weight open that is not certain', () => {
    for (const l of ['2 Eier à 60 g', '2 Eier 60 g', '2 x 500 g Mehl', 'ca. 500 g Mehl', '100-200 g Wasser', '100 bis 200 g Wasser', '1.250 g Mehl', '500 g oder 600 g Mehl', '0 g Salz']) expect(parseRecipe(l, 'de')[0]!.grams, l).toBeNull();
  });
  it('keeps each line as it was written and drops empty ones', () => {
    expect(parseRecipe('Teig\n\n500 g Mehl\r\n---\n2 EL Öl', 'de').map((r) => r.raw)).toEqual(['Teig', '500 g Mehl', '2 EL Öl']);
  });
  it('fills in an ingredient only when the name is the same', () => {
    const all = [{ name: 'Haselnuss' }, { name: 'Weizenmehl Type 550' }, { name: 'Weizenmehl Type 405' }];
    expect(sameIngredient('Haselnüsse', all)?.name).toBe('Haselnuss');
    expect(sameIngredient('weizenmehl type 550', all)?.name).toBe('Weizenmehl Type 550');
    expect(sameIngredient('Weizenmehl', all)).toBeUndefined();
    expect(similarIngredients('Weizenmehl', all)).toHaveLength(2);
  });
});

describe('numbers', () => {
  it('never guesses a thousands separator', () => {
    expect(parseNumber('1.250', 'de')).toBeNull();
    expect(parseNumber('1,250', 'de')).toBe(1.25);
    expect(parseNumber('1.250,5', 'de')).toBe(1250.5);
    expect(parseNumber('1 250', 'de')).toBe(1250);
    expect(parseNumber('1,250', 'en')).toBeNull();
    expect(parseNumber('1.250', 'en')).toBe(1.25);
    expect(parseNumber('12.5', 'de')).toBe(12.5);
    for (const s of ['', '-1', '1e3', '1,2,3', 'x', '1.2.3']) expect(parseNumber(s, 'de'), s).toBeNull();
  });
});

describe('marks', () => {
  it('goes there and back', () => {
    for (const s of ['[[Weizen]]mehl', 'Butter ([[Milch]])', 'Salz', '[[Dinkel]] [[Weizen]]']) expect(toApi(fromApi(s))).toBe(s);
  });
  it('a tap marks the name inside the word, a second one takes it back', () => {
    const m = fromApi('Weizenmehl Type 550');
    const p = pieces(m);
    expect(p.map((x) => x.text)).toEqual(['Weizen', 'mehl', 'Type', '550']);
    const on = toggle(m, p[0]!.from, p[0]!.to);
    expect(toApi(on)).toBe('[[Weizen]]mehl Type 550');
    expect(pieces(on)[0]).toMatchObject({ text: 'Weizen', bold: true });
    expect(toApi(toggle(on, 0, 6))).toBe('Weizenmehl Type 550');
  });
  it('marks a selection without its spaces, across words', () => {
    expect(toApi(toggle(fromApi('aus Dinkel Weizen hier'), 3, 18))).toBe('aus [[Dinkel Weizen]] hier');
  });
  it('keeps marks when text around them changes, drops one that is cut', () => {
    const m = fromApi('[[Weizen]]mehl, Butter ([[Milch]])');
    expect(toApi(edit(m, 'Bestes Weizenmehl, Butter (Milch)'))).toBe('Bestes [[Weizen]]mehl, Butter ([[Milch]])');
    expect(toApi(edit(m, 'Weizenmehl Type 550, Butter (Milch)'))).toBe('[[Weizen]]mehl Type 550, Butter ([[Milch]])');
    expect(toApi(edit(m, 'Weizmehl, Butter (Milch)'))).toBe('Weizmehl, Butter ([[Milch]])');
    expect(toApi(edit(fromApi(''), 'a [[b]]'))).toBe('a ((b))');
  });
  it('adds a missing name in brackets', () => {
    expect(toApi(append(fromApi('Butter'), 'Milch'))).toBe('Butter ([[Milch]])');
  });
});

describe('outdated labels in the overview', () => {
  it('are counted in the navigation and listed as waiting work', () => {
    const c = (outdatedLabels: number | null) => ({ outdatedLabels, setup: { haccp: true, mfa: true, orgDetails: true, users: true } }) as unknown as OverviewCounts;
    expect(navCount('/etiketten', c(3))).toBe(3);
    expect(navCount('/etiketten', c(null))).toBe(0);
    expect(waitingRows(c(1))).toMatchObject([{ key: 'labels', to: '/etiketten' }]);
    expect(waitingRows(c(2), 'en')[0]!.what).toContain('2');
    expect(waitingRows(c(null))).toEqual([]);
  });
});
