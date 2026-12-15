import type { Lang, TemplateTexts } from '../../../shared/haccp/i18n.ts';

/**
 * Translated texts of a shipped template, keyed `<packKey>/<templateKey>` in `src/server/packs/i18n/<lang>.ts`
 * (design.md of haccp-wave-2, §2). Stub by W0: no catalogs yet, so every template stays German. Lane W2 fills it.
 */
export function packTexts(lang: Lang, packKey: string | null, templateKey: string): TemplateTexts | null {
  void lang;
  void packKey;
  void templateKey;
  return null;
}
