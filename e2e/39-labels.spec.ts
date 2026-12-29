import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

const GROUPS = ['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soy', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'];
const answers = (yes: Record<string, string[]> = {}) => Object.fromEntries(GROUPS.map((k) => [k, yes[k] ? { contains: true, names: yes[k] } : { contains: false }]));
const values = (v: Record<string, number>) => Object.fromEntries(['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt', 'fibre', 'polyols', 'alcohol', 'acids'].map((k) => [k, { state: 'value', amount: v[k] ?? 0 }]));
const source = { type: 'spec', note: 'Packung', date: '2026-12-01' };
test.use({ actionTimeout: 15_000 });

async function serious(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test('labels: ingredient, pasted recipe, label, release, print, new ingredient version, outdated', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  for (const data of [
    { name: 'Walnüsse', labelText: '[[Walnüsse]]', kind: 'plain', source, values: values({ fat: 65, saturates: 6, carbs: 10, sugars: 3, protein: 15 }), allergens: answers({ nuts: ['walnut'] }) },
    { name: 'Wasser', labelText: 'Wasser', kind: 'water', source, values: values({}), allergens: answers() },
    { name: 'Speisesalz', labelText: 'Speisesalz', kind: 'plain', source, values: values({ salt: 100 }), allergens: answers() },
  ]) expect((await page.request.post('/api/v1/labels/ingredients', { data })).status()).toBe(201);

  // Ingredient: values from the BLS, allergens unanswered, the word is highlighted by tapping it.
  await page.goto('/app/etiketten/zutaten/neu');
  await page.getByLabel('Name', { exact: true }).fill('Weizenmehl');
  await page.getByRole('list', { name: 'Treffer im BLS' }).getByRole('button', { name: /Weizen Mehl.*550/ }).first().click();
  await expect(page.getByText('Noch 14 Gruppen offen.')).toBeVisible();
  await page.getByRole('button', { name: 'Zutat speichern' }).click();
  await expect(page.getByText('Antworte mit Ja oder Nein.')).toHaveCount(14);
  await page.getByRole('radiogroup', { name: 'Glutenhaltiges Getreide' }).getByText('Ja').click();
  await expect(page.getByText('Antworte mit Ja oder Nein.')).toHaveCount(13);
  await page.getByRole('checkbox', { name: 'Weizen', exact: true }).check();
  await expect(page.getByText('Im Text ist „Weizen“ noch nicht hervorgehoben.')).toBeVisible();
  await page.getByRole('group', { name: /hervorheben/ }).getByRole('button', { name: 'Weizen', exact: true }).click();
  await expect(page.getByText('Im Text ist „Weizen“ noch nicht hervorgehoben.')).toBeHidden();
  await page.getByRole('button', { name: 'Alle offenen auf Nein' }).click();
  expect(await serious(page)).toEqual([]);
  await page.getByRole('button', { name: 'Zutat speichern' }).click();
  await expect(page.getByRole('heading', { name: 'Weizenmehl', level: 2 })).toBeVisible();

  // Recipe as text: kg becomes g, a spoon stays open and nothing is calculated until it is weighed.
  await page.goto('/app/etiketten/rezepte/neu');
  await page.getByLabel('Name des Rezepts').fill('Walnussbrot');
  await page.getByLabel('Rezept als Text einfügen').fill('1 kg Weizenmehl\n600 g Wasser\n200 g Walnüsse\n2 EL Speisesalz');
  await page.getByRole('button', { name: 'Text einlesen' }).click();
  await expect(page.getByLabel('Menge Weizenmehl in Gramm')).toHaveValue('1000');
  await expect(page.getByLabel('Menge Speisesalz in Gramm')).toHaveValue('');
  await expect(page.getByText('1 Zeile ist noch offen.', { exact: false })).toBeVisible();
  await expect(page.getByText('Gerechnet wird erst, wenn keine Zeile mehr offen ist.')).toBeVisible();
  await page.getByLabel('Menge Speisesalz in Gramm').fill('20');
  await page.getByLabel('Fertiggewicht der ganzen Menge').fill('1600');
  await page.getByRole('listitem').filter({ has: page.getByLabel('Menge Walnüsse in Gramm') }).getByText('Mengenangabe auf dem Etikett').click();
  await page.getByRole('listitem').filter({ has: page.getByLabel('Menge Walnüsse in Gramm') }).getByLabel('Anteil in der Zutatenliste zeigen').check();
  const result = page.getByRole('complementary', { name: 'Ergebnis' });
  await expect(result.getByText('Weizenmehl, Wasser, Walnüsse (13 %), Speisesalz')).toBeVisible(); // 200 of 1600 g, whole percent from 10 % on
  await result.getByRole('button', { name: /^Salz/ }).click();
  await expect(result.getByText('20 g × 100 g / 100 g')).toBeVisible();
  expect(await serious(page)).toEqual([]);
  // A tap on another tab asks first, so nothing typed gets lost.
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('link', { name: 'Zutaten', exact: true }).click();
  await expect(page.getByLabel('Name des Rezepts')).toHaveValue('Walnussbrot');
  await page.getByRole('button', { name: 'Rezept speichern' }).click();
  await expect(page.getByRole('heading', { name: 'Walnussbrot', level: 2 })).toBeVisible();

  // Label: a blocking point jumps to its field; every hint is ticked one by one.
  await page.getByRole('link', { name: 'Neues Etikett' }).click();
  await page.getByLabel('Warengruppe').selectOption('bread');
  await page.getByRole('button', { name: 'Etikett anlegen' }).click();
  const points = page.getByRole('region', { name: 'Offene Punkte' });
  await points.getByRole('button', { name: /Nettofüllmenge fehlt/ }).click();
  await expect(page.getByLabel('Nettofüllmenge')).toBeFocused();
  await page.keyboard.type('500');
  await page.getByLabel('Größte Oberfläche der Packung').fill('200');
  await page.getByLabel('Etikett Breite').fill('100');
  await page.getByLabel('Etikett Höhe').fill('120');
  await page.getByLabel('Name des Betriebs').fill('Backstube Beispiel');
  await page.getByLabel('Anschrift').fill('Musterstraße 1, 12345 Musterstadt');
  await expect(points.getByText('Speichere zuerst Deine Änderungen.')).toBeVisible();
  await page.getByRole('button', { name: 'Etikett speichern' }).click();
  await expect(points.getByText(/^Das fehlt noch/)).toBeHidden();
  const release = points.getByRole('button', { name: 'Etikett freigeben' });
  await expect(release).toBeDisabled();
  await expect(points.getByText(/Verantwortlich für das Etikett ist das Unternehmen/)).toBeVisible();
  for (const box of await points.getByRole('checkbox').all()) await box.check();
  expect(await serious(page)).toEqual([]);
  await release.click();

  const print = page.getByRole('region', { name: 'Drucken' });
  await expect(print.getByText(/Verantwortlich für das Etikett ist das Unternehmen/)).toBeVisible();
  await print.getByRole('button', { name: 'Druckdatei erstellen' }).click();
  await expect(print.getByText('Gib das Datum ein.')).toBeVisible();
  await print.getByLabel('Mindestens haltbar bis').fill('2099-03-31');
  await print.getByLabel('Anzahl').fill('12');
  await print.getByRole('button', { name: 'Druckdatei erstellen' }).click();
  const pdf = await page.request.get((await print.getByRole('link', { name: 'PDF öffnen' }).getAttribute('href'))!);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  const label = page.url();

  // The supplier changes the flour: a new version makes the released label outdated.
  await page.goto('/app/etiketten/zutaten');
  await page.getByRole('link', { name: /^Weizenmehl/ }).click();
  await page.getByRole('button', { name: 'Neue Fassung' }).click();
  await page.getByRole('button', { name: 'Neue Fassung speichern' }).click();
  await expect(page.getByText('Vergleiche die Angaben mit der Packung und setz dann den Haken.')).toBeVisible();
  await page.getByRole('checkbox', { name: /verglichen/ }).check();
  await page.getByRole('button', { name: 'Neue Fassung speichern' }).click();
  await expect(page.getByText(/^Fassung 2/).first()).toBeVisible();
  await page.goto('/app/uebersicht');
  await expect(page.getByText('1 Etikett veraltet')).toBeVisible();
  await page.goto(label);
  await expect(page.getByText('Veraltet').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Drucken' })).toBeHidden();
  await page.getByRole('button', { name: 'Zum Rezept' }).first().click();
  await page.getByRole('button', { name: 'Neue Fassung übernehmen' }).click();
  await expect(page.getByRole('button', { name: 'Neue Fassung übernehmen' })).toBeHidden();
  await page.goto(label);
  await expect(page.getByRole('region', { name: 'Offene Punkte' }).getByText(/^Einzeln bestätigen \(0 von/)).toBeVisible();
});

test('labels: the pages read in English, the label itself stays German', async ({ page }) => {
  await signIn(page);
  expect((await page.request.put('/api/v1/language', { data: { language: 'en' } })).ok()).toBe(true);
  try {
    const [first] = (await (await page.request.get('/api/v1/labels/labels')).json()) as { id: string }[];
    for (const path of ['', '/neu', '/rezepte/neu', '/zutaten/neu', '/datenquellen', `/${first!.id}`]) {
      await page.goto(`/app/etiketten${path}`);
      await expect(page.getByRole('heading', { name: 'Labels', level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const own = await page.locator('main .page').first().evaluate((el) => {
        const c = el.cloneNode(true) as HTMLElement;
        c.querySelectorAll('[lang=de]').forEach((n) => n.remove());
        return c.innerText;
      });
      expect(own, path).not.toMatch(/\b(und|nicht|oder|Speichern|Zutat|Zutaten|Rezept|Etikett|Nährwerte|fehlt|Neue?)\b/);
    }
  } finally {
    await page.request.put('/api/v1/language', { data: { language: 'de' } });
  }
});
