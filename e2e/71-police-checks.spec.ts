import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('police checks: a group requires one, the overview flags it, the board records the inspection', async ({ page }) => {
  await signIn(page);
  const h = () => ({ 'idempotency-key': randomUUID() });
  const code = `J${Date.now().toString(36).slice(-6)}`;
  const g = await (await page.request.post('/api/v1/groups', { headers: h(), data: { name: `Jugendtraining ${code}`, shortCode: code } })).json();
  const m = await (await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Tina', lastName: `Trainerin${code}`, joinDate: '2024-01-01', email: 'tina@example.org' } })).json();
  await page.request.post('/api/v1/group-memberships', { headers: h(), data: { memberId: m.id, groupId: g.id, validFrom: '2024-01-01' } });

  // The group sheet switches the requirement on.
  await page.goto(`/gruppen/${g.id}`);
  await page.getByLabel('Alle in dieser Gruppe brauchen ein erweitertes Führungszeugnis').click();
  await expect(page.getByLabel('Alle in dieser Gruppe brauchen ein erweitertes Führungszeugnis')).toBeChecked();

  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Jetzt dran' })).toContainText(/Führungszeugnis(se)? (fehlt|fehlen)/);

  await page.goto('/fuehrungszeugnisse?status=missing');
  const row = page.getByRole('row', { name: new RegExp(`Trainerin${code}`) });
  await expect(row).toContainText('Fehlt');
  await row.click();
  await expect(page.getByRole('list', { name: 'Hinweise' })).toContainText(`Erweitertes Führungszeugnis fehlt (nötig in Jugendtraining ${code}).`);
  await page.getByRole('button', { name: 'Einsicht festhalten' }).click();
  const form = page.getByRole('form', { name: 'Einsicht festhalten' });
  await expect(form).toContainText('Mach keine Kopie');
  await form.getByLabel('Ausgestellt am').fill(new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10));
  await form.getByLabel('Eingesehen von').fill('Erika Vorstand');
  await form.getByRole('button', { name: 'Einsicht speichern' }).click();
  await expect(page.getByRole('list', { name: 'Einsichten' })).toContainText('Kein Eintrag nach § 72a');
  await expect(page.getByRole('list', { name: 'Hinweise' })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Gültig/ }).click();
  await expect(page.getByRole('row', { name: new RegExp(`Trainerin${code}`) })).toContainText('Gültig');

  // Switched off, the group no longer keeps the record: the member sheet says when it goes.
  await page.request.patch(`/api/v1/groups/${g.id}`, { headers: h(), data: { requiresPoliceCheck: false } });
  await page.goto(`/mitglieder/${m.id}`);
  await expect(page.getByText('Diese Person ist in keiner Gruppe mit Pflicht. Die Einsichten werden drei Monate nach')).toBeVisible();
});
