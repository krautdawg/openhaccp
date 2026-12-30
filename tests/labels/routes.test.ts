import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/server/auth/password.ts';
import { answers, BAR, barRecipe, BAR_DRAFT, BREAD, breadRecipe, BREAD_DRAFT, CHOCOLATE_WITH_MILK } from '../../src/server/demo/labels.ts';
import { createOrganization } from '../../src/server/routes/auth.ts';
import { purgeTenant } from '../../src/server/tenantPurge.ts';
import type { LabelCheck } from '../../src/shared/labels/label.ts';
import { haccpOrg } from '../haccp/fixtures.ts';
import { client, enrollTotp, reset, testApp } from '../helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const HASH = '0'.repeat(64);
const NONE = '01a00000-0000-7000-8000-000000000000';
/** An amount that appears nowhere else: it must not reach audit rows or webhooks. */
const SECRET_G = 417.731;
let k: Awaited<ReturnType<typeof haccpOrg>>;
let bread: Record<keyof typeof BREAD, string>;
let breadId: Record<keyof typeof BREAD, string>;
let recipe: string;
let label: string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = { status: number; body: any; headers: Record<string, unknown> };
/** A request with explicit headers; `ifMatch` null sends none. */
async function send(who: 'owner' | 'lead' | 'staff' | 'station' | 'reader', method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, ifMatch: string | null = '*', key: string = randomUUID()): Promise<Res> {
  const res = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: k.cookies[who], ...(ifMatch ? { 'if-match': ifMatch } : {}), ...(method === 'POST' ? { 'idempotency-key': key } : {}) }, ...(method === 'GET' ? {} : { payload: (body ?? {}) as object }) });
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.rawPayload, headers: res.headers };
}
const get = (url: string) => send('owner', 'GET', url);
const post = (url: string, body?: unknown, ifMatch: string | null = '*') => send('owner', 'POST', url, body, ifMatch);
async function addAll<T extends Record<string, unknown>>(of: T) {
  const versions: Record<string, string> = {};
  const ids: Record<string, string> = {};
  for (const [key, b] of Object.entries(of)) {
    const r = await post('/labels/ingredients', b);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    versions[key] = r.body.ingredient.current.id;
    ids[key] = r.body.ingredient.id;
  }
  return [versions, ids] as [Record<keyof T, string>, Record<keyof T, string>];
}
/** What the person has in front of them: the hash of the content and a tick on every hint. */
const seen = async (id: string) => {
  const { checks, contentHash } = (await get(`/labels/labels/${id}/checks`)).body as { checks: LabelCheck[]; contentHash: string };
  return { contentHash, confirmed: checks.filter((c) => c.severity === 'confirm').map((c) => c.key) };
};
async function release(id: string) {
  const r = await post(`/labels/labels/${id}/release`, await seen(id));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.label.currentRelease.id as string;
}
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const print = { date: day(30), lot: '4711', copies: 2, layout: 'single' };

beforeAll(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
  await ctx.db.updateTable('organization').set({ street: 'Musterstraße 1', postal_code: '12345', city: 'Musterstadt' }).execute();
  await k.as('owner').post('/webhooks', { url: 'https://example.org/hook', topics: ['food_label'] });
  [bread, breadId] = await addAll(BREAD);
  const r = await post('/labels/recipes', { name: 'Haselnussbrot', ...breadRecipe(bread) });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  recipe = r.body.recipe.id;
  const l = await post('/labels/labels', { recipeId: recipe, draft: BREAD_DRAFT });
  expect(l.status, JSON.stringify(l.body)).toBe(201);
  label = l.body.label.id;
});

