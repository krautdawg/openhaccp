import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { answers, BREAD, BREAD_DRAFT, sheet } from '../../src/server/demo/labels.ts';
import { layoutLabel, noGlyph, renderLabels } from '../../src/server/pdf/label.ts';
import { calculate, printNutrition } from '../../src/shared/labels/calc.ts';
import { runChecks } from '../../src/shared/labels/checks.ts';
import { ingredientCreate, type IngredientCreate } from '../../src/shared/labels/ingredient.ts';
import { buildContent, dateLine, labelDraft, lotLine, type LabelContent, type LabelDraftPatch } from '../../src/shared/labels/label.ts';
import { rowsOf, type Row } from './fixtures.ts';

/** Rules added after the review of the module; each case is one the review had seen going wrong. */

const spec = (name: string, extra: Partial<IngredientCreate> = {}): IngredientCreate => ({ name, labelText: name, kind: 'plain', source: { type: 'spec', note: 'Test', date: '2026-12-01' }, values: sheet([1, 0, 10, 0, 0, 1, 0]), allergens: answers({}), ...extra });
const rows: Row[] = [[BREAD.flour, 1000], [BREAD.water, 500], [BREAD.salt, 20]];
const draftOf = (d: LabelDraftPatch) => labelDraft.parse({ operatorName: 'Testbetrieb', operatorAddress: 'Weg 1, 12345 Ort', ...BREAD_DRAFT, ...d });
const checksOf = (items: ReturnType<typeof rowsOf>, d: LabelDraftPatch = {}) => runChecks({ draft: draftOf(d), items, calculation: calculate(items, 1500), missingMm: null, dish: null, noGlyph });
const messages = (code: string, d: LabelDraftPatch = {}, extra: Row[] = []) => checksOf(rowsOf([...rows, ...extra]), d).filter((c) => c.code === code).map((c) => c.message);

