import { expect, it } from 'vitest';
import { mailHtml } from '../../src/server/notify/index.ts';

it('turns "Label: URL" lines into labelled links and leaves other text alone', () => {
  const html = mailHtml('Befund: 26,0 % über 24,0 %\nAnsehen: https://x.de/a/1\n\nDiese E-Mails abbestellen: https://x.de/ab?t=1.2');
  expect(html).toContain('Befund: 26,0 % über 24,0 %<br><a href="https://x.de/a/1">Ansehen</a>');
  expect(html).toContain('<a href="https://x.de/ab?t=1.2">Diese E-Mails abbestellen</a>');
  expect(html).not.toContain('>https://');
});
