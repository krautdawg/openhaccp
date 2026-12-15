import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql, type ColumnType, type Generated, type Kysely, type Selectable } from 'kysely';
import { sha256 } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Database, Db, Level } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { MODULES, TAG_MODULES, type Grant, type Module } from '../policy.ts';
import { tenantForRequest } from '../tenant.ts';

/**
 * Personal tokens for agents (decision D16, ported from OpenVerein): an agent acts as its user, never as more.
 * `ov_pat_` = a token made by hand in the settings, `ov_oat_` = an OAuth grant (valid only at /mcp). Organisation API
 * keys keep `ov_<hex>_`. Product-neutral (chassis): the product's tag mapping comes from policy.ts.
 */
export const PREFIX = { personal: 'ov_pat_', oauth: 'ov_oat_' } as const;
export const MAX_ACTIVE = 10;
export const PER_MINUTE = 120;
export const PER_HOUR = 2000;

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
export interface PersonalTokenTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  access: 'read' | 'write';
  cap: ColumnType<Partial<Record<Module, Level>> | null, string | null | undefined, string | null>;
  audience: 'mcp' | null;
  oauth_client: string | null;
  expires_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  created_at: Timestamp;
}
export interface AgentCallTable { id: Generated<number>; organization_id: string; token_id: string; at: Timestamp; operation: string; channel: 'rest' | 'mcp'; status: number }
export interface OAuthCodeTable { code_hash: string; organization_id: string; user_id: string; client_fingerprint: string; payload: ColumnType<unknown, string, string>; expires_at: Date; created_at: Timestamp }
/** The app's database plus the agent tables (migrations 0015, 0016), kept here so this folder travels as one piece. */
export type AgentDb = Kysely<Database & { personal_token: PersonalTokenTable; agent_call: AgentCallTable; oauth_code: OAuthCodeTable }>;
export const agentDb = (db: Db) => db as unknown as AgentDb;

export type PersonalToken = Selectable<PersonalTokenTable>;

declare module 'fastify' {
  interface FastifyRequest {
    agentToken?: PersonalToken;
    /** the outer /mcp request: limited, not logged; its inner calls are logged, not limited again */
    agentChannel?: 'rest' | 'mcp';
    agentLimited?: boolean;
  }
}

export const isPersonalToken = (raw: string) => raw.startsWith(PREFIX.personal) || raw.startsWith(PREFIX.oauth);

export function newToken(kind: 'personal' | 'oauth') {
  const prefix = randomBytes(4).toString('hex');
  return { prefix, token: `${PREFIX[kind]}${prefix}_${randomBytes(32).toString('base64url')}` };
}

/** The live token row; a token dies with its user (locked or deleted). */
export async function findToken(db: Db, raw: string) {
  const row = await agentDb(db)
    .selectFrom('personal_token')
    .innerJoin('app_user', 'app_user.id', 'personal_token.user_id')
    .selectAll('personal_token')
    .select('app_user.status as user_status')
    .where('personal_token.token_hash', '=', sha256(raw))
    .where('personal_token.revoked_at', 'is', null)
    .where('personal_token.expires_at', '>', new Date())
    .executeTakeFirst();
  if (!row || row.user_status !== 'active') return null;
  // The prefix says where the token may be used; it must match the row (an OAuth grant never passes as a PAT).
  if (!raw.startsWith(row.audience === 'mcp' ? PREFIX.oauth : PREFIX.personal)) return null;
  const { user_status: _, ...token } = row;
  return token as PersonalToken;
}

const rank: Record<Level, number> = { none: 0, read: 1, write: 2 };
const lower = (a: Level, b: Level): Level => (rank[a] <= rank[b] ? a : b);

/** The user's grants, narrowed to what the token allows (read only, module cap). Only an unrestricted token keeps the role key. */
export function capGrants(grants: Grant[], t: Pick<PersonalToken, 'access' | 'cap'>): Grant[] {
  const ceiling = (m: Module): Level => lower(t.access, t.cap ? (t.cap[m] ?? 'none') : 'write');
  const full = !t.cap && t.access === 'write';
  return grants.map((g) => ({
    ...g,
    permissions: Object.fromEntries(MODULES.map((m) => [m, lower(g.permissions[m] ?? 'none', ceiling(m))])),
    builtinKey: full ? g.builtinKey : null,
  }));
}

/** The module an API route belongs to for a module-limited token: its tag, or the product's mapping of the tag. */
export function moduleOfTag(tag: string | null | undefined): Module | null {
  if (!tag) return null;
  if ((MODULES as readonly string[]).includes(tag)) return tag as Module;
  return TAG_MODULES[tag] ?? null;
}

