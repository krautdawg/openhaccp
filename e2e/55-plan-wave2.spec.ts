import { expect, test } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { createDb } from '../src/server/db.ts';
import { ADMIN, signIn } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 } });

/** A station account for the wall tablet, written to the database because accounts are another lane's screen. */
async function stationAccount() {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const org = (await db.selectFrom('app_user').select('organization_id').where('email', '=', ADMIN.email).executeTakeFirstOrThrow()).organization_id;
    if (await db.selectFrom('app_user').select('id').where('email', '=', 'tablet-markthalle@example.org').executeTakeFirst()) return;
    const role = await db.selectFrom('role').select('id').where('organization_id', '=', org).where('builtin_key', '=', 'station').executeTakeFirstOrThrow();
    const u = await db.insertInto('app_user').values({ organization_id: org, email: 'tablet-markthalle@example.org', name: 'Tablet Markthalle', password_hash: await hashPassword('ein-sehr-langes-passwort') }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('role_grant').values({ organization_id: org, user_id: u.id, role_id: role.id }).execute();
  } finally {
    await db.destroy();
  }
}

test('second site with an area and a unit, copy the unit, bind a station to the site (390 px)', async ({ page }) => {
  await signIn(page);
  const plan = page.getByRole('navigation', { name: 'Plan' });

  // A second site.
  await page.goto('/app/plan/standorte');
  await page.getByRole('link', { name: 'Neuer Standort' }).click();
  const site = page.getByRole('dialog', { name: 'Neuer Standort' });
  await site.getByLabel('Name').fill('Markthalle');
  await site.getByLabel('Ort').fill('Berlin');
  await site.getByRole('button', { name: 'Standort anlegen' }).click();
  await expect(page.getByRole('list', { name: 'Standorte' })).toContainText('Markthalle');
  await expect(page.getByRole('list', { name: 'Standorte' })).toContainText('Standard');

  // An area of that site.
  await plan.getByRole('link', { name: 'Bereiche' }).click();
  await page.getByRole('button', { name: 'Bereich in Markthalle' }).click();
  const area = page.getByRole('dialog', { name: 'Neuer Bereich' });
  await area.getByLabel('Name').fill('Theke');
  await area.getByLabel('Farbe (optional)').selectOption('green');
  await area.getByRole('button', { name: 'Bereich anlegen' }).click();
  await expect(page.getByRole('list', { name: 'Bereiche Markthalle' })).toContainText('Farbe Grün');

  // A unit at the second site, in that area.
  await plan.getByRole('link', { name: 'Geräte' }).click();
  await page.getByRole('link', { name: /Neues Gerät|Erstes Gerät anlegen/ }).first().click();
  const eq = page.getByRole('dialog', { name: 'Neues Gerät' });
  await eq.getByLabel('Name').fill('Kühltheke');
  await eq.getByLabel('Standort', { exact: true }).selectOption({ label: 'Markthalle' });
  await eq.getByLabel('Bereich').selectOption({ label: 'Theke' });
  await eq.getByLabel('Grenzwert').selectOption('chilled');
  await eq.getByRole('button', { name: 'Gerät anlegen' }).click();
  const units = page.getByRole('list', { name: 'Geräte' });
  await expect(units).toContainText('Markthalle · Theke');

  // Copy it: same site, area and limit, new name.
  await units.getByRole('link', { name: /Kühltheke/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Kühltheke' });
  await sheet.getByRole('button', { name: 'Gerät kopieren' }).click();
  await expect(sheet.getByLabel('Name der Kopie')).toHaveValue('Kühltheke (Kopie)');
  await sheet.getByRole('button', { name: 'Kopie anlegen' }).click();
  const copy = page.getByRole('dialog', { name: 'Kühltheke (Kopie)' });
  await expect(copy.getByLabel('Bereich')).toHaveValue(/.+/);
  await copy.getByRole('button', { name: 'Schließen' }).click();
  await expect(units.getByRole('link', { name: /Kühltheke \(Kopie\)/ })).toContainText('Markthalle · Theke');

  // The wall tablet works at the Markthalle, in German and Turkish.
  await stationAccount();
  await page.goto('/app/einstellungen/stationen');
  await page.getByRole('button', { name: 'Tablet Markthalle einstellen' }).click();
  const form = page.getByRole('form', { name: 'Station Tablet Markthalle einstellen' });
  await form.getByLabel('Standort').selectOption({ label: 'Markthalle' });
  await form.getByRole('checkbox', { name: 'Türkçe' }).check();
  await form.getByLabel('Startsprache').selectOption('tr');
  await form.getByRole('button', { name: 'Speichern' }).click();
  const row = page.getByRole('list', { name: 'Stationen' });
  await expect(row).toContainText('Markthalle');
  await expect(row).toContainText('Deutsch, Türkçe · startet auf Türkçe');
});
