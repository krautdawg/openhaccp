/**
 * UI languages of the whole app (decision D15 of suite-landing-mcp-english). Product-neutral (chassis): a product may
 * add capture or content languages of its own, but the interface speaks these.
 */
export const UI_LANGS = ['de', 'en'] as const;
export type UiLang = (typeof UI_LANGS)[number];
export const isUiLang = (v: unknown): v is UiLang => typeof v === 'string' && (UI_LANGS as readonly string[]).includes(v);

/** Each language in its own name, for the switch. */
export const UI_LANG_NAME: Record<UiLang, string> = { de: 'Deutsch', en: 'English' };

/** Cookie that keeps a visitor's choice (signed in or not), one year. */
export const LANG_COOKIE = 'ui_lang';
