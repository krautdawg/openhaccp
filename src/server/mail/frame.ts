import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { escapeHtml, textToHtml } from '../../shared/mail.ts';
import { msg } from '../lang/index.ts';

/**
 * The look of every mail: one frame (rail, sheet, footer) and the parts that fill it. Mail clients read no custom
 * properties, so these are the values of src/web/styles/tokens.css: the light one inline, the dark one for clients that
 * keep a style block. A test compares them with tokens.css.
 */
const ROLES = {
  ground: ['background:#eceeeb', 'background:#0f1517'],
  surface: ['background:#ffffff', 'background:#1a2224'],
  // The logo PNG carries this ground, so the rail keeps it in the dark theme.
  rail: ['background:#0f4c55', 'background:#0f4c55'],
  clip: ['border-bottom:4px solid #a9c9c7', 'border-color:#a9c9c7'],
  clipAmber: ['border-bottom:4px solid #8a4b00', 'border-color:#f2b65e'],
  clipRed: ['border-bottom:4px solid #b3261e', 'border-color:#ff8a7a'],
  railInk: ['color:#e6f0ef', 'color:#e6f0ef'],
  railMuted: ['color:#a9c9c7', 'color:#a9c9c7'],
  ink: ['color:#121719', 'color:#e9efed'],
  title: ['color:#121719', 'color:#e9efed'],
  ink2: ['color:#3f484b', 'color:#bcc7c7'],
  meta: ['color:#5a6266', 'color:#9dabac'],
  link: ['color:#0f4c55', 'color:#66b8c1'],
  line: ['border-top:1px solid #d3d8d6', 'border-color:#354043'],
  action: ['border:1px solid #0f4c55;background:#0f4c55', 'border-color:#66b8c1;background:#66b8c1'],
  actionInk: ['color:#ffffff', 'color:#06272c'],
  second: ['border:1px solid #7b8487;background:#ffffff', 'border-color:#7f9092;background:#1a2224'],
  amberInk: ['color:#8a4b00', 'color:#f2b65e'],
  green: ['border:1px solid #e4f2e8;background:#e4f2e8;color:#1d6b3a', 'border-color:#173323;background:#173323;color:#7fce96'],
  amber: ['border:1px solid #fdf0d8;background:#fdf0d8;color:#8a4b00', 'border-color:#3b2b10;background:#3b2b10;color:#f2b65e'],
  red: ['border:1px solid #fbe9e6;background:#fbe9e6;color:#b3261e', 'border-color:#421c18;background:#421c18;color:#ff8a7a'],
  open: ['border:1px solid #7b8487;background:#ffffff;color:#3f484b', 'border-color:#7f9092;background:#1a2224;color:#bcc7c7'],
} as const;
type Role = keyof typeof ROLES;
export type Tone = 'green' | 'amber' | 'red' | 'open';

/** The class and style attributes of an element: its layout, then its colours. */
export const paint = (css: string, ...roles: Role[]) => `class="${roles.join(' ')}" style="${[css, ...roles.map((r) => ROLES[r][0])].join(';')}"`;
const STYLE = `:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (max-width:480px){.stack{display:block!important;width:auto!important;padding-bottom:4px!important;text-align:left!important}.stack+.stack{padding:0 0 10px!important}.half{width:50%!important}.title{font-size:26px!important;line-height:30px!important}}
@media (prefers-color-scheme:dark){${Object.entries(ROLES).map(([k, [, dark]]) => `.${k}{${dark.replace(/;|$/g, '!important;')}}`).join('')}}`;

export const TEXT = "font-family:'Atkinson Hyperlegible Next',-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
export const HEAD = "font-family:Archivo,'Arial Narrow',Arial,sans-serif;font-weight:700";
const BODY = `${TEXT};font-size:17px;line-height:26px;overflow-wrap:anywhere`;

