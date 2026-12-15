import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { runNotifications, sendNotifications } from '../src/server/notify/index.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:18125';

/** The test pack and a staff person linked to the admin, straight in the database (idempotent). */
async function kitchen(page: Page) {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const db = createDb(DB);
  try {
    const org: string = me.organization.id;
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: me.id, userId: me.id, name: me.name, organizationId: org, grants: await loadGrants(db, me.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    const user = await db.selectFrom('app_user').select('person_id').where('id', '=', me.id).executeTakeFirstOrThrow();
    if (!user.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', initials: 'EM', is_staff: true, kitchen_role: 'owner', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', me.id).execute();
    }
    const t = await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
    const eq = await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', 'Kühlschrank 1').executeTakeFirstOrThrow();
    return { chill: t.id, fridge: eq.id };
  } finally {
    await db.destroy();
  }
}

/** Waits for a mail to the admin whose subject contains `subject`, received after `since`. */
async function mailTo(subject: string, since: number) {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${ADMIN.email}`)}&limit=50`)).json() as { messages: { ID: string; Subject: string; Created: string }[] };
    const m = r.messages.find((x) => x.Subject.includes(subject) && Date.parse(x.Created) >= since - 2000);
    if (m) return (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { Subject: string; Text: string };
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`no mail "${subject}"`);
}

test('benachrichtigungen: a deviation alert and the test mail reach Mailpit; a kind can be switched off', async ({ page }) => {
  const k = await kitchen(page);
  const since = Date.now();
  const res = await page.request.post('/api/v1/checks/entries', {
    data: { templateId: k.chill, equipmentId: k.fridge, performedAt: new Date().toISOString(), values: { temp: 9.3, door_seal_ok: true }, correctiveAction: { text: 'Ware in den Kühlraum umgelagert, Regler geprüft' } },
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  expect(res.status(), await res.text()).toBe(201);

  // The five-minute loop, run once now.
  const db = createDb(DB);
  try {
    await runNotifications(db);
    await sendNotifications(db);
  } finally {
    await db.destroy();
  }
  const alert = await mailTo('Abweichung: Kühlschrank 1', since);
  expect(alert.Text).toContain('9,3 °C');
  expect(alert.Text).toContain('Ware in den Kühlraum umgelagert');
  expect(alert.Text).toContain('/benachrichtigungen/abmelden?t=');

  await page.goto('/app/einstellungen/benachrichtigungen');
  await expect(page.getByRole('heading', { name: 'Deine E-Mails' })).toBeVisible();
  await page.getByRole('button', { name: 'Test-E-Mail an mich' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Gesendet' })).toBeVisible();
  await mailTo('Test-E-Mail von', since);

  const report = page.getByRole('checkbox', { name: /Tagesbericht/ });
  await expect(report).toBeChecked();
  await report.uncheck();
  await expect(report).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Tagesbericht/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Abweichung sofort melden/ })).toBeChecked();
  await expect(page.getByRole('region', { name: 'Ausgang' })).toContainText('Abweichung: Kühlschrank 1');
});