describe('a word that names an allergen (H1)', () => {
  const fields = (b: Partial<IngredientCreate>) => {
    const r = ingredientCreate.safeParse({ ...spec('x'), ...b });
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };
  it.each(['Weizenmehl', 'Butter (Milch)', 'Haselnüsse', 'Kokosmilch', 'Muskatnuss', 'Buchweizenmehl', 'glutenfreie Weizenstärke', 'Sojalecithin', 'Eigelb', 'Thunfisch'])('is refused without a highlight when the group says no: %s', (labelText) => expect(fields({ labelText })).toContain('labelText'));
  it('is refused in the ingredients of an ingredient too', () => expect(fields({ kind: 'compound', subText: 'Zucker, Milchpulver' })).toContain('subText'));
  it('needs the highlight at every place, not only at one', () => {
    const milk = answers({ milk: [] });
    expect(fields({ labelText: '[[Milch]]pulver, Vollmilch', allergens: milk })).toEqual(['labelText']);
    expect(fields({ labelText: '[[Milch]]pulver, Voll[[milch]]', allergens: milk })).toEqual([]);
  });
  it('goes through with a deliberate exception for exactly this word', () => {
    const cases: [string, 'milk' | 'nuts' | 'gluten', string][] = [['Kokosmilch', 'milk', 'Kokosmilch'], ['Muskatnuss', 'nuts', 'muskatnuss'], ['Buchweizenmehl', 'gluten', 'Buchweizenmehl'], ['glutenfreie Weizenstärke', 'gluten', 'Weizenstärke']];
    for (const [labelText, allergen, word] of cases) expect(fields({ labelText, exceptions: [{ allergen, word }] }), labelText).toEqual([]);
    expect(fields({ labelText: 'Kokosmilch, Milchpulver', exceptions: [{ allergen: 'milk', word: 'Kokosmilch' }] })).toEqual(['labelText']);
    expect(fields({ labelText: 'Zucker', exceptions: [{ allergen: 'milk', word: 'Kokosmilch' }] })).toEqual(['exceptions.0']);
  });
  it('leaves other words alone', () => {
    for (const labelText of ['Speisesalz', 'Milchsäure', 'Erdbeeren', 'Eis', 'Reis', 'Genussmittel']) expect(fields({ labelText }), labelText).toEqual([]);
  });
  it.each([['Sahne', 'milk'], ['Quark', 'milk'], ['Butter', 'milk'], ['Tofu', 'soy'], ['Hartweizengrieß', 'gluten'], ['Gluten', 'gluten'], ['Gerstenmalz', 'gluten'], ['Marzipan', 'nuts'], ['Räucherlachs', 'fish'], ['Garnelen', 'crustaceans'], ['Miesmuscheln', 'molluscs'], ['Tahini', 'sesame'], ['E 220', 'sulphites'], ['Mayonnaise', 'eggs']] as const)('asks about a food that usually comes from an allergen when the group says no: %s', (labelText, allergen) => {
    expect(fields({ labelText })).toContain('labelText');
    expect(fields({ labelText, exceptions: [{ allergen, word: labelText }] })).toEqual([]);
  });
  it('does not ask about foods that only sound like it', () => {
    for (const labelText of ['Kakaobutter', 'Butternutkürbis', 'Schmalz', 'Maisgrieß', 'glutenfreies Reismehl', 'Sonnenblumenlecithin', 'Austernpilze', 'E 2200']) expect(fields({ labelText }), labelText).toEqual([]);
  });
  it('leaves such a food to the highlight once the group says yes', () => expect(fields({ labelText: 'Schlagsahne ([[Milch]])', allergens: answers({ milk: [] }) })).toEqual([]));
  it('stops the release of such a food stored with „no“', () => {
    const items = rowsOf(rows);
    items[0]!.data = { ...items[0]!.data, labelText: 'Sahne', allergens: answers({}) as typeof items[0]['data']['allergens'] };
    expect(checksOf(items).find((c) => c.code === 'allergen-unmarked')).toMatchObject({ severity: 'block', message: expect.stringContaining('stammt meist') as string });
  });
  it('stops the release of an ingredient stored before the rule, and shows an exception', () => {
    const items = rowsOf([...rows, [spec('Kokosmilch', { exceptions: [{ allergen: 'milk', word: 'Kokosmilch' }] }), 50]]);
    items[0]!.data = { ...items[0]!.data, labelText: 'Weizenmehl', allergens: answers({}) as typeof items[0]['data']['allergens'] };
    const found = checksOf(items);
    expect(found.find((c) => c.code === 'allergen-unmarked')).toMatchObject({ severity: 'block', message: expect.stringContaining('Weizenmehl') as string });
    expect(found.find((c) => c.code === 'allergen-exception')).toMatchObject({ severity: 'confirm', message: expect.stringContaining('Kokosmilch') as string });
  });
});

describe('statements that depend on the recipe', () => {
  const additive = (labelText: string): Row => [spec('Süße', { labelText, kind: 'additive', additiveClass: 'Süßungsmittel' }), 2];
  const sugar: Row = [spec('Zucker', { values: sheet([0, 0, 100, 100, 0, 0, 0]) }), 100];
  it('asks for the source of phenylalanine (M2)', () => {
    for (const t of ['Aspartam', 'E 951', 'E951', 'E-962']) expect(messages('phenylalanine', {}, [additive(t)]), t).toHaveLength(1);
    expect(messages('phenylalanine', { extraStatements: ['enthält eine Phenylalaninquelle'] }, [additive('Aspartam')])).toEqual([]);
    expect(messages('phenylalanine', {}, [additive('Xylit')])).toEqual([]);
    expect(messages('extra-statements')[0]).toContain('Aspartam');
  });
  it('knows both wordings for sweeteners (M3)', () => {
    const m = (nameAddition: string, extra: Row[]) => messages('sweetener', { nameAddition }, extra);
    expect(m('mit Süßungsmittel', [additive('Xylit'), sugar])[0]).toContain('„mit Zucker und Süßungsmittel“');
    expect(m('mit Zucker und Süßungsmittel', [additive('Xylit'), sugar])).toEqual([]);
    expect(m('mit Zuckern und Süßungsmitteln', [additive('Xylit'), sugar])).toEqual([]);
    expect(m('mit Süßungsmittel', [additive('Xylit')])).toEqual([]);
    expect(m('', [additive('Xylit')])).toHaveLength(1);
    const dates: Row = [spec('Datteln', { values: sheet([0, 0, 65, 63, 0, 2, 0]) }), 100];
    expect(m('mit Süßungsmittel', [additive('Xylit'), dates])[0]).toContain('Zählt sie als zugesetzter Zucker');
  });
  it.each(['storage', 'usage', 'origin'] as const)('stops a claim in %s (N1)', (k) => expect(messages('claim', { [k]: 'Glutenfrei und zuckerfrei' })).toHaveLength(1));
  it('stops characters neither font has, and names them (N3)', () => {
    expect(messages('no-glyph', { productName: '寿司' })).toEqual([expect.stringContaining('寿 司')]);
    expect(messages('no-glyph', { productName: 'Świętokrzyska Борщ Crème brûlée' })).toEqual([]);
  });
  it('asks when no storage conditions are given (N8)', () => {
    expect(messages('storage-empty', { storage: '' })).toHaveLength(1);
    expect(messages('storage-empty')).toEqual([]);
  });
});

