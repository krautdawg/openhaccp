import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BRAND } from '../../shared/brand.ts';
import { LANG_COOKIE, type UiLang } from '../../shared/lang.ts';
import { actorFromRequest } from '../auth/session.ts';
import { msg } from '../lang/index.ts';
import { AGENT_HIDDEN_PATHS, AGENT_IF_MATCH_PATHS, level, type Actor } from '../policy.ts';
import { hostBase } from './oauth.ts';
import { INTERNAL_HEADER, internalSecret, moduleOfTag, type PersonalToken } from './tokens.ts';

/**
 * Remote MCP server at POST /mcp (decision D16, ported from OpenVerein). Stateless: one server and transport per
 * request. Every tool is one API operation (name = operationId) and runs as an in-process call of that same route with
 * the caller's token, so authorisation, validation, idempotency, audit, log and limit happen exactly where the web
 * app's requests go. A tool can never do more than the API. Product-neutral (chassis): names and guide come from
 * BRAND and the agents catalog; the product's hidden paths from policy.ts.
 */
export const MCP_PATH = '/mcp';

declare module 'fastify' {
  interface FastifyContextConfig {
    mcp?: boolean;
  }
}
const PDF_MAX = 5 * 1024 * 1024;
/** Above this many operations the list would swamp the agent's context: it gets three tools to search, describe and call them. */
const DIRECT_MAX = 60;
const TEXT_MAX = 1024 * 1024;

interface OpenApiOp { operationId?: string; summary?: string; tags?: string[]; security?: unknown[]; parameters?: { name: string; in: string; required?: boolean; schema?: object; description?: string }[]; requestBody?: { required?: boolean; content?: Record<string, { schema?: object }> } }
export interface Tool { name: string; method: string; path: string; description: string; tag: string | null; inputSchema: { type: 'object'; properties: Record<string, object>; required: string[] }; pathParams: string[]; queryParams: string[]; hasBody: boolean }

// Not for agents: sign-in and token management (people only), setup, the operator API, unsubscribe links, the language switch,
// stored files and the exports of everything (a person, the organisation).
const EXCLUDED = /^\/(auth\/(?!me$)|setup$|operator\/|personal-tokens|oauth\/|unsubscribe|language$|files(\/\{[^}]+\}\/(versions|content))?$|persons\/\{[^}]+\}\/export$|exports\/full)/;

/** All operations of the OpenAPI document as tools (computed once). */
export function toolsFrom(doc: { paths: Record<string, Record<string, OpenApiOp>> }): Tool[] {
  const tools: Tool[] = [];
  for (const [fullPath, methods] of Object.entries(doc.paths)) {
    const path = fullPath.replace(/^\/api\/v1/, '');
    if (EXCLUDED.test(path) || AGENT_HIDDEN_PATHS.test(path)) continue;
    for (const [method, op] of Object.entries(methods)) {
      if (!op.operationId || method === 'head' || method === 'options') continue;
      // Public routes (health, config, inspector links) need no agent.
      if (op.security?.length === 0) continue;
      const properties: Record<string, object> = {};
      const required: string[] = [];
      const pathParams: string[] = [];
      const queryParams: string[] = [];
      for (const p of op.parameters ?? []) {
        if (p.in !== 'path' && p.in !== 'query') continue;
        properties[p.name] = { ...(p.schema ?? { type: 'string' }), ...(p.description ? { description: p.description } : {}) };
        if (p.in === 'path') {
          pathParams.push(p.name);
          required.push(p.name);
        } else {
          queryParams.push(p.name);
          if (p.required) required.push(p.name);
        }
      }
      const body = op.requestBody?.content?.['application/json']?.schema;
      if (body) {
        properties.body = { ...body, description: 'JSON body of the request' };
        if (op.requestBody?.required) required.push('body');
      }
      if (method === 'patch' || (method === 'post' && AGENT_IF_MATCH_PATHS.test(path))) properties.ifMatch = { type: 'string', description: 'Version from the last answer (ETag or version). Without it the API answers 428 with the current version; * overwrites on purpose.' };
      if (method === 'post') properties.idempotencyKey = { type: 'string', maxLength: 200, description: 'Your own key for retries: the same key on a retry returns the first answer instead of writing twice.' };
      tools.push({
        name: op.operationId,
        method: method.toUpperCase(),
        path,
        description: `${op.summary ?? ''} (${method.toUpperCase()} ${path})`.trim(),
        tag: op.tags?.[0] ?? null,
        inputSchema: { type: 'object', properties, required },
        pathParams,
        queryParams,
        hasBody: !!body,
      });
    }
  }
  return tools;
}

/** What this token may see in tools/list: what its (capped) rights reach. The route still decides every call. */
export function visibleTools(tools: Tool[], t: PersonalToken, actor: Actor | null) {
  if (!actor) return [];
  return tools.filter((tool) => {
    const writes = tool.method !== 'GET';
    if (t.access === 'read' && writes) return false;
    const module = moduleOfTag(tool.tag);
    // Routes outside the modules are closed to a module-limited token.
    if (!module) return !t.cap || tool.name === 'getAuthMe';
    return writes ? level(actor, module) === 'write' : level(actor, module) !== 'none';
  });
}

