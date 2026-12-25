import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { escapeHtml } from '../../shared/mail.ts';
import { textsIn } from '../haccp-export/lang.ts';

/** Light-theme values of src/web/styles/tokens.css; mail clients read no custom properties. */
const C = {
  ground: '#eceeeb', surface: '#ffffff', ink: '#121719', ink2: '#3f484b', meta: '#5a6266', line: '#d3d8d6', control: '#7b8487',
  rail: '#0f4c55', railInk: '#e6f0ef', railMuted: '#a9c9c7',
  green: ['#1d6b3a', '#e4f2e8'], amber: ['#8a4b00', '#fdf0d8'], red: ['#b3261e', '#fbe9e6'], open: ['#3f484b', '#ffffff'],
} as const;
type Tone = 'green' | 'amber' | 'red' | 'open';
const TEXT = "font-family:'Atkinson Hyperlegible Next',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
const HEAD = "font-family:Archivo,'Arial Narrow',Arial,sans-serif;font-weight:700;";

/** Classic Outlook (Word) ignores padding on inline elements, inline-block and max-width: boxes are table cells, the rest gets a table only it sees. */
const mso = (html: string) => `<!--[if mso]>${html}<![endif]-->`;
const box = (style: string, css: string, content: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="display:inline-table;border-collapse:separate;${style}"><tr><td style="${css}">${content}</td></tr></table>`;
const pill = (tone: Tone, label: string) =>
  box('', `padding:3px 8px;border:1px solid ${tone === 'open' ? C.control : C[tone][1]};border-radius:2px;background:${C[tone][1]};${TEXT}color:${C[tone][0]};font-size:14px;line-height:18px;font-weight:700;white-space:nowrap`, escapeHtml(label));

/** "Erledigt: 3 (davon 1 nachgetragen) · Versäumt: 1 · …" as figures; the second one, missed, turns amber above zero. */
const counts = (line: string) =>
  `<div style="padding:12px 0 4px;font-size:0">${mso('<table role="presentation" width="100%"><tr>')}${line
    .split(' · ')
    .map((part, i) => {
      const [, label, n, note] = /^(.+): (\d+)(.*)$/.exec(part) ?? ['', part, '', ''];
      const amber = i === 1 && Number(n) > 0;
      return `${mso('<td width="25%" valign="top">')}<div style="display:inline-block;vertical-align:top;width:25%;min-width:132px;padding-bottom:8px"><div style="${HEAD}font-size:28px;line-height:32px;color:${amber ? C.amber[0] : C.ink}">${n}</div><div style="${TEXT}font-size:15px;line-height:20px;color:${amber ? C.amber[0] : C.ink2}">${escapeHtml(label!)}${note ? `<br>${escapeHtml(note.trim())}` : ''}</div></div>${mso('</td>')}`;
    })
    .join('')}${mso('</tr></table>')}</div>`;
const isCounts = (line: string) => / · .+: \d/.test(line);

/**
 * The daily report as branded HTML, read from the text body the outbox stores (`dailyReport`): title, "== section =="
 * blocks with "- item" lines, and a last block of "Label: URL" lines. Lines it does not know stay plain text.
 */
export function reportHtml(m: { lang: UiLang; subject: string; body: string; organisation: string; base: string; settings: string; unsubscribe: string }) {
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
    const [, head, rest] = /^(.+?): ([\s\S]+)$/.exec(text) ?? ['', '', text];
    const tone = tones?.get(head!);
    const body = tone || !head ? escapeHtml(rest!) : `<b>${escapeHtml(head)}</b>: ${escapeHtml(rest!)}`;
    // One table per item, so a long state does not narrow the text of the others.
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr><td width="100%" style="padding:10px 0;${TEXT}font-size:17px;line-height:24px;color:${C.ink};overflow-wrap:anywhere">${body.replace(/\n/g, '<br>').replace(/ °C/g, '&nbsp;°C')}</td>${tone ? `<td align="right" valign="top" style="padding:10px 0 10px 12px;${TEXT}">${pill(tone, head!)}</td>` : ''}</tr></table>`;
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
      else intro += isCounts(line) ? counts(line) : `<p style="margin:0;padding:4px 0;${TEXT}font-size:17px;line-height:24px;color:${C.meta}">${escapeHtml(line)}</p>`;
    }
    return `<tr><td style="padding:28px 24px 0">
<h2 style="margin:0 0 8px;${HEAD}font-size:22px;line-height:26px;color:${C.ink};overflow-wrap:anywhere;text-wrap:balance">${escapeHtml(name)}</h2>${intro}
${items.map((i) => item(i, tones)).join('')}</td></tr>`;
  });

  const button = ([, label, url]: RegExpExecArray, i: number) =>
    box('margin:0 8px 8px 0', `mso-padding-alt:12px 8px;border:1px solid ${i ? C.control : C.rail};border-radius:4px;background:${i ? C.surface : C.rail}`, `<a href="${escapeHtml(url!)}" style="display:inline-block;padding:12px 24px;mso-padding-alt:0;color:${i ? C.ink : C.surface};${TEXT}font-size:17px;line-height:22px;font-weight:700;text-decoration:none">${mso('&nbsp;&nbsp;&nbsp;')}${escapeHtml(label!)}${mso('&nbsp;&nbsp;&nbsp;')}</a>`);
  const footLink = (url: string, label: string) => `<a href="${escapeHtml(url)}" style="color:${C.rail};text-decoration:underline">${escapeHtml(label)}</a>`;
  // What the inbox shows next to the subject: the first section's own first line.
  const preview = sections[0]?.split('\n')[1] ?? '';

  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${escapeHtml(m.subject)}</title></head>
<body style="margin:0;padding:0;background:${C.ground}">
<div style="display:none;mso-hide:all;max-height:0;overflow:hidden">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground}"><tr><td align="center" style="padding:16px 8px 32px">${mso('<table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td>')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td style="padding:12px 24px;background:${C.rail};border-bottom:4px solid ${C.railMuted}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="44"><img src="${escapeHtml(m.base + BRAND.logoMail)}" width="36" height="36" alt="" style="display:block;border:0"></td>
<td style="${HEAD}font-size:20px;line-height:24px;color:${C.railInk}">${escapeHtml(BRAND.name)}</td>
<td align="right" style="padding-left:16px;${TEXT}font-size:15px;line-height:20px;color:${C.railMuted};overflow-wrap:anywhere">${escapeHtml(m.organisation)}</td>
</tr></table></td></tr>
<tr><td style="background:${C.surface}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:28px 24px 0"><h1 style="margin:0;${HEAD}font-size:30px;line-height:34px;letter-spacing:-0.01em;color:${C.ink};text-wrap:balance">${escapeHtml(title)}</h1></td></tr>
${html.join('\n')}
<tr><td style="padding:32px 24px 24px">${mso('<table role="presentation"><tr><td>')}${links.map(button).join(mso('</td><td width="8"></td><td>'))}${mso('</td></tr></table>')}</td></tr>
</table></td></tr>
<tr><td style="padding:16px 24px 0;${TEXT}font-size:15px;line-height:24px;color:${C.meta}">${footLink(m.settings, t('notify.report.settings'))} &nbsp; ${footLink(m.unsubscribe, t('notify.report.unsubscribe'))}</td></tr>
</table>${mso('</td></tr></table>')}</td></tr></table>
</body></html>`;
}
