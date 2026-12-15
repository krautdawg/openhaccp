import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { ADMIN, saveAdmin, signIn } from './helpers.ts';

test('agents: create a token in the settings, list the tools over MCP, see the call, disconnect', async ({ page }) => {
  await signIn(page);
  // A token needs a fresh second factor: set one up when run alone, else confirm it via the API (no dialog).
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  if (!me.mfa.enrolled) {
    const { secret } = await (await page.request.post('/api/v1/auth/totp/setup', { data: { password: ADMIN.password } })).json();
    await page.request.post('/api/v1/auth/totp/enable', { data: { code: codeAt(secret, currentStep()) } });
    saveAdmin({ secret, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
  } else if (existsSync('test-results/.e2e-admin.json')) {
    const { secret } = JSON.parse(readFileSync('test-results/.e2e-admin.json', 'utf8')) as { secret: string };
    for (const off of [1, 2, 3]) if ((await page.request.post('/api/v1/auth/step-up', { data: { code: codeAt(secret, currentStep() + off) } })).ok()) break;
  }

  await page.goto('/app/einstellungen/agenten');
  await expect(page.getByRole('heading', { name: 'Mit Claude verbinden' })).toBeVisible();
  await expect(page.getByRole('status').or(page.locator('output'))).toContainText('/mcp');

  const form = page.getByRole('form', { name: 'Token für Skripte' });
  await form.getByLabel('Für welchen Agenten?').fill('E2E-Agent');
  await form.getByText('Nur lesen', { exact: true }).click();
  await form.getByRole('button', { name: 'Token erstellen' }).click();
  const token = (await page.getByTestId('agent-token').textContent())!.trim();
  expect(token).toMatch(/^ov_pat_/);

  const rpc = await page.request.post('/mcp', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  });
  expect(rpc.status()).toBe(200);
  const tools = ((await rpc.json()).result.tools as { name: string }[]).map((t) => t.name);
  expect(tools.length).toBeGreaterThan(0);
  // The calls of the tool behind it show up under the agent.
  await page.request.get('/api/v1/checks/today', { headers: { authorization: `Bearer ${token}` } });
  await page.reload();
  const ticket = page.getByRole('listitem').filter({ hasText: 'E2E-Agent' }).first();
  await expect(ticket.getByRole('list', { name: 'Letzte Aufrufe von E2E-Agent' })).toContainText('GET /checks/today');

  await ticket.getByRole('button', { name: 'E2E-Agent trennen' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'E2E-Agent' }).first()).toBeHidden();
  const after = await page.request.post('/mcp', { headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, data: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
  expect(after.status()).toBe(401);
});
