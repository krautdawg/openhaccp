import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 } });

test('plan on a phone: build a check, create a unit and assign it, change a limit', async ({ page }) => {
  await signIn(page);

  // A new check from scratch: the category fills in a temperature field with the unit's limit.
  await page.goto('/app/plan/vorlagen');
  await page.getByRole('link', { name: /Neue Vorlage|Erste Vorlage bauen/ }).first().click();
  const tpl = page.getByRole('dialog', { name: 'Neue Vorlage' });
  await tpl.getByLabel('Name').fill('Kühltemperatur morgens');
  await tpl.getByLabel('Art der Kontrolle').selectOption('chill');
  await expect(tpl.getByRole('listitem', { name: 'Feld 1: Temperatur' })).toBeVisible();
  await page.getByRole('button', { name: 'Vorlage speichern' }).click();
  await expect(page.getByRole('dialog', { name: 'Kühltemperatur morgens' })).toContainText('Version 1');
  await page.getByRole('dialog', { name: 'Kühltemperatur morgens' }).getByRole('button', { name: 'Schließen' }).click();

  // A unit with the mince profile, measured with that check.
  await page.getByRole('navigation', { name: 'Plan' }).getByRole('link', { name: 'Geräte' }).click();
  await page.getByRole('link', { name: /Neues Gerät|Erstes Gerät anlegen/ }).first().click();
  const eq = page.getByRole('dialog', { name: 'Neues Gerät' });
  await eq.getByLabel('Name').fill('Fleischkühlung');
  await eq.getByLabel('Grenzwert').selectOption('mince');
  await expect(eq).toContainText('Tier-LMHV Anlage 5');
  await eq.getByRole('checkbox', { name: 'Kühltemperatur morgens' }).check();
  await eq.getByRole('button', { name: 'Gerät anlegen' }).click();
  const units = page.getByRole('list', { name: 'Geräte' });
  await expect(units).toContainText('Fleischkühlung');
  await expect(units).toContainText('höchstens 2,0 °C');
  await expect(units).toContainText('1 Vorlage');

  // A statutory limit refuses to get looser and names its basis; a stricter value becomes version 2.
  await page.getByRole('navigation', { name: 'Plan' }).getByRole('link', { name: 'Grenzwerte' }).click();
  await page.getByRole('link', { name: /Hackfleisch/ }).click();
  const lp = page.getByRole('dialog', { name: 'Hackfleisch' });
  await lp.getByLabel('Höchstens (°C)').fill('4');
  await lp.getByLabel('Begründung').fill('Probe');
  await lp.getByRole('button', { name: 'Als neue Version speichern' }).click();
  await expect(lp.getByRole('alert')).toContainText('Tier-LMHV Anlage 5');
  await lp.getByLabel('Höchstens (°C)').fill('1,5');
  await lp.getByLabel('Begründung').fill('Strenger für offene Ware');
  await lp.getByRole('button', { name: 'Als neue Version speichern' }).click();
  await expect(lp).toContainText('Version 2: höchstens 1,5 °C');
});
