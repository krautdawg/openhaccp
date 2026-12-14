import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, waitText } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { decrypt } from '../src/server/crypto.ts';
import { issueLoginCode } from '../src/server/routes/portal.ts';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
});

const inject = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) => ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, payload });
/** Signs in with a code issued directly (no mail round trip). */
async function signIn(email: string) {
  const org = await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow();
  const code = await issueLoginCode(ctx.db, org.id, email, null);
  const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/portal/auth/verify', payload: { email, code } });
  expect(r.statusCode, r.body).toBe(200);
  return String(r.headers['set-cookie']).split(';')[0]!;
}
const upload = (cookie: string, type = 'image/jpeg', bytes = Buffer.from('\xff\xd8\xff photo')) =>
  ctx.app.inject({ method: 'POST', url: '/api/v1/portal/expenses/files?name=bon.jpg', headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-type': type }, payload: bytes });

describe('portal fixes from the persona run', () => {
  it('serves an invoice with many lines as PDF in the portal', async () => {
    const m = (await admin.post('/members', { firstName: 'Noah', lastName: 'Nachzahler', email: 'noah@example.org', joinDate: '2018-01-01' })).body;
    const lines = Array.from({ length: 30 }, (_, i) => ({ text: `Mitgliedsbeitrag ${1997 + i}`, unitCents: 9600 }));
    const d = await admin.post('/invoices', { memberId: m.id, lines });
    expect((await admin.post(`/invoices/${d.body.id}/issue`, {})).status).toBe(200);
    const cookie = await signIn('noah@example.org');
    const pdf = await inject('GET', `/portal/invoices/${d.body.id}/pdf`, cookie);
    expect(pdf.statusCode, pdf.body.slice(0, 300)).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('opens the membership certificate in the browser instead of a silent download', async () => {
    const m = (await admin.post('/members', { firstName: 'Cem', lastName: 'Certo', email: 'cem@example.org', joinDate: '2024-01-01' })).body;
    const r = await inject('GET', `/portal/members/${m.id}/certificate.pdf`, await signIn('cem@example.org'));
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^inline;/);
  });

  it('says how long to wait after too many code requests, and the wait is at most a minute', async () => {
    const app = await buildApp(ctx.db, { serveWeb: false });
    try {
      const ask = () => app.inject({ method: 'POST', url: '/api/v1/portal/auth/request-code', payload: { email: 'viele@example.org' } });
      for (let i = 0; i < 10; i++) expect((await ask()).statusCode).toBe(200);
      const r = await ask();
      expect(r.statusCode).toBe(429);
      expect(r.json().title).toBe('Zu viele Anfragen.');
      expect(r.json().detail).toMatch(/^Bitte warte noch \d+ Sekunden? und versuch es dann noch einmal\.$/);
      expect(Number(r.json().detail.match(/\d+/)[0])).toBeLessThanOrEqual(60);
    } finally {
      await app.close();
    }
    expect(waitText(550_000)).toBe('10 Minuten');
    expect(waitText(1)).toBe('1 Sekunde');
    expect(waitText(60_000)).toBe('60 Sekunden');
  });

  it('refunds to the account of the own mandate without sending an IBAN, and refuses without a mandate', async () => {
    const m = (await admin.post('/members', { firstName: 'Clara', lastName: 'Fischer', email: 'clara@example.org', joinDate: '2024-01-01' })).body;
    expect((await admin.post(`/members/${m.id}/mandates`, { signedOn: '2024-01-15', accountHolder: 'Clara Fischer', iban: 'DE89370400440532013000' })).status).toBe(201);
    const other = (await admin.post('/members', { firstName: 'Olga', lastName: 'Ohne', email: 'olga@example.org', joinDate: '2024-01-01' })).body;
    const cookie = await signIn('clara@example.org');
    const me = (await inject('GET', '/portal/me', cookie)).json();
    expect(me.members[0].mandate).toMatchObject({ ibanLast4: '3000', accountHolder: 'Clara Fischer' });

    const claim = { memberId: m.id, purpose: '2 Volleybälle', spentOn: '2026-03-02', amountCents: 2380, payout: 'mandate', fileId: (await upload(cookie)).json().id };
    const sub = await inject('POST', '/portal/expenses', cookie, claim);
    expect(sub.statusCode, sub.body).toBe(201);
    const row = await ctx.db.selectFrom('expense_claim').select(['account_holder', 'iban_encrypted']).where('id', '=', sub.json().id).executeTakeFirstOrThrow();
    expect(row.account_holder).toBe('Clara Fischer');
    expect(decrypt(row.iban_encrypted)).toBe('DE89370400440532013000');
    const log = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'expense_claim.submitted').executeTakeFirstOrThrow();
    expect(log.diff).toMatchObject({ payout: [null, 'mandate'] });

    // Without a mandate the member must enter an account; a claim for someone else's membership is not possible.
    const olga = await signIn('olga@example.org');
    const noMandate = await inject('POST', '/portal/expenses', olga, { ...claim, memberId: other.id, fileId: (await upload(olga)).json().id });
    expect(noMandate.statusCode).toBe(409);
    expect(noMandate.json().type).toMatch(/no-mandate/);
    expect((await inject('POST', '/portal/expenses', olga, { ...claim, fileId: (await upload(olga)).json().id })).statusCode).toBe(404);
    // Another account still needs holder and IBAN.
    const missing = await inject('POST', '/portal/expenses', olga, { ...claim, memberId: other.id, payout: 'other', fileId: (await upload(olga)).json().id });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().errors.map((e: { field: string }) => e.field).sort()).toEqual(['accountHolder', 'iban']);
  });

  it('takes a portal receipt in the demo but stores a stand-in, and keeps other uploads locked', async () => {
    const m = (await admin.post('/members', { firstName: 'Dana', lastName: 'Demo', email: 'dana@example.org', joinDate: '2024-01-01' })).body;
    const cookie = await signIn('dana@example.org');
    config.demoMode = true;
    try {
      expect((await upload(cookie, 'text/html')).statusCode).toBe(415);
      const up = await upload(cookie);
      expect(up.statusCode, up.body).toBe(201);
      const file = await ctx.db.selectFrom('file').select(['mime_type', 'name', 'sha256']).where('id', '=', up.json().id).executeTakeFirstOrThrow();
      expect(file).toMatchObject({ mime_type: 'application/pdf', name: 'Musterbeleg (Demo).pdf' });
      const sub = await inject('POST', '/portal/expenses', cookie, { memberId: m.id, purpose: 'Bälle', spentOn: '2026-03-02', amountCents: 2380, accountHolder: 'Dana Demo', iban: 'DE02120300000000202051', fileId: up.json().id });
      expect(sub.statusCode, sub.body).toBe(201);
      const raw = await ctx.app.inject({ method: 'POST', url: '/api/v1/receipts/files', headers: { cookie, 'content-type': 'application/octet-stream' }, payload: 'x' });
      expect(raw.statusCode).toBe(403);
    } finally {
      config.demoMode = false;
    }
  });
});