/** Per-token limit, in memory: fail-closed when full. shortcut: per process, reset on deploy; a shared store if we run several instances. */
export function createLimiter(maxKeys = 5000) {
  const hits = new Map<string, number[]>();
  return (id: string, now = Date.now()): number | null => {
    let list = hits.get(id);
    if (!list) {
      if (hits.size >= maxKeys) {
        for (const [k, v] of hits) if (!v.length || now - v[v.length - 1]! >= 3_600_000) hits.delete(k);
        if (hits.size >= maxKeys) return 60;
      }
      list = [];
      hits.set(id, list);
    }
    while (list.length && now - list[0]! >= 3_600_000) list.shift();
    if (list.length >= PER_HOUR) return Math.max(1, Math.ceil((list[0]! + 3_600_000 - now) / 1000));
    const minuteStart = list.length - PER_MINUTE;
    if (minuteStart >= 0 && now - list[minuteStart]! < 60_000) return Math.max(1, Math.ceil((list[minuteStart]! + 60_000 - now) / 1000));
    list.push(now);
    return null;
  };
}

/** Routes outside the modules that a module-limited token may still use: who am I. */
const CAPPED_OPEN = new Set(['GET /api/v1/auth/me']);

/** Marks in-process calls of the MCP server: only they may carry an MCP-only token, and they log as channel mcp. */
export const INTERNAL_HEADER = 'x-ov-internal';
export const internalSecret = randomUUID();

/**
 * Resolves a personal token before the actor: checks audience, read-only and the limit, and logs the call once the
 * answer is out (best effort; the audit log stays the record of writes).
 */
export function registerAgentTokens(app: FastifyInstance, db: Db) {
  const limit = createLimiter();
  app.addHook('onRequest', async (req, reply) => {
    // The route marks the outer MCP request (a path comparison would miss /mcp/ and friends).
    if (req.routeOptions.config?.mcp) req.agentChannel = 'mcp';
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) return;
    const raw = auth.slice(7).trim();
    if (!isPersonalToken(raw)) return;
    const t = await findToken(db, raw);
    if (!t) throw new Problem(401, 'invalid-token', 'Das Token ist ungültig, abgelaufen oder widerrufen.');
    const inner = req.headers[INTERNAL_HEADER] === internalSecret;
    const outerMcp = req.agentChannel === 'mcp';
    if (t.audience === 'mcp' && !inner && !outerMcp) throw new Problem(401, 'mcp-only-token', 'Dieses Token gilt nur für den MCP-Zugang (/mcp).');
    // Managed hosting: a token works only at its own organisation's host (RFC 8707 audience).
    if (config.multiTenant && !inner && (await tenantForRequest(db, req))?.id !== t.organization_id) throw new Problem(401, 'invalid-token', 'Das Token ist ungültig, abgelaufen oder widerrufen.');
    req.agentToken = t;
    // Counted per request from outside, the /mcp envelope included (one message per envelope); the in-process call
    // behind a tool call is not counted again.
    if (!inner) {
      const wait = limit(t.id);
      if (wait !== null) {
        reply.header('retry-after', String(wait));
        req.agentLimited = true;
        if (!outerMcp) logCall(db, req, t, 429);
        throw new Problem(429, 'token-rate-limited', 'Zu viele Anfragen mit diesem Token.', `Wieder möglich in ${wait} Sekunden.`);
      }
    }
    if (t.access === 'read' && !['GET', 'HEAD'].includes(req.method) && !outerMcp) throw new Problem(403, 'read-only-token', 'Dieses Token darf nur lesen.');
    // A token limited to modules reaches nothing outside them: routes without a module stay closed.
    if (t.cap && !outerMcp && (req.routeOptions.url ?? '').startsWith('/api/v1/') && !CAPPED_OPEN.has(`${req.method} ${req.routeOptions.url}`)) {
      if (!moduleOfTag((req.routeOptions.schema as { tags?: string[] } | undefined)?.tags?.[0])) throw new Problem(403, 'token-module-limited', 'Dieses Token ist auf bestimmte Bereiche beschränkt.');
    }
    if (!t.last_used_at || Date.now() - t.last_used_at.getTime() > 5 * 60_000) {
      await agentDb(db).updateTable('personal_token').set({ last_used_at: new Date() }).where('id', '=', t.id).execute();
    }
  });
  app.addHook('onResponse', async (req, reply) => {
    const t = req.agentToken;
    // The agent limit logs its own 429; a route's own limit (also 429) is logged here.
    if (!t || req.agentChannel === 'mcp' || req.agentLimited) return;
    logCall(db, req, t, reply.statusCode);
  });
}

