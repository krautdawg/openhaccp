import { customText } from './customFields.ts';

/** Placeholders a mail may use. Values come from the recipient; nothing else is reachable (no code, no paths). */
export const PLACEHOLDERS = {
  vorname: 'Vorname',
  nachname: 'Nachname',
  name: 'Vollständiger Name',
  organisation: 'Name der Organisation',
  link: 'Link (nur bei Einladungen und Passwort zurücksetzen)',
} as const;
/** Fixed placeholders plus `custom.<key>` for the organisation's own (non-sensitive) fields. */
export type PlaceholderValues = Partial<Record<keyof typeof PLACEHOLDERS, string>> & { [custom: `custom.${string}`]: string };

/** Replaces {{vorname}}, {{custom.trikotgroesse}} etc.; unknown placeholders stay visible so the author notices them in the preview. */
export function fill(template: string, values: PlaceholderValues) {
  return template.replace(/\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/g, (all, key: string) => (key in values ? (values[key as keyof PlaceholderValues] ?? '') : all));
}

/** `custom.<key>` values of one person for mail placeholders; sensitive fields are never offered. */
export function customPlaceholders(fields: { id: string; key: string; type: Parameters<typeof customText>[0]; sensitive: boolean }[], custom: Record<string, unknown> | null) {
  const out: Record<`custom.${string}`, string> = {};
  for (const f of fields) if (!f.sensitive) out[`custom.${f.key}`] = customText(f.type, custom?.[f.id]);
  return out;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Trailing punctuation and an escaped ">" belong to the sentence, not the link.
const link = (url: string) => {
  const m = url.match(/^(.*?)((?:[.,;:!?)]|&gt;)*)$/)!;
  return `<a href="${m[1]}">${m[1]}</a>${m[2]}`;
};

/** Plain text to simple HTML: paragraphs, line breaks, links. */
export function textToHtml(text: string) {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<]+/g, link)}</p>`)
    .join('\n');
}

export type SystemTemplateKey = 'invitation' | 'password_reset';
export const SYSTEM_TEMPLATES: Record<SystemTemplateKey, { name: string; subject: string; body: string }> = {
  invitation: {
    name: 'Einladung für einen Zugang',
    subject: 'Dein Zugang zu {{organisation}}',
    body: 'Hallo {{name}},\n\nfür Dich ist ein Zugang zur Verwaltung von {{organisation}} eingerichtet. Leg jetzt Dein Passwort fest; der Link gilt 7 Tage.\n\nPasswort festlegen: {{link}}\n\nViele Grüße\n{{organisation}}',
  },
  password_reset: {
    name: 'Passwort zurücksetzen',
    subject: 'Neues Passwort für {{organisation}}',
    body: 'Hallo {{name}},\n\njemand hat ein neues Passwort für Deinen Zugang zur Verwaltung von {{organisation}} angefordert. Leg es jetzt fest; der Link gilt 60 Minuten und nur einmal.\n\nNeues Passwort festlegen: {{link}}\n\nWenn Du das nicht warst, ignoriere diese E-Mail; Dein Passwort bleibt dann unverändert.\n\nViele Grüße\n{{organisation}}',
  },
};
