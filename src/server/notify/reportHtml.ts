import { escapeHtml } from '../../shared/mail.ts';
import { textsIn } from '../haccp-export/lang.ts';
import { buttons, heading, HEAD, inline, labelled, mailFrame, mso, paint, row, TEXT, type Frame, type Tone } from '../mail/frame.ts';

/** "Erledigt: 3 (davon 1 nachgetragen) · Versäumt: 1 · …" as figures; the second one, missed, turns amber above zero. */
const counts = (line: string) =>
  `<div style="padding:12px 0 4px;font-size:0">${mso('<table role="presentation" width="100%"><tr>')}${line
    .split(' · ')
    .map((part, i) => {
      const [, label, n, note] = /^(.+): (\d+)(.*)$/.exec(part) ?? ['', part, '', ''];
      const amber = i === 1 && Number(n) > 0;
      return `${mso('<td width="25%" valign="top">')}<div class="half" style="display:inline-block;vertical-align:top;width:25%;min-width:132px;padding-bottom:8px"><div ${paint(`${HEAD};font-size:28px;line-height:32px`, amber ? 'amberInk' : 'ink')}>${n}</div><div ${paint(`${TEXT};font-size:15px;line-height:20px`, amber ? 'amberInk' : 'ink2')}>${escapeHtml(label!)}${note ? `<br>${escapeHtml(note.trim())}` : ''}</div></div>${mso('</td>')}`;
    })
    .join('')}${mso('</tr></table>')}</div>`;
const isCounts = (line: string) => / · .+: \d/.test(line);

/**
 * The daily report as branded HTML, read from the text body the outbox stores (`dailyReport`): title, "== section =="
 * blocks with "- item" lines, and a last block of "Label: URL" lines. Lines it does not know stay plain text.
 */
export function reportHtml(m: Frame & { body: string }) {
  const t = textsIn(m.lang);
  const blocks = m.body.split('\n\n');
  const title = blocks.shift() ?? '';
  // The outbox cuts long bodies, so the last block may be a section instead of the links.
  const tail = (blocks.at(-1) ?? '').split('\n').map((l) => /^(.+?): (https?:\/\/\S+)$/.exec(l));
  const links = tail.filter((l) => l !== null);
  if (links.length === tail.length) blocks.pop();
  else links.length = 0;
  // Maps, not objects: the text before ": " is free text and may be "constructor".
  const checkTones = new Map<string, Tone>([[t('notify.report.status.missed'), 'amber'], [t('notify.report.status.open'), 'open']]);
  const deviationTones = new Map<string, Tone>([[t('notify.report.devOpen'), 'red'], [t('notify.report.devClosed'), 'green']]);

  const item = (text: string, tones?: Map<string, Tone>) => {
    const [, head, rest] = /^(.+?): ([\s\S]+)$/.exec(text) ?? [];
    const tone = head && tones?.get(head);
    return tone ? row(inline(rest!), { tone, label: head }) : row(labelled(text));
  };

  // A blank line inside a free-text summary starts no new section.
  const sections: string[] = [];
  for (const b of blocks) if (b.startsWith('== ') || !sections.length) sections.push(b); else sections[sections.length - 1] += `\n${b}`;
  const html = sections.map((s) => {
    const [first = '', ...rest] = s.split('\n');
    const name = first.replace(/^== (.*) ==$/, '$1');
    // Only sites start with a line of counts; a site may be called "Abweichungen" too.
    const tones = !rest[0]?.startsWith('- ') && isCounts(rest[0] ?? '') ? checkTones : name === t('notify.report.deviations') ? deviationTones : undefined;
    const items: string[] = [];
    let intro = '';
    for (const line of rest) {
      if (line.startsWith('- ')) items.push(line.slice(2));
      else if (items.length) items[items.length - 1] += `\n${line}`;
      else intro += isCounts(line) ? counts(line) : `<p ${paint(`margin:0;padding:4px 0;${TEXT};font-size:17px;line-height:24px`, 'meta')}>${escapeHtml(line)}</p>`;
    }
    return `<div style="padding:8px 0 24px">${heading(name)}${intro}
${items.map((i) => item(i, tones)).join('')}</div>`;
  });
  if (links.length) html.push(buttons(links.map(([, label, url]) => ({ label: label!, url: url! }))));

  // What the inbox shows next to the subject: the first section's own first line.
  return mailFrame(m, { title, preview: sections[0]?.split('\n')[1] ?? '', html: html.join('\n') });
}
