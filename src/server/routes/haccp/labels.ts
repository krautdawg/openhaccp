import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { formatDate } from '../../../shared/dates.ts';
import { blsQuery, blsSearch, BLS_SOURCE, BLS_VERSION, ingredientCreate, ingredientVersionCreate, labelIngredientDetail, labelIngredientList, labelListQuery } from '../../../shared/labels/ingredient.ts';
import { calculate, printNutrition } from '../../../shared/labels/calc.ts';
import { claimIn, PRINT_NOTICE } from '../../../shared/labels/checks.ts';
import { dateLine, foodLabelDetail, foodLabelList, labelChecks, labelCreate, labelDraft, labelDraftPatch, labelPrint, labelRelease, labelWithdraw, lotLine, printInfo, releaseDetail, shopText, shopTextResult } from '../../../shared/labels/label.ts';
import { labelRecipeDetail, labelRecipeList, recipeCalculate, recipeCalculation, recipeCreate, recipePatch, recipeVersionCreate, recipeVersionDetail, recipeVersionList, recipeVersionQuery } from '../../../shared/labels/recipe.ts';
import type { UiLang } from '../../../shared/lang.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { canonicalJson } from '../../haccp/canonical.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem, problemText } from '../../http/problem.ts';
import { searchBls } from '../../labels/bls.ts';
import { calcItems, evaluateLabel, freezeLabel, ingredientDataOf, insertRecipeVersion, labelsUsing, loadIngredients, loadItems, loadLabels, loadRecipes, loadReleases, recipeDetail, recipesUsing, recipeVersion, recipeVersions, releaseStateOf, resolveItems } from '../../labels/store.ts';
import { msg } from '../../lang/index.ts';
import { layoutLabel, noGlyph, perSheet, renderLabels } from '../../pdf/label.ts';
import { renderLabelCalculation } from '../../pdf/labelCalculation.ts';
import { requirePermission, requirePerson } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['labels'];
const idParam = z.object({ id: z.uuid() });
const nothing = z.object({}).optional();

const allowed = (req: FastifyRequest, level: 'read' | 'write') => {
  const actor = requireActor(req);
  requirePermission(actor, 'labels', level);
  return actor;
};
const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
const archived = () => new Problem(409, 'archived', 'Das ist archiviert und wird nicht mehr geändert.');
const sendPdf = (reply: FastifyReply, name: string, pdf: Buffer) => reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${name}.pdf"`).send(pdf);

