import { expect, it } from 'vitest';
import { reportHtml } from '../../src/server/notify/reportHtml.ts';

const base = 'https://x.de/app';
const mail = (body: string, lang: 'de' | 'en' = 'de') =>
  reportHtml({ lang, subject: 'S', body, organisation: 'Küche & Co', base, settings: `${base}/s`, unsubscribe: `${base}/ab?t=1.2` });
const LINKS = `Protokoll: ${base}/protokoll\nAbweichungen: ${base}/abweichungen`;

it('shows sections, figures and states of the report without its text markup', () => {
  const html = mail(`Tagesbericht vom 24.12.2026\n\n== Haupt<b> ==\nErledigt: 3 (davon 1 nachgetragen) · Versäumt: 1 · Übersprungen: 0 · Offen: 2\n- versäumt: Kühlung\n- offen: Theke\n\n== Abweichungen ==\n- offen: 9,1 °C über 7,0 °C\n\nzweiter Absatz\n- heute abgeschlossen: Fritteuse\n\n${LINKS}`);
  expect(html).toContain('Haupt&lt;b&gt;</h2>');
  expect(html).toContain('Küche &amp; Co');
  expect(html).not.toMatch(/==|>- /);
  expect(html).toMatch(/color:#8a4b00">1<\/div>/);
  expect(html).toContain('(davon 1 nachgetragen)');
  // "offen" is neutral for a check and red for a deviation.
  expect(html.match(/color:#b3261e[^>]*>offen</g)).toHaveLength(1);
  expect(html.match(/color:#3f484b[^>]*>offen</g)).toHaveLength(1);
  expect(html).toMatch(/color:#1d6b3a[^>]*>heute abgeschlossen</);
  expect(html).toContain('9,1&nbsp;°C über 7,0&nbsp;°C<br>zweiter Absatz');
  expect(html).toMatch(new RegExp(`href="${base}/protokoll"[^>]*>.*?Protokoll.*?</a>`));
  expect(html).toContain(`href="${base}/ab?t=1.2"`);
});

it('has no red without a deviation, and reads the English report', () => {
  const html = mail(`Daily report of 24.12.2026\n\n== Main ==\nDone: 3 · Missed: 2 · Skipped: 0 · Open: 0\n- missed: Fridge\n\n== Deviations ==\nNone open and none new.\n\nLog: ${base}/protokoll\nDeviations: ${base}/abweichungen`, 'en');
  expect(html).not.toContain('#b3261e');
  expect(html).toMatch(/color:#8a4b00[^>]*>missed</);
  expect(html).toContain('>Unsubscribe from these e-mails</a>');
});

it('takes free text as text: built-in names, state words outside their section, a site called like a section', () => {
  const html = mail(`Tagesbericht vom 24.12.2026\n\n== Abweichungen ==\nErledigt: 0 · Versäumt: 1 · Übersprungen: 0 · Offen: 0\n- versäumt: Kühlung\n- constructor: x\n\n== Dokumente laufen in 30 Tagen ab ==\n- offen: gültig bis 12.01.2027\n- toString: gültig bis 12.01.2027\n\n${LINKS}`);
  expect(html).toMatch(/color:#8a4b00[^>]*>versäumt</);
  expect(html).not.toContain('#b3261e');
  expect(html).toContain('<b>constructor</b>: x');
  expect(html).toContain('<b>offen</b>: gültig');
});

it('keeps the last section of a body the outbox cut off', () => {
  expect(mail('Tagesbericht vom 24.12.2026\n\n== Haupt ==\nHeute keine Kontrollen geplant.\n\n== Abweichungen ==\n- offen: Kühlschrank')).toContain('Kühlschrank');
});

it('keeps an open deviation red when its text looks like a line of counts', () => {
  const html = mail(`Tagesbericht vom 24.12.2026\n\n== Abweichungen ==\n- offen: Kühlschrank\nMessung: 9 · Soll: 7\n\n${LINKS}`);
  expect(html).toMatch(/color:#b3261e[^>]*>offen</);
});