/** Classic Outlook (Word) ignores padding on inline elements, inline-block and max-width: boxes are table cells, the rest gets a table only it sees. */
export const mso = (html: string) => `<!--[if mso]>${html}<![endif]-->`;
const box = (style: string, cell: string, content: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="display:inline-table;border-collapse:separate;${style}"><tr><td ${cell}>${content}</td></tr></table>`;

/** A state as a coloured word. */
export const pill = (tone: Tone, label: string) => box('', paint(`padding:3px 8px;border-radius:2px;${TEXT};font-size:14px;line-height:18px;font-weight:700;white-space:nowrap`, tone), escapeHtml(label));

/** Free text as HTML: paragraphs, line breaks, links; a number stays with its unit. */
const prose = (text: string) => textToHtml(text).replace(/<p>/g, `<p ${paint(`margin:0 0 16px;${BODY}`, 'ink')}>`).replace(/<a /g, `<a ${paint('text-decoration:underline', 'link')} `);
/** The same inside a line. */
export const inline = (text: string) => prose(text.replace(/\n{2,}/g, '\n')).replace(/^<p[^>]*>|<\/p>$/g, '').replace(/(\d) (°C|%|€)/g, '$1&nbsp;$2');

export const heading = (text: string) => `<h2 ${paint(`margin:0 0 8px;${HEAD};font-size:22px;line-height:26px;overflow-wrap:anywhere;text-wrap:balance`, 'ink')}>${escapeHtml(text)}</h2>`;

/** Lines, facts and headings that belong together; the lines take their type from here. */
export const section = (html: string) => `<div ${paint(`padding-bottom:20px;${BODY};line-height:24px`, 'ink')}>${html}</div>`;
/**
 * One line of a `section` with a hairline above it; `state` stands right of it, a long one below it on a phone. A line
 * without a state is a bare div: Gmail cuts mails above 102 KB, and a reminder may list hundreds of checks.
 */
export const row = (html: string, state?: { tone: Tone; label: string }) => {
  if (!state) return `<div ${paint('padding:10px 0', 'line')}>${html}</div>`;
  const stack = state.label.length > 10 ? 'class="stack" ' : '';
  // One table per row, so a long state does not narrow the text of the others.
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ${paint('', 'line')}><tr><td ${stack}width="100%" valign="top" style="padding:10px 0"><div ${paint(`${BODY};line-height:24px`, 'ink')}>${html}</div></td><td ${stack}align="right" valign="top" style="padding:10px 0 10px 12px;font-size:0;line-height:0">${pill(state.tone, state.label)}</td></tr></table>`;
};
/** "Label: text" as a row; free text before the colon is as good as a label. */
export const labelled = (text: string) => {
  const [, head, rest] = /^(.+?): ([\s\S]+)$/.exec(text) ?? ['', '', text];
  return head ? `<b>${escapeHtml(head)}</b>: ${inline(rest!)}` : inline(rest!);
};
const fact = (label: string, value: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ${paint('', 'line')}><tr><td class="stack" width="34%" valign="top" style="padding:10px 12px 10px 0"><div ${paint(`${TEXT};font-size:15px;line-height:24px`, 'meta')}>${escapeHtml(label)}:</div></td><td class="stack" valign="top" style="padding:10px 0"><div ${paint(`${BODY};line-height:24px`, 'ink')}>${inline(value)}</div></td></tr></table>`;

/** The mail's buttons side by side, the first one filled. */
export const buttons = (links: { label: string; url: string }[], primary = true) =>
  `<div style="padding:8px 0 12px">${mso('<table role="presentation"><tr><td>')}${links.map(({ label, url }, i) => {
    const main = primary && !i;
    return box('margin:0 8px 8px 0', paint('mso-padding-alt:12px 8px;border-radius:4px', main ? 'action' : 'second'), `<a href="${escapeHtml(url)}" ${paint(`display:inline-block;padding:12px 24px;mso-padding-alt:0;${TEXT};font-size:17px;line-height:22px;font-weight:700;text-decoration:none`, main ? 'actionInk' : 'ink')}>${mso('&nbsp;&nbsp;&nbsp;')}${escapeHtml(label)}${mso('&nbsp;&nbsp;&nbsp;')}</a>`);
  }).join(mso('</td><td width="8"></td><td>'))}${mso('</td></tr></table>')}</div>`;

export interface Frame {
  lang: UiLang;
  subject: string;
  /** The app's address (…/app): the logo loads from there, and only links to it become buttons. */
  base: string;
  /** Whose mail it is, on the right of the rail. */
  organisation?: string;
  /** The rail's clip line, as on the app's tickets; the subject must say it in words too. */
  tone?: 'amber' | 'red';
  footer?: { label: string; url: string }[];
}

/** The document around a mail's content: rail with logo and organisation, white sheet, quiet footer. */
export function mailFrame(m: Frame, content: { title?: string; preview: string; html: string }) {
  const clip = m.tone === 'red' ? 'clipRed' : m.tone === 'amber' ? 'clipAmber' : 'clip';
  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(m.subject)}</title><style>${STYLE}</style></head>
<body ${paint('margin:0;padding:0', 'ground')}>
<div style="display:none;mso-hide:all;max-height:0;overflow:hidden">${escapeHtml(content.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ${paint('', 'ground')}><tr><td align="center" style="padding:16px 8px 32px">${mso('<table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td>')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td ${paint('padding:12px 24px', 'rail', clip)}><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="44"><img src="${escapeHtml(m.base + BRAND.logoMail)}" width="36" height="36" alt="" style="display:block;border:0"></td>
<td ${paint(`${HEAD};font-size:20px;line-height:24px`, 'railInk')}>${escapeHtml(BRAND.name)}</td>
<td align="right" ${paint(`padding-left:16px;${TEXT};font-size:15px;line-height:20px;overflow-wrap:anywhere`, 'railMuted')}>${escapeHtml(m.organisation ?? '')}</td>
</tr></table></td></tr>
<tr><td ${paint('padding:28px 24px 12px', 'surface')}>
${content.title ? `<h1 ${paint(`margin:0 0 20px;${HEAD};font-size:30px;line-height:34px;letter-spacing:-0.01em;overflow-wrap:anywhere;text-wrap:balance`, 'title')}>${escapeHtml(content.title)}</h1>\n` : ''}${content.html}</td></tr>
${m.footer ? `<tr><td style="padding:16px 24px 0;${TEXT};font-size:15px;line-height:24px">${m.footer.map((f) => `<a href="${escapeHtml(f.url)}" ${paint('text-decoration:underline', 'link')}>${escapeHtml(f.label)}</a>`).join(' &nbsp; ')}</td></tr>\n` : ''}</table>${mso('</td></tr></table>')}</td></tr></table>
</body></html>`;
}