/** Food labels: ingredients and recipes in immutable versions, label drafts, frozen releases and the print record. */
export const labelRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const orgOf = (conn: Db, id: string) => conn.selectFrom('organization').select(['name', 'street', 'postal_code', 'city', 'is_demo']).where('id', '=', id).executeTakeFirstOrThrow();
  const addressOf = (o: { street: string | null; postal_code: string | null; city: string | null }) => [o.street, [o.postal_code, o.city].filter(Boolean).join(' ')].filter((l): l is string => !!l);
  /** The locked row of this organisation, compared with If-Match; 404 comes before 428. */
  async function lock(tx: Db, req: FastifyRequest, table: 'label_ingredient' | 'label_recipe' | 'food_label', org: string, id: string, what: string) {
    const r = await tx.selectFrom(table).select(['id', 'updated_at', 'archived_at']).where('id', '=', id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
    if (!r) throw notFound(what);
    assertIfMatch(req, versionOf(r.updated_at));
    return r;
  }

  // ---- BLS ----

  app.get('/labels/bls', { schema: { tags, summary: 'Lebensmittel im BLS 4.0 suchen', querystring: blsQuery, response: { 200: blsSearch } } }, async (req) => {
    allowed(req, 'read');
    return { version: BLS_VERSION, attribution: BLS_SOURCE.attribution, hits: searchBls(req.query.q) };
  });

  // ---- Ingredients ----

  async function ingredient(conn: Db, org: string, id: string) {
    const r = (await loadIngredients(conn, org, { id }))[0];
    if (!r) throw notFound('Zutat');
    return r;
  }
  async function assertSupplier(conn: Db, org: string, id: string | null | undefined) {
    if (id && !(await conn.selectFrom('supplier').select('id').where('id', '=', id).where('organization_id', '=', org).executeTakeFirst())) throw invalid('supplierId', 'Diesen Lieferanten gibt es nicht.');
  }

  app.get('/labels/ingredients', { schema: { tags, summary: 'Zutaten mit aktueller Fassung', querystring: labelListQuery, response: { 200: labelIngredientList } } }, async (req) => {
    const actor = allowed(req, 'read');
    return (await loadIngredients(db, actor.organizationId, req.query)).map((r) => r.ingredient);
  });

  app.post('/labels/ingredients', { schema: { tags, summary: 'Zutat mit Werten und Allergenen anlegen (nur Personen)', body: ingredientCreate, response: { 201: labelIngredientDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    requirePerson(actor);
    const org = actor.organizationId;
    const b = req.body;
    const data = ingredientDataOf(b);
    const id = await db.transaction().execute(async (tx) => {
      await assertSupplier(tx, org, b.supplierId);
      const g = await tx.insertInto('label_ingredient').values({ organization_id: org, name: b.name, supplier_id: b.supplierId ?? null }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('label_ingredient_version').values({ organization_id: org, ingredient_id: g.id, version: 1, data: JSON.stringify(data), confirmed_by: actor.userId, confirmed_name: actor.name }).execute();
      await audit(tx, org, actor, { action: 'label_ingredient.created', entityType: 'label_ingredient', entityId: g.id, diff: { name: [null, b.name], version: [null, 1] } });
      return g.id;
    });
    const r = await ingredient(db, org, id);
    setETag(reply.status(201), r.ingredient.etag);
    return r;
  });

  app.get('/labels/ingredients/:id', { schema: { tags, summary: 'Zutat mit allen Fassungen und Verwendung', params: idParam, response: { 200: labelIngredientDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const r = await ingredient(db, actor.organizationId, req.params.id);
    setETag(reply, r.ingredient.etag);
    return r;
  });

  app.post('/labels/ingredients/:id/versions', { schema: { tags, summary: 'Neue Fassung einer Zutat (If-Match, nur Personen)', params: idParam, body: ingredientVersionCreate, response: { 201: labelIngredientDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    requirePerson(actor);
    const org = actor.organizationId;
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const g = await lock(tx, req, 'label_ingredient', org, req.params.id, 'Zutat');
      if (g.archived_at) throw archived();
      await assertSupplier(tx, org, b.supplierId);
      const { current_version: last } = await tx.selectFrom('label_ingredient').select('current_version').where('id', '=', g.id).executeTakeFirstOrThrow();
      await tx.insertInto('label_ingredient_version').values({ organization_id: org, ingredient_id: g.id, version: last + 1, data: JSON.stringify(ingredientDataOf(b)), confirmed_by: actor.userId, confirmed_name: actor.name }).execute();
      await tx.updateTable('label_ingredient').set({ current_version: last + 1, ...(b.supplierId !== undefined ? { supplier_id: b.supplierId } : {}) }).where('id', '=', g.id).execute();
      await audit(tx, org, actor, { action: 'label_ingredient.version_created', entityType: 'label_ingredient', entityId: g.id, diff: { version: [last, last + 1] } });
    });
    const r = await ingredient(db, org, req.params.id);
    setETag(reply.status(201), r.ingredient.etag);
    return r;
  });

  app.post('/labels/ingredients/:id/archive', { schema: { tags, summary: 'Zutat archivieren (If-Match), solange kein Rezept sie nutzt', params: idParam, body: nothing, response: { 200: labelIngredientDetail } } }, async (req) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const g = await lock(tx, req, 'label_ingredient', org, req.params.id, 'Zutat');
      if (g.archived_at) return;
      const usedIn = (await recipesUsing(tx, org, g.id)).map(({ id, name }) => ({ id, name }));
      if (usedIn.length) throw new Problem(409, 'in-use', 'Diese Zutat steckt noch in Rezepten.', 'Nimm sie dort heraus oder archiviere die Rezepte.', { usedIn });
      await tx.updateTable('label_ingredient').set({ archived_at: new Date() }).where('id', '=', g.id).execute();
      await audit(tx, org, actor, { action: 'label_ingredient.archived', entityType: 'label_ingredient', entityId: g.id });
    });
    return ingredient(db, org, req.params.id);
  });

  // ---- Recipes. Amounts never go into the audit log: recipes are trade secrets, and webhooks carry audit events. ----

  async function assertDish(conn: Db, org: string, id: string | null | undefined) {
    if (id && !(await conn.selectFrom('dish').select('id').where('id', '=', id).where('organization_id', '=', org).executeTakeFirst())) throw invalid('dishId', 'Dieses Gericht gibt es nicht.');
  }

  app.get('/labels/recipes', { schema: { tags, summary: 'Rezepte', querystring: labelListQuery, response: { 200: labelRecipeList } } }, async (req) => {
    const actor = allowed(req, 'read');
    return (await loadRecipes(db, actor.organizationId, req.query)).map((r) => r.recipe);
  });

  app.post('/labels/recipes', { schema: { tags, summary: 'Rezept anlegen', body: recipeCreate, response: { 201: labelRecipeDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      await assertDish(tx, org, b.dishId);
      const r = await tx.insertInto('label_recipe').values({ organization_id: org, name: b.name, dish_id: b.dishId ?? null }).returning('id').executeTakeFirstOrThrow();
      await insertRecipeVersion(tx, org, actor.userId, r.id, 1, b);
      await audit(tx, org, actor, { action: 'label_recipe.created', entityType: 'label_recipe', entityId: r.id, diff: { name: [null, b.name], version: [null, 1] } });
      return r.id;
    });
    const r = await recipeDetail(db, org, id);
    setETag(reply.status(201), r.recipe.etag);
    return r;
  });

  app.post('/labels/recipes/calculate', { schema: { tags, summary: 'Nährwerte, Reihenfolge und Anteile berechnen, ohne zu speichern', body: recipeCalculate, response: { 200: recipeCalculation } } }, async (req) => {
    const actor = allowed(req, 'read');
    const b = req.body;
    const calculation = calculate(calcItems(await resolveItems(db, actor.organizationId, b, false)), b.finalWeightG, b.wasteG, { omitWater: b.omitWater });
    return { calculation: { ...calculation, problems: calculation.problems.map((p) => ({ ...p, message: problemText(req.uiLang, p.message) })) }, nutrition: printNutrition(calculation, true) };
  });

  app.get('/labels/recipes/:id', { schema: { tags, summary: 'Rezept mit Fassungen und Rechenweg', params: idParam, response: { 200: labelRecipeDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const r = await recipeDetail(db, actor.organizationId, req.params.id);
    setETag(reply, r.recipe.etag);
    return { ...r, calculation: { ...r.calculation, problems: r.calculation.problems.map((p) => ({ ...p, message: problemText(req.uiLang, p.message) })) } };
  });

  app.get('/labels/recipes/:id/versions', { schema: { tags, summary: 'Fassungen eines Rezepts ohne Zutaten, seitenweise', params: idParam, querystring: recipeVersionQuery, response: { 200: recipeVersionList } } }, async (req) => {
    const org = allowed(req, 'read').organizationId;
    if (!(await loadRecipes(db, org, { id: req.params.id })).length) throw notFound('Rezept');
    return recipeVersions(db, org, req.params.id, req.query.before);
  });

  app.get('/labels/recipes/:id/versions/:version', { schema: { tags, summary: 'Eine Fassung eines Rezepts mit ihren Zutaten', params: idParam.extend({ version: z.coerce.number().int().min(1).max(1_000_000) }), response: { 200: recipeVersionDetail } } }, async (req) =>
    recipeVersion(db, allowed(req, 'read').organizationId, req.params.id, req.params.version));

  app.patch('/labels/recipes/:id', { schema: { tags, summary: 'Name und Gericht ändern (If-Match)', params: idParam, body: recipePatch, response: { 200: labelRecipeDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const { id } = await lock(tx, req, 'label_recipe', org, req.params.id, 'Rezept');
      const before = await tx.selectFrom('label_recipe').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      if (before.archived_at) throw archived();
      await assertDish(tx, org, b.dishId);
      await tx.updateTable('label_recipe').set({ ...(b.name !== undefined ? { name: b.name } : {}), ...(b.dishId !== undefined ? { dish_id: b.dishId } : {}) }).where('id', '=', id).execute();
      await audit(tx, org, actor, { action: 'label_recipe.updated', entityType: 'label_recipe', entityId: id, diff: { ...(b.name !== undefined && b.name !== before.name ? { name: [before.name, b.name] } : {}), ...(b.dishId !== undefined && b.dishId !== before.dish_id ? { dishId: [before.dish_id, b.dishId] } : {}) } });
    });
    const r = await recipeDetail(db, org, req.params.id);
    setETag(reply, r.recipe.etag);
    return r;
  });

  /** Writes the next version of the recipe; `body` may build it from the current rows. */
  async function newRecipeVersion(req: FastifyRequest, id: string, body: (tx: Db) => Promise<z.output<typeof recipeVersionCreate>>) {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const r = await lock(tx, req, 'label_recipe', org, id, 'Rezept');
      if (r.archived_at) throw archived();
      const { current_version: last } = await tx.selectFrom('label_recipe').select('current_version').where('id', '=', r.id).executeTakeFirstOrThrow();
      await insertRecipeVersion(tx, org, actor.userId, r.id, last + 1, await body(tx));
      await tx.updateTable('label_recipe').set({ current_version: last + 1 }).where('id', '=', r.id).execute();
      await audit(tx, org, actor, { action: 'label_recipe.version_created', entityType: 'label_recipe', entityId: r.id, diff: { version: [last, last + 1] } });
    });
    return recipeDetail(db, org, id);
  }

  app.post('/labels/recipes/:id/versions', { schema: { tags, summary: 'Neue Fassung eines Rezepts (If-Match)', params: idParam, body: recipeVersionCreate, response: { 201: labelRecipeDetail } } }, async (req, reply) => {
    const r = await newRecipeVersion(req, req.params.id, async () => req.body);
    setETag(reply.status(201), r.recipe.etag);
    return r;
  });

  app.post('/labels/recipes/:id/refresh', { schema: { tags, summary: 'Neue Fassung mit den aktuellen Zutaten (If-Match)', params: idParam, body: nothing, response: { 201: labelRecipeDetail } } }, async (req, reply) => {
    const org = allowed(req, 'write').organizationId;
    const r = await newRecipeVersion(req, req.params.id, async (tx) => {
      const v = await tx.selectFrom('label_recipe_version').selectAll().where('organization_id', '=', org).where('recipe_id', '=', req.params.id).orderBy('version', 'desc').limit(1).executeTakeFirstOrThrow();
      const items = (await loadItems(tx, org, [v.id])).get(v.id)!;
      if (!items.some((i) => i.outdated)) throw new Problem(409, 'nothing-to-refresh', 'Alle Zutaten sind schon auf dem neuesten Stand.');
      const current = await tx.selectFrom('label_ingredient as g').innerJoin('label_ingredient_version as iv', (j) => j.onRef('iv.ingredient_id', '=', 'g.id').onRef('iv.version', '=', 'g.current_version')).select(['g.id', 'iv.id as version_id', 'iv.data']).where('g.organization_id', '=', org).where('g.id', 'in', items.map((i) => i.ingredientId)).execute();
      return {
        finalWeightG: v.final_weight_g, wasteG: v.waste_g, note: v.note,
        items: items.map((i) => {
          const c = current.find((x) => x.id === i.ingredientId)!;
          return { ingredientVersionId: c.version_id, amountG: i.amountG, remainingG: c.data.kind === 'volatile' ? i.remainingG : null, quid: i.quid, quidGroup: i.quidGroup, fruit: i.fruit };
        }),
      };
    });
    setETag(reply.status(201), r.recipe.etag);
    return r;
  });

  app.post('/labels/recipes/:id/archive', { schema: { tags, summary: 'Rezept archivieren (If-Match), solange kein Etikett es nutzt', params: idParam, body: nothing, response: { 200: labelRecipeDetail } } }, async (req) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const r = await lock(tx, req, 'label_recipe', org, req.params.id, 'Rezept');
      if (r.archived_at) return;
      const usedIn = await labelsUsing(tx, org, r.id);
      if (usedIn.length) throw new Problem(409, 'in-use', 'Zu diesem Rezept gibt es noch Etiketten.', 'Archiviere zuerst die Etiketten.', { usedIn });
      await tx.updateTable('label_recipe').set({ archived_at: new Date() }).where('id', '=', r.id).execute();
      await audit(tx, org, actor, { action: 'label_recipe.archived', entityType: 'label_recipe', entityId: r.id });
    });
    return recipeDetail(db, org, req.params.id);
  });

  // ---- Labels ----

  async function label(conn: Db, org: string, id: string) {
    const r = (await loadLabels(conn, org, { id }))[0];
    if (!r) throw notFound('Etikett');
    return r;
  }
  const checksIn = (lang: UiLang, e: Awaited<ReturnType<typeof evaluateLabel>>) => ({
    checks: e.checks.map((c) => ({ ...c, message: problemText(lang, c.message) })), summary: e.summary && problemText(lang, e.summary),
    calculation: { ...e.calculation, problems: e.calculation.problems.map((p) => ({ ...p, message: problemText(lang, p.message) })) }, content: e.content, contentHash: e.contentHash,
  });

  app.get('/labels/labels', { schema: { tags, summary: 'Etiketten mit Status', querystring: labelListQuery, response: { 200: foodLabelList } } }, async (req) => {
    const actor = allowed(req, 'read');
    return (await loadLabels(db, actor.organizationId, req.query)).map((r) => r.label);
  });

  app.post('/labels/labels', { schema: { tags, summary: 'Etikett zu einem Rezept anlegen', body: labelCreate, response: { 201: foodLabelDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const id = await db.transaction().execute(async (tx) => {
      // The lock keeps the recipe from being archived in between.
      const r = await tx.selectFrom('label_recipe').select(['id', 'name', 'archived_at']).where('id', '=', req.body.recipeId).where('organization_id', '=', org).forShare().executeTakeFirst();
      if (!r) throw invalid('recipeId', 'Dieses Rezept gibt es nicht.');
      if (r.archived_at) throw archived();
      const o = await orgOf(tx, org);
      const draft = labelDraft.parse({ productName: r.name, operatorName: o.name, operatorAddress: addressOf(o).join(', '), ...req.body.draft });
      const l = await tx.insertInto('food_label').values({ organization_id: org, recipe_id: r.id, draft: JSON.stringify(draft) }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'food_label.created', entityType: 'food_label', entityId: l.id, diff: { productName: [null, draft.productName] } });
      return l.id;
    });
    const r = await label(db, org, id);
    setETag(reply.status(201), r.label.etag);
    return r;
  });

  app.get('/labels/labels/:id', { schema: { tags, summary: 'Etikett mit Entwurf und Freigaben', params: idParam, response: { 200: foodLabelDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const r = await label(db, actor.organizationId, req.params.id);
    setETag(reply, r.label.etag);
    return r;
  });

  app.patch('/labels/labels/:id', { schema: { tags, summary: 'Entwurf ändern (If-Match)', params: idParam, body: labelDraftPatch, response: { 200: foodLabelDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const { id } = await lock(tx, req, 'food_label', org, req.params.id, 'Etikett');
      const before = await tx.selectFrom('food_label').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      if (before.archived_at) throw archived();
      const draft = labelDraft.parse({ ...before.draft, ...req.body });
      await tx.updateTable('food_label').set({ draft: JSON.stringify(draft) }).where('id', '=', id).execute();
      const changed = (Object.keys(draft) as (keyof typeof draft)[]).filter((k) => canonicalJson(draft[k]) !== canonicalJson(before.draft[k] ?? null));
      await audit(tx, org, actor, { action: 'food_label.updated', entityType: 'food_label', entityId: id, diff: Object.fromEntries(changed.map((k) => [k, [before.draft[k] ?? null, draft[k]]])) });
    });
    const r = await label(db, org, req.params.id);
    setETag(reply, r.label.etag);
    return r;
  });

  const labelRow = async (conn: Db, org: string, id: string) => {
    const l = await conn.selectFrom('food_label').selectAll().where('id', '=', id).where('organization_id', '=', org).executeTakeFirst();
    if (!l) throw notFound('Etikett');
    return l;
  };

  app.get('/labels/labels/:id/checks', { schema: { tags, summary: 'Offene Punkte und Inhalt des Entwurfs', params: idParam, response: { 200: labelChecks } } }, async (req) => {
    const actor = allowed(req, 'read');
    return checksIn(req.uiLang, await evaluateLabel(db, actor.organizationId, await labelRow(db, actor.organizationId, req.params.id)));
  });

  app.get('/labels/labels/:id/preview.pdf', { schema: { tags, summary: 'Vorschau des Entwurfs mit Wasserzeichen', params: idParam } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const e = await evaluateLabel(db, actor.organizationId, await labelRow(db, actor.organizationId, req.params.id));
    return sendPdf(reply, msg(req.uiLang, 'foodLabel.file'), await renderLabels(e.layout, { title: e.content.name, copies: 1, layout: 'single', watermark: msg(req.uiLang, 'foodLabel.draftMark') }));
  });

  app.post('/labels/labels/:id/release', { schema: { tags, summary: 'Etikett freigeben (If-Match, bestätigte Hinweise, nur Personen)', params: idParam, body: labelRelease, response: { 201: foodLabelDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    requirePerson(actor);
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const { id, archived_at } = await lock(tx, req, 'food_label', org, req.params.id, 'Etikett');
      if (archived_at) throw archived();
      const row = await labelRow(tx, org, id);
      await freezeLabel(tx, org, actor, row, (e) => {
        const confirmed = new Set(req.body.confirmed);
        const { checks, content, contentHash, calculation, summary } = checksIn(req.uiLang, e);
        // A new recipe version changes neither the ETag of the label nor, always, a hint: the person must see what they release.
        if (contentHash !== req.body.contentHash) throw new Problem(409, 'content-changed', 'Der Inhalt hat sich geändert.', 'Rezept oder Zutaten sind seit Deiner Ansicht anders. Sieh Dir das Etikett noch einmal an und bestätige die Hinweise neu.', { checks, content, contentHash, calculation, summary });
        if (checks.some((c) => c.severity === 'block')) throw new Problem(409, 'release-blocked', 'Das Etikett lässt sich noch nicht freigeben.', 'Es gibt offene Punkte, die zuerst behoben werden müssen.', { checks });
        if (checks.some((c) => c.severity === 'confirm' && !confirmed.has(c.key))) throw new Problem(409, 'hints-open', 'Bestätige zuerst jeden Hinweis einzeln.', 'Es gibt neue oder geänderte Hinweise.', { checks });
      });
    });
    const r = await label(db, org, req.params.id);
    setETag(reply.status(201), r.label.etag);
    return r;
  });

  app.post('/labels/labels/:id/archive', { schema: { tags, summary: 'Etikett archivieren (If-Match)', params: idParam, body: nothing, response: { 200: foodLabelDetail } } }, async (req) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const l = await lock(tx, req, 'food_label', org, req.params.id, 'Etikett');
      if (l.archived_at) return;
      await tx.updateTable('food_label').set({ archived_at: new Date() }).where('id', '=', l.id).execute();
      await audit(tx, org, actor, { action: 'food_label.archived', entityType: 'food_label', entityId: l.id });
    });
    return label(db, org, req.params.id);
  });

  // ---- Releases: everything below reads the frozen snapshot, never the current recipe. ----

  const releaseRow = async (conn: Db, org: string, id: string) => {
    const r = await conn.selectFrom('food_label_release').selectAll().where('id', '=', id).where('organization_id', '=', org).executeTakeFirst();
    if (!r) throw notFound('Freigabe');
    return r;
  };
  type PrintRow = { id: string; date_text: string; lot: string | null; copies: number; layout: 'single' | 'a4'; printed_name: string; created_at: Date };
  const printOut = (p: PrintRow) => ({ id: p.id, dateText: p.date_text, lot: p.lot, copies: p.copies, layout: p.layout, printedName: p.printed_name, createdAt: p.created_at.toISOString() });

  async function release(conn: Db, org: string, id: string, lang: UiLang) {
    const r = await releaseRow(conn, org, id);
    const l = await label(conn, org, r.label_id);
    const state = releaseStateOf(l, r.id);
    const prints = await conn.selectFrom('food_label_print').selectAll().where('organization_id', '=', org).where('release_id', '=', r.id).orderBy('created_at', 'desc').limit(500).execute();
    return {
      release: l.releases.find((x) => x.id === r.id)!, labelId: r.label_id, snapshot: r.snapshot, prints: prints.map(printOut), notice: problemText(lang, PRINT_NOTICE),
      printable: state === 'current', state,
    };
  }

  app.get('/labels/releases/:id', { schema: { tags, summary: 'Freigegebener Stand mit Drucken', params: idParam, response: { 200: releaseDetail } } }, async (req) => release(db, allowed(req, 'read').organizationId, req.params.id, req.uiLang));

  app.get('/labels/releases/:id/shop-text', { schema: { tags, summary: 'Text für den Onlineshop, ohne Datum und Los', params: idParam, response: { 200: shopTextResult } } }, async (req) => {
    const org = allowed(req, 'read').organizationId;
    const r = await releaseRow(db, org, req.params.id);
    return { state: releaseStateOf(await label(db, org, r.label_id), r.id), ...shopText(r.snapshot.content) };
  });

  app.get('/labels/releases/:id/calculation.pdf', { schema: { tags, summary: 'Rechenblatt zur Freigabe als PDF', params: idParam } }, async (req, reply) => {
    const org = allowed(req, 'read').organizationId;
    const r = await releaseRow(db, org, req.params.id);
    const o = await orgOf(db, org);
    const releasedOn = formatDate(r.released_at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }));
    return sendPdf(reply, msg(req.uiLang, 'foodLabel.calc.file'), await renderLabelCalculation({ org: [o.name, ...addressOf(o)], snapshot: r.snapshot, number: r.number, releasedBy: r.released_name, releasedOn, sha256: r.sha256, demo: config.demoMode || o.is_demo, lang: req.uiLang }));
  });

  app.post('/labels/releases/:id/print', { schema: { tags, summary: 'Druck festhalten (Idempotency-Key, nur Personen); das PDF liefert /labels/prints/:id.pdf', params: idParam, body: labelPrint, response: { 201: printInfo } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    requirePerson(actor);
    const org = actor.organizationId;
    const b = req.body;
    const row = await db.transaction().execute(async (tx) => {
      const r = await releaseRow(tx, org, req.params.id);
      await tx.selectFrom('food_label').select('id').where('id', '=', r.label_id).where('organization_id', '=', org).forUpdate().execute();
      if (!(await release(tx, org, r.id, 'de')).printable) throw new Problem(409, 'not-printable', 'Diese Freigabe lässt sich nicht drucken.', 'Sie ist veraltet, zurückgenommen, ersetzt oder das Etikett ist archiviert. Gib das Etikett neu frei.');
      if (b.date && b.date < (await orgToday(tx, org))) throw invalid('date', 'Das Datum darf nicht in der Vergangenheit liegen.');
      for (const field of ['datePlace', 'lot'] as const) {
        const word = claimIn(b[field] ?? '');
        if (word) throw invalid(field, `„${word}“ ist eine Angabe mit eigenen Regeln, die OpenHACCP nicht prüft. Nimm sie heraus.`);
        const signs = noGlyph(b[field] ?? '').join(' ');
        if (signs) throw invalid(field, `Diese Zeichen kann das Etikett nicht drucken: ${signs}`);
      }
      const { content, draft } = r.snapshot;
      const dateText = dateLine(draft.dateKind, b.date, b.datePlace);
      const { missingMm } = layoutLabel({ content, draft, dateText, lot: b.lot ? lotLine(b.lot) : null });
      const missing = missingMm?.toFixed(1).replace('.', ',');
      if (missing) throw invalid('datePlace', `Mit diesem Datum und Los fehlen ${missing} mm Höhe auf dem Etikett.`);
      if (b.layout === 'a4' && !perSheet(draft.widthMm, draft.heightMm).count) throw invalid('layout', 'Dieses Etikett passt nicht auf einen A4-Bogen. Druck es einzeln.');
      const p = await tx.insertInto('food_label_print').values({ organization_id: org, release_id: r.id, date_text: dateText, lot: b.lot || null, copies: b.copies, layout: b.layout, printed_by: actor.userId, printed_name: actor.name }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'food_label.printed', entityType: 'food_label', entityId: r.label_id, diff: { release: [null, r.number], copies: [null, b.copies], date: [null, dateText], lot: [null, b.lot || null] } });
      return p;
    });
    reply.status(201);
    return printOut(row);
  });

  app.post('/labels/releases/:id/withdraw', { schema: { tags, summary: 'Freigabe mit Grund zurücknehmen (nur Personen)', params: idParam, body: labelWithdraw, response: { 200: releaseDetail } } }, async (req) => {
    const actor = allowed(req, 'write');
    requirePerson(actor);
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const r = await releaseRow(tx, org, req.params.id);
      const l = await tx.selectFrom('food_label').select(['id', 'current_release_id']).where('id', '=', r.label_id).where('organization_id', '=', org).forUpdate().executeTakeFirstOrThrow();
      if (l.current_release_id !== r.id) throw new Problem(409, 'not-current', 'Diese Freigabe ist schon durch eine neuere ersetzt.');
      if ((await loadReleases(tx, org, [l.id])).find((x) => x.info.id === r.id)!.info.withdrawal) throw new Problem(409, 'withdrawn', 'Diese Freigabe ist schon zurückgenommen.');
      await tx.insertInto('food_label_withdrawal').values({ organization_id: org, release_id: r.id, reason: req.body.reason, withdrawn_by: actor.userId, withdrawn_name: actor.name }).execute();
      // Gives the label a new ETag.
      await tx.updateTable('food_label').set({ current_release_id: r.id }).where('id', '=', l.id).execute();
      await audit(tx, org, actor, { action: 'food_label.withdrawn', entityType: 'food_label', entityId: l.id, diff: { release: [r.number, null], reason: [null, req.body.reason] } });
    });
    return release(db, org, req.params.id, req.uiLang);
  });

  app.get('/labels/prints/:id.pdf', { schema: { tags, summary: 'Etiketten eines früheren Drucks ansehen; nicht mehr druckbare tragen ein Wasserzeichen', params: idParam } }, async (req, reply) => {
    const org = allowed(req, 'read').organizationId;
    const p = await db.selectFrom('food_label_print').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).executeTakeFirst();
    if (!p) throw notFound('Druck');
    const r = await releaseRow(db, org, p.release_id);
    const { content, draft } = r.snapshot;
    const l = layoutLabel({ content, draft, dateText: p.date_text, lot: p.lot ? lotLine(p.lot) : null });
    const demo = config.demoMode || (await orgOf(db, org)).is_demo;
    const state = releaseStateOf(await label(db, org, r.label_id), r.id);
    const [, d, m, y] = /(\d\d)\.(\d\d)\.(\d{4})$/.exec(p.date_text) ?? [];
    const past = !!y && `${y}-${m}-${d}` < (await orgToday(db, org));
    // What could not be printed again today says so on every label; the stored print itself stays readable.
    const mark = state !== 'current' ? msg(req.uiLang, `foodLabel.mark.${state}`) : past ? msg(req.uiLang, 'foodLabel.mark.past') : '';
    const watermark = [demo && 'DEMO', mark].filter(Boolean).join(' · ');
    return sendPdf(reply, msg(req.uiLang, 'foodLabel.file'), await renderLabels(l, { title: content.name, copies: p.copies, layout: p.layout, watermark, lang: req.uiLang }));
  });
};
