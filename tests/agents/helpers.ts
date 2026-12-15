import { expect } from 'vitest';
import type { testApp } from '../helpers.ts';

type App = Awaited<ReturnType<typeof testApp>>['app'];
export type ToolResult = { content: { type: string; text?: string; resource?: { mimeType: string; blob: string } }[]; isError?: boolean };

let rpcId = 0;
/** One JSON-RPC message to /mcp, as a Streamable HTTP client sends it. */
export async function rpc(app: App, token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    payload: { jsonrpc: '2.0', id: ++rpcId, method, params },
  });
  return { status: res.statusCode, headers: res.headers, body: res.body ? (res.headers['content-type']?.includes('json') ? res.json() : res.body) : null };
}

export const listed = async (app: App, token: string) => ((await rpc(app, token, 'tools/list')).body.result.tools as { name: string }[]).map((t) => t.name);
const meta = (tools: string[]) => tools.includes('call_operation');

/** The operations a token reaches: listed directly, or through the search tool when there are many. */
export async function names(app: App, token: string) {
  const tools = await listed(app, token);
  if (!meta(tools)) return tools;
  const r = (await rpc(app, token, 'tools/call', { name: 'search_operations', arguments: {} })).body.result as ToolResult;
  return (JSON.parse(r.content[0]!.text!) as { operation: string }[]).map((o) => o.operation);
}

/** Calls an operation the way an agent would: directly when listed, else through call_operation. */
export async function call(app: App, token: string, name: string, args: Record<string, unknown> = {}) {
  const viaMeta = meta(await listed(app, token));
  const r = await rpc(app, token, 'tools/call', viaMeta ? { name: 'call_operation', arguments: { operation: name, input: args } } : { name, arguments: args });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.result as ToolResult;
}

export const json = (r: ToolResult) => JSON.parse(r.content[0]!.text!) as Record<string, unknown> & unknown[];
