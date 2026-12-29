import { createHash } from 'node:crypto';
import { sql, type SqlBool } from 'kysely';
import type { z } from 'zod';
import { ALLERGENS } from '../../shared/haccp/labels.ts';
import { BLS_VERSION, NUTRIENTS, type IngredientData, type ingredientVersionCreate, type LabelIngredientDetail } from '../../shared/labels/ingredient.ts';
import { calculate, groupConflicts, printNutrition, RULES_VERSION } from '../../shared/labels/calc.ts';
import { NO_OPEN_POINTS, runChecks } from '../../shared/labels/checks.ts';
import { buildContent, dateLine, labelDraft, lotLine, type FoodLabelDetail, type LabelCheck, type LabelSnapshot, type LabelStatus, type ReleaseState } from '../../shared/labels/label.ts';
import { VERSION_PAGE, type LabelRecipeDetail, type RecipeItem, type recipeVersionCreate } from '../../shared/labels/recipe.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { canonicalJson } from '../haccp/canonical.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { layoutLabel, noGlyph } from '../pdf/label.ts';
import type { Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { blsFoods } from './bls.ts';

/** Reads and rules of food labels shared by the routes, the demo and the counters. Every query names the organisation. */

const NONE = '00000000-0000-0000-0000-000000000000';
const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
const like = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`;
interface Filter { id?: string; archived?: boolean; q?: string }

/** The stored form of an ingredient version: BLS values come from the server's own file, never from the client. */
export function ingredientDataOf(b: z.output<typeof ingredientVersionCreate>): IngredientData {
  const food = b.source.type === 'bls' ? blsFoods().get(b.source.code) : undefined;
  if (b.source.type === 'bls' && !food) throw invalid('source.code', 'Diesen BLS-Code gibt es nicht.');
  const values = Object.fromEntries(NUTRIENTS.map((k) => {
    const own = b.values[k];
    if (!food) return [k, own ?? { state: 'missing' }];
    return [k, own ? { ...own, blsValue: food.values[k] } : food.values[k]];
  })) as IngredientData['values'];
  return {
    labelText: b.labelText, kind: b.kind, values,
    ...(b.subText ? { subText: b.subText } : {}),
    ...(b.additiveClass ? { additiveClass: b.additiveClass } : {}),
    source: food ? { type: 'bls', code: food.code, blsVersion: BLS_VERSION, name: food.name, energyKj: food.energyKj } : (b.source as Extract<IngredientData['source'], { type: 'spec' }>),
    ...(b.exceptions?.length ? { exceptions: b.exceptions } : {}),
    allergens: Object.fromEntries(ALLERGENS.map((k) => [k, b.allergens[k].contains ? { contains: true, ...(b.allergens[k].names?.length ? { names: b.allergens[k].names } : {}) } : { contains: false }])) as IngredientData['allergens'],
  };
}

export async function loadIngredients(conn: Db, org: string, f: Filter): Promise<LabelIngredientDetail[]> {
  let q = conn.selectFrom('label_ingredient as g').leftJoin('supplier as s', 's.id', 'g.supplier_id').selectAll('g').select('s.name as supplier_name').where('g.organization_id', '=', org);
  q = f.id ? q.where('g.id', '=', f.id) : q.where('g.archived_at', f.archived ? 'is not' : 'is', null);
  if (f.q) q = q.where('g.name', 'ilike', like(f.q));
  const rows = await q.orderBy('g.name').limit(1000).execute();
  // The list only needs the current versions.
  let v = conn.selectFrom('label_ingredient_version as v').innerJoin('label_ingredient as g', 'g.id', 'v.ingredient_id').selectAll('v').where('v.organization_id', '=', org).where('v.ingredient_id', 'in', rows.length ? rows.map((r) => r.id) : [NONE]);
  if (!f.id) v = v.whereRef('v.version', '=', 'g.current_version');
  const versions = await v.orderBy('v.version', 'desc').execute();
  const usedIn = f.id ? await recipesUsing(conn, org, f.id) : [];
  return rows.map((r) => {
    const own = versions.filter((x) => x.ingredient_id === r.id).map((x) => ({ id: x.id, version: x.version, data: x.data, confirmedName: x.confirmed_name, createdAt: x.created_at.toISOString() }));
    return {
      ingredient: { id: r.id, name: r.name, supplierId: r.supplier_id, supplierName: r.supplier_name, current: own[0]!, archivedAt: r.archived_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString(), etag: versionOf(r.updated_at) },
      versions: own,
      usedIn,
    };
  });
}

/** Recipes in use whose current version contains any version of the ingredient. */
export const recipesUsing = (conn: Db, org: string, ingredientId: string) =>
  conn.selectFrom('label_recipe as r')
    .innerJoin('label_recipe_version as rv', (j) => j.onRef('rv.recipe_id', '=', 'r.id').onRef('rv.version', '=', 'r.current_version'))
    .innerJoin('label_recipe_item as i', 'i.recipe_version_id', 'rv.id')
    .innerJoin('label_ingredient_version as v', 'v.id', 'i.ingredient_version_id')
    .innerJoin('label_ingredient as g', 'g.id', 'v.ingredient_id')
    .select(['r.id', 'r.name', sql<boolean>`bool_or(v.version <> g.current_version)`.as('outdated')])
    .where('r.organization_id', '=', org).where('r.archived_at', 'is', null).where('g.id', '=', ingredientId)
    .groupBy(['r.id', 'r.name']).orderBy('r.name').execute();

export async function loadItems(conn: Db, org: string, recipeVersionIds: string[]): Promise<Map<string, RecipeItem[]>> {
  const rows = await conn.selectFrom('label_recipe_item as i')
    .innerJoin('label_ingredient_version as v', 'v.id', 'i.ingredient_version_id')
    .innerJoin('label_ingredient as g', 'g.id', 'v.ingredient_id')
    .select(['i.recipe_version_id', 'i.ingredient_version_id', 'i.amount_g', 'i.remaining_g', 'i.quid', 'i.quid_group', 'i.fruit', 'v.version', 'v.data', 'g.id as ingredient_id', 'g.name', 'g.current_version'])
    .where('i.organization_id', '=', org).where('i.recipe_version_id', 'in', recipeVersionIds.length ? recipeVersionIds : [NONE])
    .orderBy('i.position').execute();
  const out = new Map<string, RecipeItem[]>(recipeVersionIds.map((id) => [id, []]));
  for (const r of rows) out.get(r.recipe_version_id)!.push({ ingredientId: r.ingredient_id, ingredientVersionId: r.ingredient_version_id, ingredientName: r.name, ingredientVersion: r.version, outdated: r.version !== r.current_version, data: r.data, amountG: r.amount_g, remainingG: r.remaining_g, quid: r.quid, quidGroup: r.quid_group, fruit: r.fruit });
  return out;
}

export const calcItems = (items: RecipeItem[]) => items.map((i) => ({ ...i, name: i.ingredientName }));

/** Recipe rows in the database whose ingredient has a newer version. */
const staleItem = (recipeVersion: string) => sql<SqlBool>`exists (select 1 from label_recipe_item i join label_ingredient_version v on v.id = i.ingredient_version_id join label_ingredient g on g.id = v.ingredient_id where i.recipe_version_id = ${sql.ref(recipeVersion)} and v.version <> g.current_version)`;

export async function loadRecipes(conn: Db, org: string, f: Filter) {
  let q = conn.selectFrom('label_recipe as r')
    .innerJoin('label_recipe_version as rv', (j) => j.onRef('rv.recipe_id', '=', 'r.id').onRef('rv.version', '=', 'r.current_version'))
    .leftJoin('dish as d', 'd.id', 'r.dish_id')
    .selectAll('r').select(['rv.id as version_id', 'rv.final_weight_g', 'd.name as dish_name', staleItem('rv.id').as('outdated')])
    .where('r.organization_id', '=', org);
  q = f.id ? q.where('r.id', '=', f.id) : q.where('r.archived_at', f.archived ? 'is not' : 'is', null);
  if (f.q) q = q.where('r.name', 'ilike', like(f.q));
  const rows = await q.orderBy('r.name').limit(1000).execute();
  return rows.map((r) => ({
    versionId: r.version_id,
    recipe: { id: r.id, name: r.name, dishId: r.dish_id, dishName: r.dish_name, currentVersion: r.current_version, finalWeightG: r.final_weight_g, outdated: !!r.outdated, archivedAt: r.archived_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString(), etag: versionOf(r.updated_at) },
  }));
}

/** Labels in use that belong to the recipe. */
export const labelsUsing = async (conn: Db, org: string, recipeId: string) =>
  (await conn.selectFrom('food_label').select(['id', 'draft']).where('organization_id', '=', org).where('recipe_id', '=', recipeId).where('archived_at', 'is', null).orderBy('created_at').execute()).map((l) => ({ id: l.id, productName: l.draft.productName }));

const versionRows = (conn: Db, org: string, recipeId: string) =>
  conn.selectFrom('label_recipe_version as v').leftJoin('app_user as u', 'u.id', 'v.created_by').selectAll('v').select('u.name as creator').where('v.organization_id', '=', org).where('v.recipe_id', '=', recipeId);
const versionOut = (v: Awaited<ReturnType<ReturnType<typeof versionRows>['execute']>>[number]) => ({ id: v.id, version: v.version, finalWeightG: v.final_weight_g, wasteG: v.waste_g, note: v.note, createdBy: v.creator, createdAt: v.created_at.toISOString() });

/** One page of versions without their rows, newest first. */
export async function recipeVersions(conn: Db, org: string, recipeId: string, before?: number) {
  let q = versionRows(conn, org, recipeId);
  if (before !== undefined) q = q.where('v.version', '<', before);
  return (await q.orderBy('v.version', 'desc').limit(VERSION_PAGE).execute()).map(versionOut);
}
/** One version with its rows and their ingredients. */
export async function recipeVersion(conn: Db, org: string, recipeId: string, version: number) {
  const v = await versionRows(conn, org, recipeId).where('v.version', '=', version).executeTakeFirst();
  if (!v) throw notFound('Fassung');
  return { ...versionOut(v), items: (await loadItems(conn, org, [v.id])).get(v.id)! };
}

export async function recipeDetail(conn: Db, org: string, id: string): Promise<LabelRecipeDetail> {
  const r = (await loadRecipes(conn, org, { id }))[0];
  if (!r) throw notFound('Rezept');
  const current = await recipeVersion(conn, org, id, r.recipe.currentVersion);
  const calculation = calculate(calcItems(current.items), current.finalWeightG, current.wasteG);
  return { recipe: r.recipe, current, versions: await recipeVersions(conn, org, id), calculation, nutrition: printNutrition(calculation, true), usedIn: await labelsUsing(conn, org, id) };
}

const MAX_LIST_TEXT = 10_000;
type RecipeBody = z.output<typeof recipeVersionCreate>;
/** The rows of a recipe body with their ingredients; refuses foreign, archived and incomplete ones. Locks the ingredients. */
export async function resolveItems(tx: Db, org: string, b: Pick<RecipeBody, 'items'>, lock = true): Promise<RecipeItem[]> {
  let q = tx.selectFrom('label_ingredient as g').innerJoin('label_ingredient_version as v', 'v.ingredient_id', 'g.id')
    .select(['g.id', 'g.name', 'g.current_version', 'g.archived_at', 'v.id as version_id', 'v.version', 'v.data'])
    .where('g.organization_id', '=', org).where('v.id', 'in', b.items.map((i) => i.ingredientVersionId)).orderBy('g.id');
  if (lock) q = q.forShare('g');
  const found = new Map((await q.execute()).map((r) => [r.version_id, r]));
  const items = b.items.map((i, n) => {
    const r = found.get(i.ingredientVersionId);
    if (!r) throw invalid(`items.${n}.ingredientVersionId`, 'Diese Zutat gibt es nicht.');
    const name = r.name;
    if (r.archived_at) throw invalid(`items.${n}.ingredientVersionId`, `Die Zutat „${name}“ ist archiviert.`);
    if (r.data.kind === 'volatile' && i.remainingG == null) throw invalid(`items.${n}.remainingG`, `„${name}“ verdunstet. Gib an, wie viel im fertigen Produkt übrig bleibt.`);
    if (r.data.kind !== 'volatile' && i.remainingG != null) throw invalid(`items.${n}.remainingG`, `„${name}“ ist nicht als flüchtig angelegt. Eine Restmenge gibt es nur dort.`);
    return { ingredientId: r.id, ingredientVersionId: r.version_id, ingredientName: r.name, ingredientVersion: r.version, outdated: r.version !== r.current_version, data: r.data, amountG: i.amountG, remainingG: i.remainingG ?? null, quid: i.quid, quidGroup: i.quidGroup ?? null, fruit: i.fruit };
  });
  const [twice] = groupConflicts(items);
  if (twice !== undefined) throw invalid(`items.${twice}.quidGroup`, 'Dieselbe Zutat steht schon in einer anderen gemeinsamen Mengenangabe. Gib allen ihren Zeilen dieselbe.');
  // The ingredient list of a label; a real one has some hundred characters, and layout time grows with it.
  const length = items.reduce((s, i) => s + i.data.labelText.length + (i.data.subText?.length ?? 0), 0);
  const max = MAX_LIST_TEXT.toLocaleString('de-DE');
  if (length > MAX_LIST_TEXT) throw invalid('items', `Die Texte der Zutaten sind zusammen zu lang für ein Etikett. Höchstens ${max} Zeichen gehen.`);
  return items;
}

export async function insertRecipeVersion(tx: Db, org: string, userId: string | null, recipeId: string, version: number, b: RecipeBody) {
  const items = await resolveItems(tx, org, b);
  const v = await tx.insertInto('label_recipe_version').values({ organization_id: org, recipe_id: recipeId, version, final_weight_g: b.finalWeightG, waste_g: b.wasteG, note: b.note || null, created_by: userId }).returning('id').executeTakeFirstOrThrow();
  await tx.insertInto('label_recipe_item').values(items.map((i, position) => ({ organization_id: org, recipe_version_id: v.id, ingredient_version_id: i.ingredientVersionId, position, amount_g: i.amountG, remaining_g: i.remainingG, quid: i.quid, quid_group: i.quidGroup, fruit: i.fruit }))).execute();
}

/** A released label is outdated when its recipe or one of its ingredients has a newer version. */
const outdated = sql<SqlBool>`(exists (select 1 from label_recipe_version rv join label_recipe r on r.id = rv.recipe_id where rv.id = ${sql.ref('rel.recipe_version_id')} and rv.version <> r.current_version) or ${staleItem('rel.recipe_version_id')})`;

export const outdatedLabelCount = async (conn: Db, org: string) =>
  (await conn.selectFrom('food_label as l').innerJoin('food_label_release as rel', 'rel.id', 'l.current_release_id').leftJoin('food_label_withdrawal as w', 'w.release_id', 'rel.id')
    .select((eb) => eb.fn.countAll<number>().as('n')).where('l.organization_id', '=', org).where('l.archived_at', 'is', null).where('w.id', 'is', null).where(outdated).executeTakeFirstOrThrow()).n;

export async function loadReleases(conn: Db, org: string, labelIds: string[]) {
  const rows = await conn.selectFrom('food_label_release as rel').leftJoin('food_label_withdrawal as w', 'w.release_id', 'rel.id')
    .select(['rel.id', 'rel.label_id', 'rel.number', 'rel.sha256', 'rel.released_name', 'rel.released_at', 'w.reason', 'w.withdrawn_name', 'w.created_at as withdrawn_at', outdated.as('outdated'),
      sql<unknown>`rel.snapshot -> 'draft'`.as('draft'), sql<string>`rel.snapshot ->> 'rulesVersion'`.as('rules'), sql<string>`rel.snapshot ->> 'blsVersion'`.as('bls')])
    .where('rel.organization_id', '=', org).where('rel.label_id', 'in', labelIds.length ? labelIds : [NONE]).orderBy('rel.number', 'desc').execute();
  return rows.map((r) => ({
    labelId: r.label_id, outdated: !!r.outdated, draft: r.draft, rules: r.rules, bls: r.bls,
    info: { id: r.id, number: r.number, sha256: r.sha256, releasedName: r.released_name, releasedAt: r.released_at.toISOString(), withdrawal: r.withdrawn_at ? { reason: r.reason!, name: r.withdrawn_name!, at: r.withdrawn_at.toISOString() } : null },
  }));
}

export async function loadLabels(conn: Db, org: string, f: Filter): Promise<FoodLabelDetail[]> {
  let q = conn.selectFrom('food_label as l').innerJoin('label_recipe as r', 'r.id', 'l.recipe_id').selectAll('l').select('r.name as recipe_name').where('l.organization_id', '=', org);
  q = f.id ? q.where('l.id', '=', f.id) : q.where('l.archived_at', f.archived ? 'is not' : 'is', null);
  if (f.q) q = q.where(sql<string>`l.draft ->> 'productName'`, 'ilike', like(f.q));
  const rows = await q.orderBy(sql`lower(l.draft ->> 'productName')`).orderBy('l.id').limit(1000).execute();
  const releases = await loadReleases(conn, org, rows.map((r) => r.id));
  return rows.map((r) => {
    const own = releases.filter((x) => x.labelId === r.id);
    const current = own.find((x) => x.info.id === r.current_release_id);
    const status: LabelStatus = !current ? 'draft' : current.info.withdrawal ? 'withdrawn' : current.outdated ? 'outdated' : canonicalJson(r.draft) !== canonicalJson(current.draft) ? 'changed' : 'released';
    return {
      label: { id: r.id, recipeId: r.recipe_id, recipeName: r.recipe_name, productName: r.draft.productName, status, currentRelease: current?.info ?? null, archivedAt: r.archived_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString(), etag: versionOf(r.updated_at) },
      draft: r.draft, releases: own.map((x) => x.info), newerRules: !!current && current.rules !== RULES_VERSION, newerBls: !!current && current.bls !== BLS_VERSION,
    };
  });
}

/** What became of a release. Only `current` can be printed; the others put their word on every label of an old print. */
export function releaseStateOf(l: FoodLabelDetail, id: string): ReleaseState {
  if (l.releases.find((r) => r.id === id)?.withdrawal) return 'withdrawn';
  if (l.label.currentRelease?.id !== id) return 'replaced';
  if (l.label.status === 'outdated') return 'outdated';
  return l.label.archivedAt ? 'archived' : 'current';
}

/** Stands in for date and lot before they are known: as wide as a real print. */
export const sampleDate = (kind: 'best_before' | 'use_by') => dateLine(kind, '2028-08-28');
export const SAMPLE_LOT = lotLine('00000000');

/** Everything a release freezes, calculated from the current versions: also the source of the preview and the checks. */
export async function evaluateLabel(conn: Db, org: string, label: { recipe_id: string; draft: unknown }) {
  const draft = labelDraft.parse(label.draft);
  const r = (await loadRecipes(conn, org, { id: label.recipe_id }))[0]!;
  const v = await conn.selectFrom('label_recipe_version').selectAll().where('organization_id', '=', org).where('id', '=', r.versionId).executeTakeFirstOrThrow();
  const items = (await loadItems(conn, org, [v.id])).get(v.id)!;
  const calculation = calculate(calcItems(items), v.final_weight_g, v.waste_g, { omitWater: draft.omitWater });
  const content = buildContent(draft, calculation, printNutrition(calculation, draft.showFibre));
  const layout = layoutLabel({ content, draft, dateText: sampleDate(draft.dateKind), lot: SAMPLE_LOT });
  const dish = r.recipe.dishId
    ? await conn.selectFrom('dish_version').select('allergens').where('organization_id', '=', org).where('dish_id', '=', r.recipe.dishId).where('valid_from', '<=', await orgToday(conn, org)).orderBy('version', 'desc').limit(1).executeTakeFirst()
    : undefined;
  const checks: LabelCheck[] = runChecks({ draft, items: calcItems(items), calculation, missingMm: layout.missingMm, dish: dish?.allergens ?? null, noGlyph })
    .map((c) => ({ ...c, key: `${c.code}-${createHash('sha256').update(c.message).digest('hex').slice(0, 16)}` }));
  // In German and with ids: the same whatever language the page was read in.
  const contentHash = createHash('sha256').update(canonicalJson({ recipe: v.id, ingredients: items.map((i) => i.ingredientVersionId), content, checks })).digest('hex');
  return { draft, recipe: r.recipe, version: v, items, calculation, content, contentHash, layout, checks, summary: checks.some((c) => c.severity !== 'info') ? null : NO_OPEN_POINTS };
}

export type Evaluation = Awaited<ReturnType<typeof evaluateLabel>>;
/** Freezes the label as a new release. The caller holds the lock on the label; `accept` throws when points are open. */
export async function freezeLabel(tx: Db, org: string, actor: Actor, row: { id: string; recipe_id: string; draft: unknown }, accept: (e: Evaluation) => void) {
  // Label, recipe, ingredients: nobody adds a version while this one is calculated and frozen.
  await tx.selectFrom('label_recipe').select('id').where('id', '=', row.recipe_id).where('organization_id', '=', org).forUpdate().execute();
  await tx.selectFrom('label_ingredient').select('id').where('organization_id', '=', org)
    .where('id', 'in', (eb) => eb.selectFrom('label_recipe_item as i').innerJoin('label_recipe_version as rv', 'rv.id', 'i.recipe_version_id').innerJoin('label_ingredient_version as v', 'v.id', 'i.ingredient_version_id').select('v.ingredient_id').where('rv.recipe_id', '=', row.recipe_id))
    .orderBy('id').forUpdate().execute();
  const e = await evaluateLabel(tx, org, row);
  accept(e);
  const snapshot: LabelSnapshot = {
    draft: e.draft,
    recipe: { id: e.recipe.id, name: e.recipe.name, version: e.version.version, finalWeightG: e.version.final_weight_g, wasteG: e.version.waste_g, items: e.items.map(({ outdated: _, ...i }) => i) },
    calculation: e.calculation, content: e.content, hints: e.checks, sizes: e.layout.sizes, rulesVersion: RULES_VERSION, blsVersion: BLS_VERSION,
  };
  const last = await tx.selectFrom('food_label_release').select((eb) => eb.fn.max('number').as('n')).where('label_id', '=', row.id).executeTakeFirst();
  const number = (last?.n ?? 0) + 1;
  const rel = await tx.insertInto('food_label_release').values({ organization_id: org, label_id: row.id, number, recipe_version_id: e.version.id, snapshot: JSON.stringify(snapshot), sha256: createHash('sha256').update(canonicalJson(snapshot)).digest('hex'), released_by: actor.userId, released_name: actor.name }).returning('id').executeTakeFirstOrThrow();
  await tx.updateTable('food_label').set({ current_release_id: rel.id }).where('id', '=', row.id).execute();
  await audit(tx, org, actor, { action: 'food_label.released', entityType: 'food_label', entityId: row.id, diff: { release: [number > 1 ? number - 1 : null, number], releaseId: [null, rel.id] } });
  return rel.id;
}
