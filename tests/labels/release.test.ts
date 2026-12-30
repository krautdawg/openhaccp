import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answers, BREAD, breadRecipe, BREAD_DRAFT, sheet } from '../../src/server/demo/labels.ts';
import type { LabelCheck } from '../../src/shared/labels/label.ts';
import { reset, setupOrganization, testApp } from '../helpers.ts';

/** Release and print against changes in between; cases from the review of the module. */

const ctx = await testApp();
afterAll(() => ctx.close());
let cookie: string;
let bread: Record<keyof typeof BREAD, string>;
let breadId: Record<keyof typeof BREAD, string>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; body: any };
async function call(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown): Promise<Res> {
  const res = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie, 'if-match': '*', ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}) }, ...(method === 'GET' ? {} : { payload: (body ?? {}) as object }) });
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.rawPayload };
}
const get = (url: string) => call('GET', url);
const post = (url: string, body?: unknown) => call('POST', url, body);
const seen = async (label: string) => {
  const { checks, contentHash, content } = (await get(`/labels/labels/${label}/checks`)).body as { checks: LabelCheck[]; contentHash: string; content: { ingredients: string } };
  return { content, checks, body: { contentHash, confirmed: checks.filter((c) => c.severity === 'confirm').map((c) => c.key) } };
};
async function newLabel(name: string, draft: object = {}) {
  const recipe = (await post('/labels/recipes', { name, ...breadRecipe(bread) })).body.recipe.id as string;
  const label = (await post('/labels/labels', { recipeId: recipe, draft: { ...BREAD_DRAFT, ...draft } })).body.label.id as string;
  return { recipe, label };
}
async function release(label: string) {
  const r = await post(`/labels/labels/${label}/release`, (await seen(label)).body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.label.currentRelease.id as string;
}
const print = { date: '2099-03-31', lot: '4711', copies: 2, layout: 'single' };
/** Hex strings of the page content, inflated: what a mark on every label adds to the drawing of the label. */
const pdf = async (id: string) => (await get(`/labels/prints/${id}.pdf`)).body as Buffer;

beforeAll(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  await ctx.db.updateTable('organization').set({ street: 'Musterstraße 1', postal_code: '12345', city: 'Musterstadt' }).execute();
  const versions: Record<string, string> = {};
  const ids: Record<string, string> = {};
  for (const [key, b] of Object.entries(BREAD)) {
    const r = await post('/labels/ingredients', b);
    versions[key] = r.body.ingredient.current.id;
    ids[key] = r.body.ingredient.id;
  }
  [bread, breadId] = [versions as typeof bread, ids as typeof breadId];
});

describe('release of what was shown', () => {
  it('refuses with the new content when the recipe changed after the checks were read', async () => {
    const { recipe, label } = await newLabel('Zwischenstand');
    const before = await seen(label);
    const b = breadRecipe(bread);
    b.items = b.items.filter((i) => i.ingredientVersionId !== bread.butter);
    expect((await post(`/labels/recipes/${recipe}/versions`, b)).status).toBe(201);
    const r = await post(`/labels/labels/${label}/release`, before.body);
    expect(r.status).toBe(409);
    expect(r.body.type).toContain('content-changed');
    expect(before.content.ingredients).toContain('[[Milch]]');
    expect(r.body.content.ingredients).not.toContain('[[Milch]]');
    expect(r.body.checks.length).toBeGreaterThan(0);
    expect(r.body.calculation.list.length).toBe(5);
    expect((await get(`/labels/labels/${label}`)).body.releases).toEqual([]);
    // With the hash of what applies now it goes through.
    expect((await post(`/labels/labels/${label}/release`, { contentHash: r.body.contentHash, confirmed: r.body.checks.map((c: LabelCheck) => c.key) })).status).toBe(201);
  });

  it('wants the hash', async () => {
    const { label } = await newLabel('Ohne Prüfsumme');
    const { confirmed } = (await seen(label)).body;
    expect((await post(`/labels/labels/${label}/release`, { confirmed })).status).toBe(400);
  });

  it('gives the same hash in German and English', async () => {
    const { label } = await newLabel('Zwei Sprachen');
    const en = await ctx.app.inject({ url: `/api/v1/labels/labels/${label}/checks`, headers: { cookie: `${cookie}; ui_lang=en` } });
    expect(en.json().contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(en.json().contentHash).toBe((await seen(label)).body.contentHash);
  });

  it('freezes only what was shown when a new version arrives at the same moment', async () => {
    for (let n = 0; n < 5; n++) {
      const { recipe, label } = await newLabel(`Wettlauf ${n}`);
      const before = await seen(label);
      const b = breadRecipe(bread);
      b.items = b.items.slice(0, 3);
      const [r] = await Promise.all([post(`/labels/labels/${label}/release`, before.body), post(`/labels/recipes/${recipe}/versions`, { ...b, finalWeightG: 1500 })]);
      expect([201, 409]).toContain(r.status);
      if (r.status === 201) expect((await get(`/labels/releases/${r.body.label.currentRelease.id}`)).body.snapshot.content.ingredients).toBe(before.content.ingredients);
    }
  });

  it('catches an ingredient stored without its highlight before the rule existed', async () => {
    const recipe = (await post('/labels/recipes', { name: 'Altbestand', ...breadRecipe(bread) })).body.recipe.id;
    const label = (await post('/labels/labels', { recipeId: recipe, draft: BREAD_DRAFT })).body.label.id;
    const old = (await get(`/labels/ingredients/${breadId.flour}`)).body.ingredient.current;
    const plain = { ...old.data, labelText: 'Weizenmehl', allergens: answers({}) };
    const change = (data: object) => ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update label_ingredient_version set data = ${JSON.stringify(data)}::jsonb where id = ${old.id}`.execute(tx);
    });
    await change(plain);
    try {
      const now = await seen(label);
      expect(now.checks.filter((c) => c.code === 'allergen-unmarked').map((c) => c.severity)).toEqual(['block']);
      expect((await post(`/labels/labels/${label}/release`, now.body)).body.type).toContain('release-blocked');
    } finally { await change(old.data); }
  });
});

describe('an old print', () => {
  it('stays readable and says on every label why it is no longer printable', async () => {
    const { recipe, label } = await newLabel('Alter Druck');
    const first = await release(label);
    const p = (await post(`/labels/releases/${first}/print`, { ...print, copies: 3 })).body.id;
    const states = async () => [(await get(`/labels/releases/${first}`)).body.state, (await get(`/labels/releases/${first}/shop-text`)).body.state];
    const clean = await pdf(p);
    expect(await states()).toEqual(['current', 'current']);
    const marked = async () => {
      const now = await pdf(p);
      expect(now.subarray(0, 5).toString()).toBe('%PDF-');
      expect(now.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(3);
      return now.length !== clean.length;
    };
    expect(await marked()).toBe(false);
    // Outdated: the recipe has a newer version.
    expect((await post(`/labels/recipes/${recipe}/versions`, { ...breadRecipe(bread), finalWeightG: 1600 })).status).toBe(201);
    expect(await states()).toEqual(['outdated', 'outdated']);
    expect(await marked()).toBe(true);
    // Replaced by a newer release.
    const second = await release(label);
    expect(await states()).toEqual(['replaced', 'replaced']);
    expect(await marked()).toBe(true);
    // Withdrawn.
    const p2 = (await post(`/labels/releases/${second}/print`, { ...print, copies: 1 })).body.id;
    const before = (await pdf(p2)).length;
    expect((await post(`/labels/releases/${second}/withdraw`, { reason: 'Soja fehlte' })).status).toBe(200);
    expect((await get(`/labels/releases/${second}`)).body.state).toBe('withdrawn');
    expect((await pdf(p2)).length).toBeGreaterThan(before);
  });

  it('says when its date has passed', async () => {
    const { label } = await newLabel('Datum vorbei');
    const p = (await post(`/labels/releases/${await release(label)}/print`, print)).body.id;
    const before = (await pdf(p)).length;
    await ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update food_label_print set date_text = 'mindestens haltbar bis 31.03.2020' where id = ${p}`.execute(tx);
    });
    expect((await pdf(p)).length).toBeGreaterThan(before);
  });

  it('takes no claim and no unprintable character into place or lot', async () => {
    const { label } = await newLabel('Freitext beim Druck');
    const id = await release(label);
    const fields = async (b: object) => ((await post(`/labels/releases/${id}/print`, { ...print, ...b })).body.errors ?? []).map((e: { field: string }) => e.field);
    expect(await fields({ date: null, datePlace: 'glutenfrei, Deckel' })).toEqual(['datePlace']);
    expect(await fields({ lot: '寿司' })).toEqual(['lot']);
  });
});