describe('from ingredient to print', () => {
  it('calculates example A over the API', async () => {
    const r = await get(`/labels/recipes/${recipe}`);
    expect(r.body.nutrition.energy).toBe('1501 kJ / 358 kcal');
    const c = await post('/labels/recipes/calculate', breadRecipe(bread));
    expect(c.status).toBe(200);
    expect(c.body.nutrition).toEqual(r.body.nutrition);
    expect((await get('/labels/bls?q=Dinkelmehl')).body.attribution).toContain('Max Rubner-Institut');
  });

  it('releases only after each hint was confirmed, then prints and reprints', async () => {
    const open = await post(`/labels/labels/${label}/release`, { ...(await seen(label)), confirmed: [] });
    expect(open.status).toBe(409);
    expect(open.body.type).toContain('hints-open');
    expect(open.body.checks.length).toBeGreaterThan(0);
    const id = await release(label);
    expect((await get(`/labels/labels/${label}`)).body.label.status).toBe('released');

    const d = (await get(`/labels/releases/${id}`)).body;
    expect(d.printable).toBe(true);
    expect(d.snapshot.content.ingredients).toContain('[[Haselnüsse]] (18 %)');
    const shop = (await get(`/labels/releases/${id}/shop-text`)).body;
    expect(shop.text).toContain('HASELNÜSSE');

    const p = await post(`/labels/releases/${id}/print`, print);
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    for (const url of [`/labels/prints/${p.body.id}.pdf`, `/labels/releases/${id}/calculation.pdf`, `/labels/labels/${label}/preview.pdf`]) {
      const pdf = await get(url);
      expect(pdf.status, url).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });

  it('records a repeated print request once', async () => {
    const id = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
    const key = randomUUID();
    const count = async () => (await get(`/labels/releases/${id}`)).body.prints.length;
    const before = await count();
    const a = await send('owner', 'POST', `/labels/releases/${id}/print`, print, null, key);
    const b = await send('owner', 'POST', `/labels/releases/${id}/print`, print, null, key);
    expect([a.status, b.status, b.body.id]).toEqual([201, 201, a.body.id]);
    expect(await count()).toBe(before + 1);
  });

  it('checks date, place, lot and copies of a print', async () => {
    const id = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
    const fields = async (b: object) => ((await post(`/labels/releases/${id}/print`, { ...print, ...b })).body.errors ?? []).map((e: { field: string }) => e.field);
    expect(await fields({ date: day(-2) })).toEqual(['date']);
    expect((await fields({ date: null, lot: undefined })).sort()).toEqual(['datePlace', 'lot']);
    expect(await fields({ copies: 0 })).toEqual(['copies']);
    expect(await fields({ copies: 1001 })).toEqual(['copies']);
    const stamped = await post(`/labels/releases/${id}/print`, { ...print, date: null, datePlace: 'Deckel' });
    expect(stamped.body.dateText).toBe('mindestens haltbar bis siehe Deckel');
  });

  it('shows the messages in English when asked, the label stays German', async () => {
    const res = await ctx.app.inject({ url: `/api/v1/labels/labels/${label}/checks`, headers: { cookie: `${k.cookies.owner}; ui_lang=en` } });
    const b = res.json();
    expect(b.content.ingredients).toMatch(/^Zutaten: /);
    expect(b.checks.find((c: LabelCheck) => c.code === 'quid').message).not.toMatch(/Mengenangabe/);
  });
});

describe('versions and status', () => {
  it('example B: a new version of an ingredient makes the released label outdated until it is refreshed', async () => {
    const [v, ids] = await addAll(BAR);
    const r = await post('/labels/recipes', { name: 'Walnuss-Dinkel-Riegel', ...barRecipe({ ...v, water: bread.water }) });
    const l = (await post('/labels/labels', { recipeId: r.body.recipe.id, draft: BAR_DRAFT })).body.label.id;
    const checks = (await get(`/labels/labels/${l}/checks`)).body.checks as LabelCheck[];
    expect(checks.filter((c) => c.code === 'secondary-missing').map((c) => c.message).join()).toMatch(/Brauner Zucker.*mehrwertige Alkohole[\s\S]*Rapsöl.*organische Säuren/);
    const first = await release(l);
    const before = await get(`/labels/releases/${first}`);

    const { name: _, ...version } = CHOCOLATE_WITH_MILK;
    const nv = await post(`/labels/ingredients/${ids.chocolate}/versions`, version);
    expect(nv.status, JSON.stringify(nv.body)).toBe(201);
    expect(nv.body.usedIn).toEqual([expect.objectContaining({ id: r.body.recipe.id, outdated: true })]);
    expect((await get(`/labels/labels/${l}`)).body.label.status).toBe('outdated');
    expect((await get('/overview/counts')).body.outdatedLabels).toBe(1);
    expect((await post(`/labels/releases/${first}/print`, print)).body.type).toContain('not-printable');
    const blocked = await post(`/labels/labels/${l}/release`, await seen(l));
    expect(blocked.body.type).toContain('release-blocked');
    // The frozen release did not move.
    expect((await get(`/labels/releases/${first}`)).body.snapshot).toEqual(before.body.snapshot);

    expect((await post(`/labels/recipes/${r.body.recipe.id}/refresh`)).status).toBe(201);
    expect((await post(`/labels/recipes/${r.body.recipe.id}/refresh`)).body.type).toContain('nothing-to-refresh');
    const second = await release(l);
    const now = await get(`/labels/releases/${second}`);
    expect(now.body.release.number).toBe(2);
    expect(now.body.snapshot.content.ingredients).toContain('[[Milch]]pulver');
    expect((await post(`/labels/releases/${first}/withdraw`, { reason: 'x' })).body.type).toContain('not-current');
  });

  it('marks a changed draft, keeps the release printable, and stops after a withdrawal', async () => {
    const id = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
    expect((await send('owner', 'PATCH', `/labels/labels/${label}`, { storage: 'Kühl lagern.' })).body.label.status).toBe('changed');
    expect((await post(`/labels/releases/${id}/print`, print)).status).toBe(201);
    expect((await get(`/labels/releases/${id}`)).body.snapshot.content.storage).toBe(BREAD_DRAFT.storage);
    expect((await post(`/labels/releases/${id}/withdraw`, { reason: '' })).status).toBe(400);
    const w = await post(`/labels/releases/${id}/withdraw`, { reason: 'Allergen vergessen' });
    expect(w.body.release.withdrawal.reason).toBe('Allergen vergessen');
    expect((await get(`/labels/labels/${label}`)).body.label.status).toBe('withdrawn');
    expect((await post(`/labels/releases/${id}/print`, print)).body.type).toContain('not-printable');
    expect((await post(`/labels/releases/${id}/withdraw`, { reason: 'x' })).body.type).toContain('withdrawn');
    const again = await release(label);
    expect((await get(`/labels/releases/${again}`)).body.printable).toBe(true);
  });

  it('gives a hint, not „outdated“, for a release made with older rules', async () => {
    const id = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
    await ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update food_label_release set snapshot = snapshot || '{"rulesVersion":"2020-01-01","blsVersion":"3.0"}'::jsonb where id = ${id}`.execute(tx);
    });
    const d = (await get(`/labels/labels/${label}`)).body;
    expect([d.newerRules, d.newerBls, d.label.status]).toEqual([true, true, 'released']);
  });

  it('refuses to change or delete versions, releases and prints', async () => {
    for (const t of ['label_ingredient_version', 'label_recipe_version', 'label_recipe_item', 'food_label_release', 'food_label_print', 'food_label_withdrawal']) {
      await expect(sql`update ${sql.table(t)} set organization_id = organization_id`.execute(ctx.db), t).rejects.toThrow();
      await expect(sql`delete from ${sql.table(t)}`.execute(ctx.db), t).rejects.toThrow();
    }
  });

  it('archives only what nothing uses any more', async () => {
    expect((await post(`/labels/ingredients/${breadId.flour}/archive`)).body).toMatchObject({ usedIn: [{ id: recipe }] });
    expect((await post(`/labels/recipes/${recipe}/archive`)).body.type).toContain('in-use');
    const r = (await post('/labels/recipes', { name: 'Probe', ...breadRecipe(bread) })).body.recipe.id;
    const l = (await post('/labels/labels', { recipeId: r })).body.label.id;
    expect((await post(`/labels/labels/${l}/archive`)).status).toBe(200);
    expect((await send('owner', 'PATCH', `/labels/labels/${l}`, { usage: 'x' })).body.type).toContain('archived');
    expect((await post(`/labels/recipes/${r}/archive`)).status).toBe(200);
    expect((await post('/labels/labels', { recipeId: r })).body.type).toContain('archived');
    expect((await get('/labels/recipes?archived=true')).body.map((x: { id: string }) => x.id)).toEqual([r]);
  });

  it('refuses input that cannot be stored', async () => {
    expect((await post('/labels/ingredients', { ...BREAD.flour, allergens: { ...BREAD.flour.allergens, milk: undefined } })).body.errors[0].field).toBe('allergens.milk');
    expect((await post('/labels/ingredients', { ...BREAD.flour, source: { type: 'bls', code: 'ZZZ' } })).status).toBe(400);
    expect((await post('/labels/recipes', { name: 'x', ...breadRecipe({ ...bread, flour: NONE }) })).status).toBe(400);
    expect((await post('/labels/recipes', { name: 'x', finalWeightG: 0, items: [] })).status).toBe(400);
  });
});

describe('concurrency', () => {
  it('wants the current version on every write of an existing row', async () => {
    const { name: _, ...flour } = BREAD.flour;
    const writes: ['POST' | 'PATCH', string, unknown][] = [
      ['POST', `/labels/ingredients/${breadId.flour}/versions`, flour], ['POST', `/labels/ingredients/${breadId.flour}/archive`, {}],
      ['PATCH', `/labels/recipes/${recipe}`, { name: 'Neu' }], ['POST', `/labels/recipes/${recipe}/versions`, breadRecipe(bread)], ['POST', `/labels/recipes/${recipe}/refresh`, {}], ['POST', `/labels/recipes/${recipe}/archive`, {}],
      ['PATCH', `/labels/labels/${label}`, { usage: 'x' }], ['POST', `/labels/labels/${label}/release`, { contentHash: HASH }], ['POST', `/labels/labels/${label}/archive`, {}],
    ];
    for (const [method, url, body] of writes) {
      expect((await send('owner', method, url, body, null)).status, url).toBe(428);
      expect((await send('owner', method, url, body, '"1"')).status, url).toBe(412);
    }
    const etag = String((await get(`/labels/labels/${label}`)).headers.etag);
    expect((await send('owner', 'PATCH', `/labels/labels/${label}`, { usage: 'Aufbacken' }, etag)).status).toBe(200);
    expect((await send('owner', 'PATCH', `/labels/labels/${label}`, { usage: 'Toasten' }, etag)).status).toBe(412);
  });
});

/** Every route with ids of this organisation, and the status a role that may use it gets. */
const routes = async (): Promise<['GET' | 'POST' | 'PATCH', string, unknown, 'read' | 'write'][]> => {
  const rel = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
  const pr = (await get(`/labels/releases/${rel}`)).body.prints[0]?.id ?? (await post(`/labels/releases/${rel}/print`, print)).body.id;
  const { name: _, ...flour } = BREAD.flour;
  const g = breadId.flour;
  return [
    ['GET', `/labels/ingredients/${g}`, null, 'read'], ['POST', `/labels/ingredients/${g}/versions`, flour, 'write'], ['POST', `/labels/ingredients/${g}/archive`, {}, 'write'],
    ['GET', `/labels/recipes/${recipe}`, null, 'read'], ['GET', `/labels/recipes/${recipe}/versions`, null, 'read'], ['GET', `/labels/recipes/${recipe}/versions/1`, null, 'read'], ['PATCH', `/labels/recipes/${recipe}`, { name: 'X' }, 'write'], ['POST', `/labels/recipes/${recipe}/versions`, breadRecipe(bread), 'write'], ['POST', `/labels/recipes/${recipe}/refresh`, {}, 'write'], ['POST', `/labels/recipes/${recipe}/archive`, {}, 'write'],
    ['GET', `/labels/labels/${label}`, null, 'read'], ['PATCH', `/labels/labels/${label}`, { usage: 'X' }, 'write'], ['GET', `/labels/labels/${label}/checks`, null, 'read'], ['GET', `/labels/labels/${label}/preview.pdf`, null, 'read'], ['POST', `/labels/labels/${label}/release`, { contentHash: HASH }, 'write'], ['POST', `/labels/labels/${label}/archive`, {}, 'write'],
    ['GET', `/labels/releases/${rel}`, null, 'read'], ['GET', `/labels/releases/${rel}/shop-text`, null, 'read'], ['GET', `/labels/releases/${rel}/calculation.pdf`, null, 'read'], ['POST', `/labels/releases/${rel}/print`, print, 'write'], ['POST', `/labels/releases/${rel}/withdraw`, { reason: 'x' }, 'write'],
    ['GET', `/labels/prints/${pr}.pdf`, null, 'read'],
  ];
};

describe('rights', () => {
  it('opens each route to the roles that hold it', async () => {
    const all = [...await routes(), ['GET', '/labels/bls?q=Mehl', null, 'read'], ['GET', '/labels/ingredients', null, 'read'], ['GET', '/labels/recipes', null, 'read'], ['GET', '/labels/labels', null, 'read'],
      ['POST', '/labels/ingredients', BREAD.flour, 'write'], ['POST', '/labels/recipes', { name: 'x', ...breadRecipe(bread) }, 'write'], ['POST', '/labels/recipes/calculate', breadRecipe(bread), 'read'], ['POST', '/labels/labels', { recipeId: recipe }, 'write']] as Awaited<ReturnType<typeof routes>>;
    // No route of the module is missing here.
    const documented = Object.entries((ctx.app.swagger() as { paths: Record<string, object> }).paths).filter(([p]) => p.includes('/labels/')).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
    expect(all).toHaveLength(documented.length);
    const may = { owner: 2, lead: 2, reader: 1, staff: 0, station: 0 };
    for (const [role, l] of Object.entries(may)) for (const [method, url, body, need] of all) {
      // A stale version keeps the allowed writes from changing anything.
      const res = await send(role as 'staff', method, url.replace(/[0-9a-f-]{36}/, NONE), body, '"1"');
      expect(res.status === 403, `${role} ${method} ${url}: ${res.status}`).toBe((need === 'read' ? 1 : 2) > l);
    }
  });

  it('keeps release, print, withdrawal and ingredients with a person', async () => {
    const t = await k.as('owner').post('/personal-tokens', { name: 'Claude', access: 'write' });
    const agent = client(ctx.app, { token: t.body.token });
    const rel = (await get(`/labels/labels/${label}`)).body.label.currentRelease.id;
    const { name: _, ...flour } = BREAD.flour;
    for (const [url, body] of [['/labels/ingredients', BREAD.flour], [`/labels/ingredients/${breadId.flour}/versions`, flour], [`/labels/labels/${label}/release`, { contentHash: HASH }], [`/labels/releases/${rel}/print`, print], [`/labels/releases/${rel}/withdraw`, { reason: 'x' }]] as const) {
      const r = await agent.post(url, body);
      expect([url, r.status]).toEqual([url, 403]);
      expect(r.body.type).toContain('person-required');
    }
    expect((await agent.post('/labels/recipes', { name: 'Vom Agenten', ...breadRecipe(bread) })).status).toBe(201);
    expect((await agent.post('/labels/recipes/calculate', breadRecipe(bread))).status).toBe(200);
  });

  it('shows another organisation nothing and takes none of its ids', async () => {
    const passwordHash = await hashPassword('ein-sehr-langes-passwort');
    await ctx.db.transaction().execute((tx) => createOrganization(tx, { name: 'Andere Organisation', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremd Admin', passwordHash } }));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    await enrollTotp(ctx.app, cookie);
    const call = async (method: string, url: string, body: unknown) => (await ctx.app.inject({ method: method as 'POST', url: `/api/v1${url}`, headers: { cookie, 'if-match': '*', 'idempotency-key': randomUUID() }, ...(method === 'GET' ? {} : { payload: body as object }) }));
    for (const [method, url, body] of await routes()) expect([method, url, (await call(method, url, body)).statusCode]).toEqual([method, url, 404]);
    for (const url of ['/labels/ingredients', '/labels/recipes', '/labels/labels']) expect((await call('GET', url, null)).json()).toEqual([]);
    expect((await call('POST', '/labels/recipes', { name: 'x', ...breadRecipe(bread) })).statusCode).toBe(400);
    expect((await call('POST', '/labels/recipes/calculate', breadRecipe(bread))).statusCode).toBe(400);
    expect((await call('POST', '/labels/labels', { recipeId: recipe })).statusCode).toBe(400);
  });
});

describe('trade secrets', () => {
  it('writes recipe amounts neither into audit rows nor into webhooks', async () => {
    const b = breadRecipe(bread);
    b.items[0]!.amountG = SECRET_G;
    b.finalWeightG = 1038.417;
    const r = await post('/labels/recipes', { name: 'Geheim', ...b });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.recipe.id;
    expect((await post(`/labels/recipes/${id}/versions`, b)).status).toBe(201);
    expect((await send('owner', 'PATCH', `/labels/recipes/${id}`, { name: 'Geheim 2' })).status).toBe(200);
    const l = (await post('/labels/labels', { recipeId: id, draft: BREAD_DRAFT })).body.label.id;
    const rel = await release(l);
    await post(`/labels/releases/${rel}/print`, print);
    const audit = JSON.stringify(await sql`select * from audit_event`.execute(ctx.db));
    const hooks = await sql`select * from webhook_delivery`.execute(ctx.db);
    expect(audit).toContain('food_label.released');
    expect(hooks.rows.length).toBeGreaterThan(0);
    for (const s of [audit, JSON.stringify(hooks.rows)]) for (const n of [String(SECRET_G), '417,731', '1038.417', '1038,417']) expect(s).not.toContain(n);
  });

  it('leaves nothing behind when the organisation is deleted', async () => {
    await purgeTenant(ctx.db, k.org);
    for (const t of ['label_ingredient', 'label_ingredient_version', 'label_recipe', 'label_recipe_version', 'label_recipe_item', 'food_label', 'food_label_release', 'food_label_print', 'food_label_withdrawal']) {
      expect((await sql`select 1 from ${sql.table(t)} where organization_id = ${k.org}`.execute(ctx.db)).rows, t).toEqual([]);
    }
  });
});

// `answers` with every group set to „nein“ is a complete answer.
it('has fourteen allergen answers', () => expect(Object.keys(answers({}))).toHaveLength(14));