/** A text somebody wrote to other people: the frame around it, no word changed or rearranged. */
export const letterHtml = (m: Frame & { text: string }) => mailFrame(m, { preview: '', html: prose(m.text) });

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : '');

/**
 * The HTML of a system mail, read from its text part so both always say the same. The subject is the title. A line is
 * "Label: https://…" or a bare link into the app (button), "Label: value" with a label of up to three words (fact), "- item" (list; the line right above
 * is its heading) or text. Lines after a fact or an item belong to it until the next blank line.
 */
export function mailHtml(m: Frame & { text: string }) {
  const out: string[] = [];
  let primary = true;
  type Part = { kind: 'text' | 'item' | 'fact'; label: string; value: string } | { kind: 'button'; label: string; url: string };
  for (const block of m.text.trim().split(/\n{2,}/)) {
    const parts: Part[] = [];
    for (const line of block.split('\n')) {
      const last = parts.at(-1);
      // A link with a full stop after it stays text, where textToHtml keeps the stop out of the address.
      const [, label, url] = /^(?:(.+?): )?(https?:\/\/\S*[^\s.,;:!?)>])$/.exec(line) ?? [];
      const [, name, value] = /^([^\s:.!?]+(?: [^\s:.!?]+){0,2}): (.+)$/.exec(line) ?? [];
      if (url && originOf(url) === originOf(m.base)) {
        // A whole sentence before the link is no button label.
        const sentence = label && label.length > 40;
        if (sentence) parts.push({ kind: 'text', label: '', value: `${label}:` });
        parts.push({ kind: 'button', label: !label || sentence ? msg(m.lang, 'mail.openLink') : label, url });
      } else if (line.startsWith('- ')) parts.push({ kind: 'item', label: '', value: line.slice(2) });
      else if (name && value) parts.push({ kind: 'fact', label: name, value });
      else if (last && last.kind !== 'button') last.value += `\n${line}`;
      else parts.push({ kind: 'text', label: '', value: line });
    }
    const html: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      if (p.kind === 'button') {
        const group = [p];
        for (let q = parts[i + 1]; q?.kind === 'button'; q = parts[++i + 1]) group.push(q);
        html.push(buttons(group, primary));
        primary = false;
      } else if (p.kind === 'text') html.push(parts[i + 1]?.kind === 'item' ? heading(p.value) : prose(p.value));
      else html.push(p.kind === 'item' ? row(inline(p.value)) : fact(p.label, p.value));
    }
    const lines = parts.at(-1)!.kind === 'item' || parts.at(-1)!.kind === 'fact';
    out.push(lines ? section(html.join('')) : html.join(''));
  }
  // What the inbox shows next to the subject: the first line that is not the greeting.
  const preview = m.text.split('\n').find((l) => l && !l.endsWith(',')) ?? '';
  return mailFrame(m, { title: m.subject, preview, html: out.join('\n') });
}
