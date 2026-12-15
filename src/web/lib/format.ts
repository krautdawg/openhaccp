import { useMemo } from 'react';
import type { UiLang } from '../../shared/lang.ts';
import { useUiLang } from '../lang/index.ts';

/** Locale of an interface language: German formats for de, British (day first, 24 h) for en. */
export const localeOf = (lang: UiLang) => (lang === 'en' ? 'en-GB' : 'de-DE');

/** 1536 → "1,5 KB" (de) or "1.5 KB" (en) */
export function bytes(n: number, lang: UiLang = 'de') {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString(localeOf(lang), { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

/** A calendar day `YYYY-MM-DD` without a time zone: "31.12.2026" (de) or "31/12/2026" (en). */
export function day(date: string | null | undefined, lang: UiLang = 'de') {
  if (!date) return '';
  const [y, m, d] = date.slice(0, 10).split('-');
  return lang === 'en' ? `${d}/${m}/${y}` : `${d}.${m}.${y}`;
}

/** Dates, times, numbers and sizes in the current interface language. */
export function useFormat() {
  const { lang } = useUiLang();
  return useMemo(() => {
    const loc = localeOf(lang);
    return {
      lang,
      /** A calendar day `YYYY-MM-DD` (legal dates never pass through a time zone). */
      day: (date: string | null | undefined) => day(date, lang),
      /** The date of a timestamp. */
      date: (iso: string, opts?: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString(loc, opts),
      /** Date and time of a timestamp, short by default. */
      dateTime: (iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' }) => new Date(iso).toLocaleString(loc, opts),
      num: (n: number) => n.toLocaleString(loc),
      bytes: (n: number) => bytes(n, lang),
    };
  }, [lang]);
}
