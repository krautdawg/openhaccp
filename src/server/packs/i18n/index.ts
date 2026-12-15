import type { Lang, TemplateTexts } from '../../../shared/haccp/i18n.ts';
import { packTemplate } from '../index.ts';
import { ar } from './ar.ts';
import { en } from './en.ts';
import { pl } from './pl.ts';
import { ro } from './ro.ts';
import { tr } from './tr.ts';
import { uk } from './uk.ts';

/**
 * Translated texts of the shipped templates (design.md of haccp-wave-2, §2 and §6). Each language file maps a German
 * text of the seven trade packs and `common` to its translation, so a text shared by several packs is written once;
 * `packTexts` builds the `TemplateTexts` of `<packKey>/<templateKey>` from it. `localizeTexts` then keeps only strings
 * the owner has not changed.
 */
export const PACK_DICTIONARIES: Record<Exclude<Lang, 'de'>, Record<string, string>> = { en, tr, pl, ro, uk, ar };

export function packTexts(lang: Lang, packKey: string | null, templateKey: string): TemplateTexts | null {
  if (lang === 'de') return null;
  const t = packTemplate(packKey, templateKey);
  if (!t) return null;
  const dict = PACK_DICTIONARIES[lang];
  const tr = (s: string | undefined) => (s ? dict[s] : undefined);
  const d = t.definition;
  const out: TemplateTexts = {};
  if (tr(t.name)) out.name = tr(t.name);
  if (tr(d.intro)) out.intro = tr(d.intro);
  for (const f of d.fields) {
    const ft: NonNullable<TemplateTexts['fields']>[string] = {};
    if (tr(f.label)) ft.label = tr(f.label);
    if (tr(f.help)) ft.help = tr(f.help);
    if (f.type === 'info' && tr(f.text)) ft.text = tr(f.text);
    if (f.type === 'choice' && f.options) {
      const opts = Object.fromEntries(f.options.filter((o) => tr(o.label)).map((o) => [o.key, tr(o.label)!]));
      if (Object.keys(opts).length) ft.options = opts;
    }
    if (Object.keys(ft).length) (out.fields ??= {})[f.key] = ft;
  }
  const actions = Object.fromEntries(d.correctiveActions.filter((a) => tr(a.label)).map((a) => [a.key, tr(a.label)!]));
  if (Object.keys(actions).length) out.correctiveActions = actions;
  return out;
}
