import { z } from 'zod';
import type { TemplateDefinition } from './fields.ts';

/** Capture languages (design.md of haccp-wave-2, §6). German is the source; owner screens stay German. */
export const LANGS = ['de', 'en', 'tr', 'pl', 'ro', 'uk', 'ar'] as const;
export type Lang = (typeof LANGS)[number];
export const RTL: ReadonlySet<Lang> = new Set<Lang>(['ar']);
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** Each language in its own name, for the language button. */
export const LANG_NAME: Record<Lang, string> = { de: 'Deutsch', en: 'English', tr: 'Türkçe', pl: 'Polski', ro: 'Română', uk: 'Українська', ar: 'العربية' };

/** Translated strings of one template; all optional, only translated strings are present. */
export interface TemplateTexts {
  name?: string;
  intro?: string;
  fields?: Record<string, { label?: string; help?: string; text?: string; options?: Record<string, string> }>;
  correctiveActions?: Record<string, string>;
}

type Named = TemplateDefinition & { name: string };

/**
 * Translated strings whose German original equals the organisation's current German text, string by string: a text
 * the owner changed stays German, the rest of the template is still translated.
 */
export function localizeTexts(current: Named, packGerman: Named | null, packTexts: TemplateTexts | null): TemplateTexts {
  if (!packGerman || !packTexts) return {};
  const out: TemplateTexts = {};
  if (packTexts.name && current.name === packGerman.name) out.name = packTexts.name;
  if (packTexts.intro && current.intro !== undefined && current.intro === packGerman.intro) out.intro = packTexts.intro;
  for (const f of current.fields) {
    const g = packGerman.fields.find((x) => x.key === f.key);
    const t = packTexts.fields?.[f.key];
    if (!g || !t) continue;
    const ft: NonNullable<TemplateTexts['fields']>[string] = {};
    if (t.label && f.label === g.label) ft.label = t.label;
    if (t.help && f.help !== undefined && f.help === g.help) ft.help = t.help;
    if (t.text && f.type === 'info' && g.type === 'info' && f.text === g.text) ft.text = t.text;
    if (t.options && f.type === 'choice' && g.type === 'choice') {
      const opts: Record<string, string> = {};
      for (const o of f.options ?? []) {
        const go = g.options?.find((x) => x.key === o.key);
        if (go && go.label === o.label && t.options[o.key]) opts[o.key] = t.options[o.key]!;
      }
      if (Object.keys(opts).length) ft.options = opts;
    }
    if (Object.keys(ft).length) (out.fields ??= {})[f.key] = ft;
  }
  for (const a of current.correctiveActions) {
    const g = packGerman.correctiveActions.find((x) => x.key === a.key);
    const t = packTexts.correctiveActions?.[a.key];
    if (g && t && g.label === a.label) (out.correctiveActions ??= {})[a.key] = t;
  }
  return out;
}

/** The definition with the translated strings put in; keys, types, limits and rules stay as they are. */
export function applyTexts<T extends TemplateDefinition>(def: T, texts: TemplateTexts | null): T {
  if (!texts) return def;
  return {
    ...def,
    ...(texts.intro ? { intro: texts.intro } : {}),
    fields: def.fields.map((f) => {
      const t = texts.fields?.[f.key];
      if (!t) return f;
      const next = { ...f, ...(t.label ? { label: t.label } : {}), ...(t.help ? { help: t.help } : {}) };
      if (next.type === 'info' && t.text) next.text = t.text;
      if (next.type === 'choice' && t.options && next.options) next.options = next.options.map((o) => (t.options![o.key] ? { ...o, label: t.options![o.key]! } : o));
      return next;
    }),
    correctiveActions: def.correctiveActions.map((a) => (texts.correctiveActions?.[a.key] ? { ...a, label: texts.correctiveActions[a.key]! } : a)),
  };
}

/** The same shape as a zod schema, for API responses (capture form, offline bundle). */
export const templateTexts = z.object({
  name: z.string().optional(),
  intro: z.string().optional(),
  fields: z.record(z.string(), z.object({ label: z.string().optional(), help: z.string().optional(), text: z.string().optional(), options: z.record(z.string(), z.string()).optional() })).optional(),
  correctiveActions: z.record(z.string(), z.string()).optional(),
});
