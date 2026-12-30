import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { BREAD, BREAD_DRAFT, breadRecipe } from '../src/server/demo/labels.ts';
import type { LabelCheck } from '../src/shared/labels/label.ts';
import { client, enrollTotp, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

/**
 * Permission attack suite: every route of the API is called with the ids of records a user must not see or change.
 * No response may carry restricted values, and no other organisation may reach this one's records.
 */
// The scan makes thousands of requests: lift the per-minute limit for this app instance.
config.rateLimitPerMinute = 1_000_000;
const ctx = await testApp();
afterAll(() => ctx.close());

const SECRET = { lastName: 'Zzyzxperson', email: 'zzyzx@example.org', note: 'Notiz-Qwertz-intern', birthDate: '1977-07-17' };
/** A recipe amount that appears nowhere else. */
const RECIPE_AMOUNT = '1003.457';
let adminCookie: string;
let ids: string[] = [];
let personId: string;

beforeAll(async () => {
  await reset(ctx.db);
  adminCookie = (await setupOrganization(ctx.app)).cookie;
  const admin = client(ctx.app, { cookie: adminCookie });
  await admin.patch('/organization', { street: 'Platz 1', postalCode: '12345', city: 'Musterstadt' });
  const p = (await admin.post('/persons', { firstName: 'Olga', ...SECRET, phone: '0301234567' })).body;
  personId = p.id;
  const consent = (await admin.post(`/persons/${p.id}/consents`, { purpose: 'photos', source: 'paper' })).body;
  const task = (await admin.post('/tasks', { title: 'Rückruf', personId: p.id })).body;
  const folder = (await admin.post('/folders', { name: 'Akten' })).body;
  const file = (await ctx.app.inject({ method: 'POST', url: `/api/v1/files?personId=${p.id}`, headers: { cookie: adminCookie, 'content-type': 'application/octet-stream', 'x-file-name': 'akte.pdf' }, payload: 'akte' })).json();
  const view = (await admin.post('/person-views', { name: 'Ansicht', params: 'q=z' })).body;
  // Food labels: recipes are trade secrets, so their amounts are scanned for like a person's data.
  const versions: Record<string, string> = {};
  let ingredient = '';
  for (const [key, b] of Object.entries(BREAD)) {
    const i = (await admin.post('/labels/ingredients', b)).body.ingredient;
    versions[key] = i.current.id;
    ingredient = i.id;
  }
  const recipe = breadRecipe(versions as Parameters<typeof breadRecipe>[0]);
  recipe.items[0]!.amountG = Number(RECIPE_AMOUNT);
  const labelRecipe = (await admin.post('/labels/recipes', { name: 'Hausbrot', ...recipe })).body.recipe.id;
  const label = (await admin.post('/labels/labels', { recipeId: labelRecipe, draft: BREAD_DRAFT })).body.label.id;
  const seen = (await admin.get(`/labels/labels/${label}/checks`)).body as { checks: LabelCheck[]; contentHash: string };
  const released = (await ctx.app.inject({ method: 'POST', url: `/api/v1/labels/labels/${label}/release`, headers: { cookie: adminCookie, 'if-match': '*', 'idempotency-key': crypto.randomUUID() }, payload: { contentHash: seen.contentHash, confirmed: seen.checks.map((c) => c.key) } })).json();
  const release = released.label.currentRelease.id;
  const print = (await admin.post(`/labels/releases/${release}/print`, { date: null, datePlace: 'Deckel', lot: '1', copies: 1, layout: 'single' })).body.id;
  ids = [p.id, consent.id, task.id, folder.id, file.id, view.id, ingredient, labelRecipe, label, release, print].filter(Boolean);
  expect(ids).toHaveLength(11);
});

/** Every route of a method from the OpenAPI document, with path parameters filled in (lists also filtered by the person). */
function urls(method = 'get', idList = ids): string[] {
  const doc = ctx.app.swagger() as { paths: Record<string, Record<string, unknown>> };
  const out = new Set<string>();
  for (const [path, ops] of Object.entries(doc.paths)) {
    if (!ops[method] || !path.startsWith('/api/v1/')) continue;
    const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    if (!params.length) {
      out.add(path);
      if (method === 'get') out.add(`${path}?personId=${personId}&entityId=${personId}`);
      continue;
    }
    for (const id of idList) {
      out.add(path.replace(/\{(\w+)\}/g, (_, p: string) => (/date/i.test(p) ? '2026-01-15' : /year/i.test(p) ? '2026' : /slug|token|code|key/i.test(p) ? 'x' : id)));
    }
  }
  return [...out];
}

async function scan(cookie: string, forbidden: string[]) {
  const leaks: string[] = [];
  for (const url of urls()) {
    const res = await ctx.app.inject({ url, headers: { cookie } });
    expect(res.statusCode, url).not.toBe(429);
    for (const needle of forbidden) if (res.body.includes(needle)) leaks.push(`${url} → ${needle}`);
  }
  return leaks;
}

async function writes(cookie: string) {
  const accepted: string[] = [];
  for (const method of ['patch', 'put', 'delete', 'post'] as const) {
    for (const url of urls(method).filter((u) => /[0-9a-f]{8}-/.test(u))) {
      const res = await ctx.app.inject({ method: method.toUpperCase() as 'POST', url, headers: { cookie, 'idempotency-key': crypto.randomUUID() }, payload: {} });
      if (res.statusCode < 300) accepted.push(`${method.toUpperCase()} ${url} → ${res.statusCode}`);
    }
  }
  return accepted;
}

describe('permission attacks', () => {
  it('the reader role never sees the restricted note or birth date on any GET route', async () => {
    const reader = await userWithRole(ctx.app, adminCookie, 'Lesezugriff');
    expect(await scan(reader, [SECRET.note, SECRET.birthDate])).toEqual([]);
  });

  it('a role without person rights sees no person on any GET route and changes nothing', async () => {
    const admin = client(ctx.app, { cookie: adminCookie });
    await admin.post('/roles', { name: 'Nur Aufgaben', permissions: { persons: 'none', documents: 'read' } });
    const helper = await userWithRole(ctx.app, adminCookie, 'Nur Aufgaben', 'helfer@example.org');
    expect(await scan(helper, [...Object.values(SECRET), RECIPE_AMOUNT])).toEqual([]);
    expect(await writes(helper)).toEqual([]);
  });

  it('the scanner itself works: an admin does see the data', async () => {
    const leaks = await scan(adminCookie, [SECRET.lastName, SECRET.note, RECIPE_AMOUNT]);
    console.log(`scanned ${urls().length} URLs; admin sees ${leaks.length} hits`);
    expect(leaks.some((l) => l.includes(SECRET.note))).toBe(true);
    expect(leaks.some((l) => l.includes(RECIPE_AMOUNT))).toBe(true);
  });

  it('an admin of another organisation on the same installation sees and changes nothing of this one', async () => {
    const { createOrganization } = await import('../src/server/routes/auth.ts');
    const { hashPassword } = await import('../src/server/auth/password.ts');
    await ctx.db.transaction().execute((tx) => hashPassword('ein-sehr-langes-passwort').then((passwordHash) => createOrganization(tx, { name: 'Andere Organisation', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremd Admin', passwordHash } })));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    expect(login.statusCode, login.body).toBe(200);
    const other = String(login.headers['set-cookie']).split(';')[0]!;
    // With a fresh second factor, so critical routes run up to their organisation filter instead of stopping at step-up.
    await enrollTotp(ctx.app, other);
    // The sign-in branding is public and follows the host, not the session: it names the host's organisation to anyone.
    const leaks = (await scan(other, [...Object.values(SECRET), RECIPE_AMOUNT, 'Musterorganisation Lindenhof'])).filter((l) => !l.startsWith('/api/v1/public/branding'));
    expect(leaks).toEqual([]);
    expect(await writes(other)).toEqual([]);
    // Routes that take the first organisation's ids in the body.
    const body = (url: string, payload: object) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie: other, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, payload });
    expect((await body('/tasks', { title: 'x', personId })).statusCode).toBe(404);
    expect((await body('/letters', { personIds: [personId], subject: 'x', body: 'y' })).statusCode).toBeGreaterThanOrEqual(400);
    const r = await body('/messages/recipients', { filter: { mode: 'persons', personIds: [personId] } });
    expect(r.json().recipients).toEqual([]);
  });
});
