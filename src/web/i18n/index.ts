import { createContext, createElement, useCallback, useContext, type ReactNode } from 'react';
import { isLang, RTL, type Lang } from '../../shared/haccp/i18n.ts';
import { ar } from './ar.ts';
import { de, type Catalog, type Key } from './de.ts';
import { en } from './en.ts';
import { pl } from './pl.ts';
import { ro } from './ro.ts';
import { tr } from './tr.ts';
import { uk } from './uk.ts';

/**
 * Capture languages at runtime (design.md of haccp-wave-2, §6): `I18nProvider`, `useT`, `CaptureScope` (lang and dir
 * on its own element only), number formatting with Latin digits and a parser for comma and dot. Owner screens do not
 * use this: they stay German.
 */

export type { Key, Lang };
export const CATALOGS: Record<Lang, Catalog> = { de, en, tr, pl, ro, uk, ar };

/** The text of a key in a language, German when missing; `{name}` placeholders are filled from vars. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>) {
  const text = CATALOGS[lang]?.[key] ?? de[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

const LangContext = createContext<Lang>('de');

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return createElement(LangContext.Provider, { value: lang }, children);
}

export const useLang = () => useContext(LangContext);

/** `t(key, vars)` in the language of the nearest provider (German outside any). */
export function useT() {
  const lang = useLang();
  return useCallback((key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

/** Wraps capture UI: sets `lang` and `dir` (rtl for Arabic) on this element only, and provides the language. */
export function CaptureScope({ lang, children, className }: { lang: Lang; children: ReactNode; className?: string }) {
  return createElement('div', { lang, dir: RTL.has(lang) ? 'rtl' : 'ltr', className }, createElement(LangContext.Provider, { value: lang }, children));
}

/** 4.5 → "4,5" in German, "4.5" in English; Latin digits in every language, so temperatures read the same. */
export function formatValue(lang: Lang, n: number, decimals = 1) {
  return new Intl.NumberFormat(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false }).format(n);
}

/** "4,5", "4.5", "-3", "−18" → number; anything else → null. Accepts comma and dot whatever the language. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/[−–]/g, '-').replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const STORAGE_KEY = 'ohaccp.lang';

/** The device's chosen capture language (Heute's language button), or null. */
export function deviceLang(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

export function setDeviceLang(lang: Lang | null) {
  try {
    if (lang) localStorage.setItem(STORAGE_KEY, lang);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode without storage: the choice lasts for this page only.
  }
}