function logCall(db: Db, req: FastifyRequest, t: PersonalToken, status: number) {
  const channel = req.headers[INTERNAL_HEADER] === internalSecret ? 'mcp' : 'rest';
  // The route pattern, never the URL: no ids or query in the log.
  const operation = `${req.method} ${(req.routeOptions.url ?? '?').replace(/^\/api\/v1/, '')}`.slice(0, 200);
  agentDb(db).insertInto('agent_call').values({ organization_id: t.organization_id, token_id: t.id, operation, channel, status }).execute().catch((err: unknown) => req.log.error(err, 'agent call log failed'));
}

export async function pruneAgentCalls(db: Db) {
  await agentDb(db).deleteFrom('agent_call').where('at', '<', new Date(Date.now() - 90 * 86_400_000)).execute();
}

/** The owner's view: tokens with their last calls (the call log is the user's own). */
export async function tokenList(db: Db, owner: { organizationId: string; userId: string }, only?: string) {
  const adb = agentDb(db);
  let q = adb.selectFrom('personal_token').selectAll().where('organization_id', '=', owner.organizationId).where('user_id', '=', owner.userId);
  if (only) q = q.where('id', '=', only);
  // Every live token (at most ten) always shows, so it can be revoked; of the history only the last twenty.
  const live = await q.where('revoked_at', 'is', null).where('expires_at', '>', new Date()).orderBy('created_at', 'desc').execute();
  const past = await q.where((eb) => eb.or([eb('revoked_at', 'is not', null), eb('expires_at', '<=', new Date())])).orderBy('created_at', 'desc').limit(20).execute();
  const tokens = [...live, ...past];
  const ids = tokens.map((t) => t.id);
  // The last 20 calls per token and the 24-hour count, per token in SQL (a busy token must not hide the others).
  const calls = ids.length
    ? (await sql<{ token_id: string; at: Date; operation: string; channel: 'rest' | 'mcp'; status: number }>`
        select c.token_id, c.at, c.operation, c.channel, c.status from unnest(${ids}::uuid[]) as t(id)
        cross join lateral (select * from agent_call where token_id = t.id order by at desc, id desc limit 20) c`.execute(db)).rows
    : [];
  const counts = new Map(ids.length ? (await adb.selectFrom('agent_call').select(['token_id', sql<number>`count(*)::int`.as('n')]).where('token_id', 'in', ids).where('at', '>', new Date(Date.now() - 86_400_000)).groupBy('token_id').execute()).map((r) => [r.token_id, r.n]) : []);
  return tokens.map((t) => ({
    id: t.id,
    name: t.name,
    prefix: t.prefix,
    access: t.access,
    modules: t.cap ? Object.keys(t.cap) : null,
    viaOAuth: t.audience === 'mcp',
    expiresAt: t.expires_at.toISOString(),
    lastUsedAt: t.last_used_at?.toISOString() ?? null,
    revoked: t.revoked_at !== null,
    createdAt: t.created_at.toISOString(),
    calls24h: counts.get(t.id) ?? 0,
    recentCalls: calls.filter((c) => c.token_id === t.id).map((c) => ({ at: c.at.toISOString(), operation: c.operation, channel: c.channel, status: c.status })),
  }));
}

/** Counted under a lock so two requests cannot both take the last place. */
export async function lockOwner(tx: Db, owner: { organizationId: string; userId: string }) {
  await sql`select pg_advisory_xact_lock(hashtext(${`pat:${owner.organizationId}:${owner.userId}`}))`.execute(tx);
}

/**
 * At most MAX_ACTIVE live tokens per user. In demo mode the account is shared by every visitor: the oldest live
 * token goes instead of a refusal, so nobody can lock the next visitor out.
 */
export async function assertRoom(tx: Db, owner: { organizationId: string; userId: string }, demo = false) {
  await lockOwner(tx, owner);
  const adb = agentDb(tx);
  const live = await adb.selectFrom('personal_token').select('id').where('organization_id', '=', owner.organizationId).where('user_id', '=', owner.userId).where('revoked_at', 'is', null).where('expires_at', '>', new Date()).orderBy('created_at', 'asc').execute();
  if (live.length < MAX_ACTIVE) return [];
  if (!demo) throw new Problem(409, 'too-many-tokens', `Höchstens ${MAX_ACTIVE} aktive Tokens.`, 'Widerrufe zuerst ein altes.');
  const drop = live.slice(0, live.length - MAX_ACTIVE + 1).map((r) => r.id);
  await adb.updateTable('personal_token').set({ revoked_at: new Date() }).where('id', 'in', drop).execute();
  return drop;
}