/** The guide for agents in the request's language: the chassis part, then the product's own part. */
export const guide = (lang: UiLang) => `# ${BRAND.name}: ${msg(lang, 'agents.mcp.guideTitle')}\n\n${msg(lang, 'agents.mcp.guide')}\n\n${msg(lang, 'agents.mcp.productGuide')}\n`;

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });

const metaTools = (lang: UiLang) => [
  { name: 'search_operations', description: msg(lang, 'agents.mcp.searchTool', { product: BRAND.name }), inputSchema: { type: 'object', properties: { query: { type: 'string', description: msg(lang, 'agents.mcp.searchQuery') } } }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'describe_operation', description: msg(lang, 'agents.mcp.describeTool'), inputSchema: { type: 'object', properties: { operation: { type: 'string' } }, required: ['operation'] }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'call_operation', description: msg(lang, 'agents.mcp.callTool'), inputSchema: { type: 'object', properties: { operation: { type: 'string' }, input: { type: 'object' } }, required: ['operation'] }, annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } },
];

/** Operations whose name, path, area or summary contain every word of the query (case-insensitive). */
export function search(tools: Tool[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tools
    .filter((t) => words.every((w) => `${t.name} ${t.path} ${t.tag ?? ''} ${t.description}`.toLowerCase().includes(w)))
    // Without a keyword every operation, so the agent sees the whole map once.
    .slice(0, words.length ? 80 : undefined)
    .map((t) => ({ operation: t.name, area: t.tag, description: t.description }));
}

/** Executes one tool as a call of its API route, with the caller's token, from the caller's address. */
async function callTool(app: FastifyInstance, req: FastifyRequest, tool: Tool, args: Record<string, unknown>) {
  const lang = req.uiLang;
  let url = tool.path;
  for (const p of tool.pathParams) {
    const v = String(args[p] ?? '');
    // Dot segments would be normalised away and hit another route.
    if (!v || v === '.' || v === '..') return { content: [{ type: 'text' as const, text: msg(lang, 'agents.mcp.badParam', { name: p }) }], isError: true };
    url = url.replace(`{${p}}`, encodeURIComponent(v));
  }
  const query = new URLSearchParams();
  for (const q of tool.queryParams) {
    const v = args[q];
    if (v === undefined || v === null) continue;
    for (const x of Array.isArray(v) ? v : [v]) query.append(q, String(x));
  }
  const qs = query.toString();
  const res = await app.inject({
    method: tool.method as 'GET',
    url: `/api/v1${url}${qs ? `?${qs}` : ''}`,
    remoteAddress: req.ip,
    headers: {
      ...(req.headers.host ? { host: req.headers.host } : {}),
      authorization: req.headers.authorization!,
      [INTERNAL_HEADER]: internalSecret,
      // Problems come back in the language of the outer request.
      cookie: `${LANG_COOKIE}=${lang}`,
      // The agent's own key makes a retried tool call replay the first answer (no double write).
      ...(tool.method === 'POST' ? { 'idempotency-key': typeof args.idempotencyKey === 'string' && args.idempotencyKey ? args.idempotencyKey : randomUUID() } : {}),
      // No default: without a version the API answers 428 with the current one, so a stale agent cannot overwrite a person's edit.
      ...(tool.inputSchema.properties.ifMatch && typeof args.ifMatch === 'string' ? { 'if-match': args.ifMatch } : {}),
      // Every write is JSON (the API refuses anything else), a DELETE without body too.
      ...(tool.method !== 'GET' ? { 'content-type': 'application/json' } : {}),
    },
    ...(tool.method !== 'GET' ? { payload: JSON.stringify(args.body ?? {}) } : {}),
  });
  const type = String(res.headers['content-type'] ?? '');
  if (res.statusCode >= 400) {
    const wait = res.headers['retry-after'];
    return { content: [{ type: 'text' as const, text: `HTTP ${res.statusCode}${wait ? ` (retry-after ${wait} s)` : ''}\n${res.body}` }], isError: true };
  }
  if (type.startsWith('application/pdf')) {
    if (res.rawPayload.length > PDF_MAX) return { content: [{ type: 'text' as const, text: msg(lang, 'agents.mcp.pdfTooLarge') }], isError: true };
    return { content: [{ type: 'resource' as const, resource: { uri: `${BRAND.name.toLowerCase()}:/${url}`, mimeType: 'application/pdf', blob: res.rawPayload.toString('base64') } }] };
  }
  const textual = !type || type.includes('json') || type.startsWith('text/') || type.includes('xml') || type.includes('svg');
  if (!textual) return { content: [{ type: 'text' as const, text: msg(lang, 'agents.mcp.binary', { type, bytes: res.rawPayload.length }) }] };
  if (res.rawPayload.length > TEXT_MAX) return { content: [{ type: 'text' as const, text: msg(lang, 'agents.mcp.textTooLarge') }], isError: true };
  return { content: [{ type: 'text' as const, text: res.body || `HTTP ${res.statusCode}` }] };
}

export function registerMcp(app: FastifyInstance) {
  let all: Tool[] | undefined;
  const tools = () => (all ??= toolsFrom(app.swagger() as never));
  const guideUri = `${BRAND.name.toLowerCase()}://agents.md`;

  // Every 401 at /mcp carries the way to OAuth (RFC 9728), also a revoked or expired token refused before the handler.
  app.addHook('onSend', async (req, reply, payload) => {
    if (reply.statusCode === 401 && req.routeOptions.config?.mcp && !reply.hasHeader('www-authenticate')) {
      const { base } = await hostBase(app.db, req);
      reply.header('www-authenticate', `Bearer error="invalid_token", resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);
    }
    return payload;
  });

  const unauthorized = async (req: FastifyRequest, reply: FastifyReply) => {
    const { base } = await hostBase(app.db, req);
    reply.header('www-authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);
    return reply.status(401).type('application/problem+json').send({ type: `${BRAND.problemBase}unauthenticated`, title: msg(req.uiLang, 'agents.mcp.noToken'), status: 401, detail: msg(req.uiLang, 'agents.mcp.noTokenDetail') });
  };

  app.post(MCP_PATH, { config: { mcp: true }, bodyLimit: 64 * 1024, schema: { hide: true } }, async (req, reply) => {
    const t = req.agentToken;
    // One request, one message: a JSON-RPC batch would fan out many calls at once.
    if (Array.isArray(req.body)) return reply.status(400).send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'No batches: one message per request.' } });
    if (!t) return unauthorized(req, reply);
    // /mcp is outside /api, where the actor hook runs: resolve it here, the same way.
    const actor = await actorFromRequest(app.db, req, reply);
    if (actor?.uiLanguage) req.uiLang = actor.uiLanguage;
    const lang = req.uiLang;
    const visible = visibleTools(tools(), t, actor);
    // The list spares the agent what it cannot use; a call of any operation still goes to its route, which decides (403).
    const byName = new Map(tools().map((x) => [x.name, x]));
    const server = new Server({ name: BRAND.name.toLowerCase(), version: '1.0.0' }, { capabilities: { tools: {}, resources: {} }, instructions: guide(lang) });
    const direct = visible.length <= DIRECT_MAX;
    const listed = direct
      ? visible.map((x) => ({ name: x.name, description: x.description, inputSchema: x.inputSchema, annotations: { readOnlyHint: x.method === 'GET', destructiveHint: x.method === 'DELETE', openWorldHint: false } }))
      : metaTools(lang);
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listed }));
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      const args = (r.params.arguments ?? {}) as Record<string, unknown>;
      const unknown = (name: unknown) => ({ content: [{ type: 'text' as const, text: msg(lang, 'agents.mcp.unknownTool', { name: String(name) }) }], isError: true });
      if (!direct && r.params.name === 'search_operations') return text(JSON.stringify(search(visible, String(args.query ?? '')), null, 1));
      if (!direct && r.params.name === 'describe_operation') {
        const tool = byName.get(String(args.operation));
        return tool ? text(JSON.stringify({ operation: tool.name, description: tool.description, input: tool.inputSchema })) : unknown(args.operation);
      }
      if (!direct && r.params.name === 'call_operation') {
        const tool = byName.get(String(args.operation));
        return tool ? callTool(app, req, tool, (args.input ?? {}) as Record<string, unknown>) : unknown(args.operation);
      }
      const tool = byName.get(r.params.name);
      return tool ? callTool(app, req, tool, args) : unknown(r.params.name);
    });
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [{ uri: guideUri, name: msg(lang, 'agents.mcp.guideTitle'), mimeType: 'text/markdown' }] }));
    server.setRequestHandler(ReadResourceRequestSchema, async (r) => ({ contents: r.params.uri === guideUri ? [{ uri: r.params.uri, mimeType: 'text/markdown', text: guide(lang) }] : [] }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.raw.setHeader('x-content-type-options', 'nosniff'); // the app's onSend hook does not run on a hijacked reply
    reply.hijack();
    // shortcut: a client that goes away does not cancel inner calls already running (inject has no abort); they finish like a dropped browser request.
    reply.raw.on('close', () => void server.close().catch(() => undefined));
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      req.log.error(err, 'mcp request failed');
      if (!reply.raw.headersSent) reply.raw.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error.' } }));
    }
  });
  // Stateless: no event stream to open, no session to end.
  for (const method of ['GET', 'DELETE'] as const) {
    app.route({ method, url: MCP_PATH, config: { mcp: true }, schema: { hide: true }, handler: async (_req, reply) => reply.status(405).header('allow', 'POST').send() });
  }
}
