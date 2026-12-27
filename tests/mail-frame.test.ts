import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mailHtml } from '../src/server/mail/frame.ts';
import { BASE, checkMail, samples } from './mail-samples.ts';

describe.each(['de', 'en'] as const)('every mail (%s)', (lang) => {
  it.each(Object.entries(samples(lang)))('%s says in HTML what its text part says, escaped and without gaps', (_, m) => {
    checkMail(m, lang, BASE);
    expect(m.html).not.toMatch(/<Nord>|<10 /);
  });
});

it('uses the colours of tokens.css in both themes', () => {
  const css = readFileSync('src/web/styles/tokens.css', 'utf8');
  for (const [hex] of samples('de').report.html.matchAll(/#[0-9a-f]{6}\b/g)) expect(css).toContain(hex);
});

const html = (text: string) => mailHtml({ lang: 'de', subject: 'S', base: BASE, text }).split('<h1')[1]!;

it('makes a button only of a link into the app', () => {
  expect(html(`Öffnen: ${BASE}/x`)).toMatch(/class="action"[\s\S]*>Öffnen</);
  expect(html(`Hallo,\n\n${BASE}/x`)).toMatch(/class="action"[\s\S]*>Link öffnen</);
  expect(html(`Dieser ganze Satz steht vor dem Link und ist kein Name: ${BASE}/x`)).toMatch(/kein Name:<\/p>[\s\S]*>Link öffnen</);
  for (const url of ['https://boese.example/x', `https://kueche.example.boese.example/x`, `https://kueche.example@boese.example/x`]) expect(html(`Öffnen: ${url}`)).not.toContain('class="action"');
});

it('keeps free text of several lines with its fact', () => {
  expect(html('Befund: a\nb <i>\nSofortmaßnahme: c')).toMatch(/>a<br>b &lt;i&gt;<\/div>[\s\S]*>Sofortmaßnahme:<\/div>/);
});

it('keeps a full stop out of the link', () => {
  const h = html(`Passwort festlegen: ${BASE}/einladung#abc.`);
  expect(h).toContain(`href="${BASE}/einladung#abc"`);
  expect(h).not.toContain('#abc."');
});

it('stays below the size at which Gmail cuts a mail, footer included, with 250 open checks', () => {
  const text = Array.from({ length: 250 }, (_, i) => `- Kühlschrank ${i} – Temperatur Kühlgeräte`).join('\n');
  expect(Buffer.byteLength(mailHtml({ lang: 'de', subject: 'S', base: BASE, text }))).toBeLessThan(60_000);
});

it('takes a sentence with a colon as text', () => {
  expect(html('Kim Muster hat eine Aufgabe: Theke')).toMatch(/<p[^>]*>Kim Muster hat eine Aufgabe: Theke<\/p>/);
});

it('changes no word of a message people write themselves', () => {
  const m = samples('de').message;
  expect(m.html).not.toContain('<h1');
  expect(m.html).not.toContain('class="action"');
  expect(m.html).toContain('- Theke<br>- Lager');
});
