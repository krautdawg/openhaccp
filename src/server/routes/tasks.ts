import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { appUrlOf } from '../tenant.ts';
import { z } from 'zod';
import { formatDate } from '../../shared/dates.ts';
import { displayName } from '../../shared/persons.ts';
import { task, taskInput, taskPatch } from '../../shared/tasks.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { mailHtml } from '../mail/frame.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { orgToday } from '../tenant.ts';
import { can, level, type Actor } from '../policy.ts';

const tags = ['tasks'];
const idParam = z.object({ id: z.uuid() });

/**
 * Tasks: every user of the organisation sees and creates them; editing is for the creator, the assignee and
 * administrators. A linked person is only named to those who may read persons.
 */
export const taskRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const isAdmin = (actor: Actor) => level(actor, 'settings') === 'write';
  const personal = (actor: Actor) => {
    if (!actor.userId) throw new Problem(400, 'personal-account', 'Aufgaben gibt es nur mit einem persönlichen Zugang.');
    return actor.userId;
  };

  async function personName(actor: Actor, personId: string) {
    if (!can(actor, 'persons', 'read')) return null;
    const p = await db.selectFrom('person').select(['kind', 'first_name', 'last_name', 'company_name']).where('id', '=', personId).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    return p ? displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }) : null;
  }

  /** The linked person must exist in this organisation and be readable by the actor. */
  async function assertPerson(actor: Actor, personId: string) {
    if (!(await personName(actor, personId))) throw notFound('Person');
  }

  async function list(actor: Actor, opts: { id?: string; filter?: 'open' | 'mine' | 'done' }) {
    const today = await orgToday(db, actor.organizationId);
    let q = db.selectFrom('task').leftJoin('app_user as a', 'a.id', 'task.assignee_user_id').innerJoin('app_user as c', 'c.id', 'task.created_by')
      .selectAll('task').select(['a.name as assignee_name', 'c.name as creator_name']).where('task.organization_id', '=', actor.organizationId);
    if (opts.id) q = q.where('task.id', '=', opts.id);
    else if (opts.filter === 'done') q = q.where('task.done_at', 'is not', null);
    else {
      q = q.where('task.done_at', 'is', null);
      if (opts.filter === 'mine') q = q.where('task.assignee_user_id', '=', actor.userId ?? '00000000-0000-0000-0000-000000000000');
    }
    const rows = await (opts.filter === 'done' ? q.orderBy('task.done_at', 'desc').limit(200) : q.orderBy('task.due_on', 'asc').orderBy('task.created_at', 'asc').limit(500)).execute();
    return Promise.all(rows.map(async (t) => {
      const name = t.person_id ? await personName(actor, t.person_id) : null;
      return {
        id: t.id, title: t.title, note: t.note, dueOn: t.due_on, overdue: !t.done_at && !!t.due_on && t.due_on < today,
        assignee: t.assignee_user_id ? { id: t.assignee_user_id, name: t.assignee_name ?? '' } : null,
        person: t.person_id && name ? { id: t.person_id, name } : null,
        done: !!t.done_at, doneAt: t.done_at?.toISOString() ?? null, createdBy: t.creator_name,
        canEdit: t.created_by === actor.userId || t.assignee_user_id === actor.userId || isAdmin(actor),
        canDelete: t.created_by === actor.userId || isAdmin(actor),
      };
    }));
  }

  async function assigneeOf(conn: Db, actor: Actor, id: string) {
    const u = await conn.selectFrom('app_user').select(['id', 'name', 'email', 'ui_language']).where('id', '=', id).where('organization_id', '=', actor.organizationId).where('status', '=', 'active').executeTakeFirst();
    if (!u) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'assigneeUserId', message: 'Diesen Zugang gibt es nicht (mehr).' }] });
    return u;
  }

  /** Tells the assignee by mail; a failing relay does not block the task. */
  async function notify(actor: Actor, to: { name: string; email: string; ui_language: UiLang | null }, title: string, dueOn: string | null | undefined) {
    const org = await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const sender = senderOf(org);
    const lang = to.ui_language ?? 'de';
    const base = appUrlOf(org);
    const subject = msg(lang, 'mail.task.subject', { title });
    const text = msg(lang, 'mail.task.body', { name: to.name, by: actor.name, title, due: dueOn ? msg(lang, 'mail.task.due', { date: formatDate(dueOn) }) : '', link: `${base}/aufgaben`, organisation: org.name });
    await mailer().sendMail({ from: { name: sender.name, address: sender.address }, to: to.email, subject, text, html: mailHtml({ lang, subject, text, base, organisation: org.name }) }).catch(() => undefined);
  }

  app.get('/tasks', { schema: { tags, summary: 'Aufgaben: offen (Standard), meine oder erledigt', querystring: z.object({ filter: z.enum(['open', 'mine', 'done']).default('open') }), response: { 200: z.array(task) } } }, async (req) => {
    const actor = requireActor(req);
    // Tasks are between people of the organisation: an API key sees none.
    personal(actor);
    return list(actor, { filter: req.query.filter });
  });

  app.get('/tasks/assignees', { schema: { tags, summary: 'Wem eine Aufgabe gegeben werden kann (aktive Zugänge)', response: { 200: z.array(z.object({ id: z.uuid(), name: z.string() })) } } }, async (req) => {
    const actor = requireActor(req);
    personal(actor);
    return db.selectFrom('app_user').select(['id', 'name']).where('organization_id', '=', actor.organizationId).where('status', '=', 'active').orderBy('name').execute();
  });

  app.post('/tasks', { schema: { tags, summary: 'Aufgabe anlegen (die zugewiesene Person bekommt eine E-Mail)', body: taskInput, response: { 201: task } } }, async (req, reply) => {
    const actor = requireActor(req);
    const userId = personal(actor);
    const b = req.body;
    if (b.personId) await assertPerson(actor, b.personId);
    const assignee = b.assigneeUserId ? await assigneeOf(db, actor, b.assigneeUserId) : null;
    const id = await db.transaction().execute(async (tx) => {
      const t = await tx.insertInto('task').values({ organization_id: actor.organizationId, title: b.title, note: b.note ?? null, due_on: b.dueOn ?? null, assignee_user_id: assignee?.id ?? null, person_id: b.personId ?? null, created_by: userId }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'task.created', entityType: 'task', entityId: t.id, personId: b.personId, diff: { title: [null, b.title] } });
      return t.id;
    });
    if (assignee && assignee.id !== userId) await notify(actor, assignee, b.title, b.dueOn);
    reply.status(201);
    return (await list(actor, { id }))[0]!;
  });

  /** Locked and checked in the caller's transaction: a reassignment meanwhile is seen before the change. */
  async function editable(tx: Db, actor: Actor, id: string) {
    const t = await tx.selectFrom('task').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
    if (!t) throw notFound('Aufgabe');
    if (t.created_by !== actor.userId && t.assignee_user_id !== actor.userId && !isAdmin(actor)) throw new Problem(403, 'forbidden', 'Diese Aufgabe ändern nur die Person, die sie angelegt hat, die zuständige Person oder die Verwaltung.');
    return t;
  }

  app.patch('/tasks/:id', { schema: { tags, summary: 'Aufgabe ändern, zuweisen oder erledigen', params: idParam, body: taskPatch, response: { 200: task } } }, async (req) => {
    const actor = requireActor(req);
    const userId = personal(actor);
    const b = req.body;
    const assignee = b.assigneeUserId ? await assigneeOf(db, actor, b.assigneeUserId) : null;
    const t = await db.transaction().execute(async (tx) => {
      const t = await editable(tx, actor, req.params.id);
      await tx.updateTable('task').set({
        ...(b.title !== undefined ? { title: b.title } : {}),
        ...(b.note !== undefined ? { note: b.note } : {}),
        ...(b.dueOn !== undefined ? { due_on: b.dueOn } : {}),
        ...(b.assigneeUserId !== undefined ? { assignee_user_id: b.assigneeUserId } : {}),
        ...(b.done !== undefined ? { done_at: b.done ? new Date() : null, done_by: b.done ? userId : null } : {}),
      }).where('id', '=', t.id).execute();
      await audit(tx, actor.organizationId, actor, { action: b.done === true ? 'task.done' : b.done === false ? 'task.reopened' : 'task.updated', entityType: 'task', entityId: t.id, personId: t.person_id });
      return t;
    });
    if (assignee && assignee.id !== t.assignee_user_id && assignee.id !== userId) await notify(actor, assignee, b.title ?? t.title, b.dueOn ?? t.due_on);
    return (await list(actor, { id: t.id }))[0]!;
  });

  app.delete('/tasks/:id', { schema: { tags, summary: 'Aufgabe löschen (Person, die sie angelegt hat, oder Verwaltung)', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const t = await editable(tx, actor, req.params.id);
      if (t.created_by !== actor.userId && !isAdmin(actor)) throw new Problem(403, 'forbidden', 'Löschen kann nur die Person, die die Aufgabe angelegt hat.');
      await tx.deleteFrom('task').where('id', '=', t.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'task.deleted', entityType: 'task', entityId: t.id, personId: t.person_id, diff: { title: [t.title, null] } });
    });
    return reply.status(204).send();
  });
};