it('puts an L before every lot that does not have one (N2)', () => {
  expect(['Linz 3', 'Lager 3', '42'].map(lotLine)).toEqual(['L Linz 3', 'L Lager 3', 'L 42']);
  expect(['l12', 'L12', 'L 3', 'L-3', 'L.3', 'L: 3'].map(lotLine)).toEqual(['L12', 'L12', 'L 3', 'L-3', 'L.3', 'L: 3']);
});

describe('groups and fruit', () => {
  const berries = (extra: Row[2], g: number): Row => [spec('Erdbeeren'), g, extra];
  it('does not lose the second group of the same ingredient (N5)', () => {
    const c = calculate(rowsOf([berries({ quidGroup: 'Obst' }, 200), berries({ quidGroup: 'Beeren' }, 100)]), 300);
    expect(c.problems.map((p) => p.code)).toContain('group-conflict');
  });
  it('counts as fruit what is marked as fruit, not what a group is called (N6)', () => {
    const c = calculate(rowsOf([berries({ quidGroup: 'Fruchtzucker' }, 100), [spec('Pektin'), 100]]), 200);
    const draft = draftOf({ productGroup: 'jam' });
    expect(buildContent(draft, c, printNutrition(c, false)).shares).toEqual(['Fruchtzucker 50 %']);
    expect(checksOf(rowsOf([berries({ quidGroup: 'Fruchtzucker' }, 100)]), { productGroup: 'jam' }).map((x) => x.code)).toContain('fruit-missing');
  });
});

describe('layout and print', () => {
  const calc = calculate(rowsOf(rows), 1500);
  const content = (over: Partial<LabelContent>): LabelContent => ({ ...buildContent(draftOf({}), calc, printNutrition(calc, false)), ...over });
  const layout = (over: Partial<LabelContent>, d: LabelDraftPatch = {}) => layoutLabel({ content: content(over), draft: draftOf(d), dateText: dateLine('best_before', '2027-03-31'), lot: 'L 1' });
  it('splits a long word with a hyphen (N4)', () => {
    const name = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenkuchen';
    const lines = layout({ name }, { widthMm: 60, heightMm: 150 }).items.map((i) => i.text);
    const at = lines.findIndex((t) => t.startsWith('Donau'));
    expect(lines[at]).toMatch(/-$/);
    const parts = lines.slice(at).slice(0, lines.slice(at).findIndex((t) => !t.endsWith('-')) + 1);
    expect(parts.join('').replace(/-/g, '')).toBe(name);
  });
  it('draws the label once for all copies', async () => {
    const l = layout({}, {});
    const one = (await renderLabels(l, { title: 't', copies: 1, layout: 'single' })).length;
    const many = await renderLabels(l, { title: 't', copies: 1000, layout: 'single' });
    expect(many.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1000);
    expect((many.length - one) / 999).toBeLessThan(700);
  });
  it('keeps no text in memory after measuring it', () => {
    setFlagsFromString('--expose_gc');
    const gc = runInNewContext('gc') as () => void;
    const text = (n: number) => Array.from({ length: 6000 }, (_, i) => `z${n}x${i}y`).join(' ');
    layout({ ingredients: text(0) });
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let n = 1; n <= 8; n++) layout({ ingredients: text(n) });
    gc();
    expect((process.memoryUsage().heapUsed - before) / 1e6).toBeLessThan(5);
  });
});
