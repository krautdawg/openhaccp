import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('mandate signature: the applicant signs on the canvas, acceptance files a signed mandate PDF', async ({ page }) => {
  await signIn(page);
  await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { creditorId: 'DE98ZZZ09999999999', mandateSignature: 'required' } });
  const slug = `unterschrift-${Date.now()}`;
  expect((await page.request.post('/api/v1/application-forms', { data: { slug, title: 'Mitglied werden', consentText: 'Ich erkenne die Satzung an.', askMandate: true } })).ok()).toBe(true);

  try {
    await page.goto(`/aufnahme/${slug}`);
    const email = `sig-${Date.now()}@example.org`;
    await page.getByLabel('Vorname').fill('Sina');
    await page.getByLabel('Nachname').fill('Signum');
    await page.getByLabel('Geburtsdatum').fill('1990-02-03');
    await page.getByLabel('E-Mail').fill(email);
    await page.getByLabel('Straße und Hausnummer').fill('Weg 1');
    await page.getByLabel('Postleitzahl').fill('12345');
    await page.getByLabel('Ort').fill('Musterstadt');
    await page.getByLabel('Kontoinhaber:in').fill('Sina Signum');
    await page.getByLabel('IBAN').fill('DE02120300000000202051');
    await page.getByLabel(/Satzung/).check();
    await page.waitForTimeout(3100); // forms filled in under three seconds count as bots

    // Without a signature the form says so before anything is sent.
    await page.getByRole('button', { name: 'Antrag abschicken' }).click();
    await expect(page.getByText('Bitte unterschreib das Lastschriftmandat.')).toBeVisible();

    const pad = page.getByRole('img', { name: 'Unterschrift' });
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + 110);
    await page.mouse.down();
    for (const [dx, dy] of [[60, -50], [100, 10], [150, -40], [220, 5]] as const) await page.mouse.move(box.x + 30 + dx, box.y + 110 + dy, { steps: 5 });
    await page.mouse.up();

    await page.getByRole('button', { name: 'Antrag abschicken' }).click();
    await expect(page.getByRole('heading', { name: 'Danke!' })).toBeVisible();

    const app = ((await (await page.request.get('/api/v1/applications')).json()) as { id: string; data: { email: string }; signedAt: string | null }[]).find((a) => a.data.email === email)!;
    expect(app.signedAt).not.toBeNull();
    const acc = await (await page.request.post(`/api/v1/applications/${app.id}/accept`, { data: {} })).json();
    expect(acc.mandateStatus).toBe('active');
    const files = (await (await page.request.get(`/api/v1/files?memberId=${acc.memberId}`)).json()) as { name: string }[];
    expect(files.map((f) => f.name)).toEqual([expect.stringMatching(/^SEPA-Mandat .+ \(online unterschrieben\)\.pdf$/)]);
  } finally {
    await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { mandateSignature: 'off' } });
  }
});
