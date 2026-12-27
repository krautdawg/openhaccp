import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mailHtml } from '../src/server/mail/frame.ts';
import { BASE, samples } from './mail-samples.ts';

const words = (s: string) => s.split(/[\s\u00a0]+/).filter(Boolean);
/** What a client shows that drops every style and picture. */
const plain = (html: string) =>
  html.replace(/<!--[\s\S]*?-->|<head>[\s\S]*<\/head>|<div style="display:none[\s\S]*?<\/div>/g, '').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

describe.each(['de', 'en'] as const)('every mail (%s)', (lang) => {
  it.each(Object.entries(samples(lang)))('%s says in HTML what its text part says, escaped and without gaps', (_, m) => {
    expect(m.text).not.toBe('');
    expect(m.html).toContain(`<html lang="${lang}">`);
    for (const s of [m.subject, m.text, m.html.replace(/<style>.*?<\/style>/s, '')]) expect(s).not.toMatch(/\{\{?\w+\}|undefined|\bnull\b/);
    expect(m.html).not.toMatch(/<Nord>|<10 /);
    // Links may sit on their label; every other word of the text part is there without styles and pictures.
    const shown = plain(m.html);
    for (const w of words(m.text.replace(/== (.*) ==/g, '$1').replace(/^- /gm, '').replace(/(: )?https?:\/\/\S+/g, ''))) expect(shown).toContain(w.replace(/[:·]$/, ''));
    for (const [url] of m.text.matchAll(/https?:\/\/\S+/g)) expect(m.html).toContain(`href="${url}"`);
    // Nothing loads but the logo, and no element leaves its colours to the client's theme.
    expect([...m.html.matchAll(/(?:src|url)[=(]"?([^")]+)/g)].map((x) => x[1])).toEqual([`${BASE}/logo-mail.png`]);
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

it('changes no word of a message people write themselves', () => {
  const m = samples('de').message;
  expect(m.html).not.toContain('<h1');
  expect(m.html).not.toContain('class="action"');
  expect(m.html).toContain('- Theke<br>- Lager');
});