describe('limits of a recipe', () => {
  it('refuses the same ingredient in two groups', async () => {
    const r = await post('/labels/recipes', { name: 'Zwei Gruppen', finalWeightG: 300, items: [{ ingredientVersionId: bread.hazelnuts, amountG: 200, quidGroup: 'Nüsse' }, { ingredientVersionId: bread.hazelnuts, amountG: 100, quidGroup: 'Kerne' }] });
    expect([r.status, r.body.errors?.[0].field]).toEqual([400, 'items.1.quidGroup']);
  });

  it('refuses more ingredient text than a label can carry', async () => {
    const items = [];
    for (let n = 0; n < 8; n++) {
      const sub = await post('/labels/ingredients', { name: `Mischung ${n}`, labelText: `Mischung ${n}`, kind: 'compound', subText: `Zucker ${n} `.repeat(160).trim(), source: { type: 'spec', note: 'Test', date: '2026-12-01' }, values: sheet([0, 0, 90, 90, 0, 0, 0]), allergens: answers({}) });
      expect(sub.status, JSON.stringify(sub.body)).toBe(201);
      items.push({ ingredientVersionId: sub.body.ingredient.current.id as string, amountG: 10 });
    }
    const all = await post('/labels/recipes', { name: 'Zu lang', finalWeightG: 80, items });
    expect([all.status, all.body.errors?.[0].field]).toEqual([400, 'items']);
    expect((await post('/labels/recipes/calculate', { finalWeightG: 80, items })).status).toBe(400);
    expect((await post('/labels/recipes', { name: 'Passt', finalWeightG: 60, items: items.slice(0, 6) })).status).toBe(201);
  });

  it('keeps the detail small however many versions there are, and pages through the rest', async () => {
    const { recipe } = await newLabel('Viele Fassungen');
    const size = async () => JSON.stringify((await get(`/labels/recipes/${recipe}`)).body).length;
    const first = await size();
    for (let n = 0; n < 24; n++) expect((await post(`/labels/recipes/${recipe}/versions`, { ...breadRecipe(bread), note: `Lauf ${n}` })).status).toBe(201);
    expect(await size()).toBeLessThan(first + 20 * 400);
    const d = (await get(`/labels/recipes/${recipe}`)).body;
    expect([d.current.version, d.current.items.length, d.versions.length]).toEqual([25, 6, 20]);
    const older = (await get(`/labels/recipes/${recipe}/versions?before=${d.versions.at(-1).version}`)).body;
    expect(older.map((v: { version: number }) => v.version)).toEqual([5, 4, 3, 2, 1]);
    expect((await get(`/labels/recipes/${recipe}/versions/1`)).body.items).toHaveLength(6);
    expect((await get(`/labels/recipes/${recipe}/versions/99`)).status).toBe(404);
  });
});
