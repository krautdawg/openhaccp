import { afterAll, beforeEach, expect, it } from 'vitest';
import { setMailer } from '../src/server/mail/transport.ts';
import { client, reset, setupClub, testApp } from './helpers.ts';

// Own file (own app): the code request is rate-limited per app, and portal.test.ts already uses that budget.
const ctx = await testApp();
afterAll(() => ctx.close());
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:18025';

let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  setMailer(null);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
});

/** The sign-in link of the n-th code mail to an address (mails go out after the response). */
async function mailedLink(to: string, n: number) {
  for (let i = 0; i < 40; i++) {
    const m = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()).messages as { ID: string }[];
    if (m.length >= n) return new URLSearchParams(String((await (await fetch(`${MAILPIT}/api/v1/message/${m[0]!.ID}`)).json()).Text).match(/\/portal\/anmelden#(\S+)/)![1]);
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no mail to ${to}`);
}
const post = (url: string, payload: object) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, payload });

it('adds auto=1 to the mailed link only when the club turned on sign-in by link; the code still needs the POST', async () => {
  await admin.post('/members', { lastName: 'Link', email: 'link@example.org', joinDate: '2024-01-01' });
  await post('/portal/auth/request-code', { email: 'link@example.org' });
  expect((await mailedLink('link@example.org', 1)).has('auto')).toBe(false);
  expect((await admin.patch('/organization', { portalMagicLink: true })).body.portalMagicLink).toBe(true);
  await post('/portal/auth/request-code', { email: 'link@example.org' });
  const params = await mailedLink('link@example.org', 2);
  expect(params.get('auto')).toBe('1');
  // Nothing signs in by GET; the code from the link works once the page sends it.
  expect((await post('/portal/auth/verify', { email: 'link@example.org', code: params.get('code')! })).statusCode).toBe(200);
});
