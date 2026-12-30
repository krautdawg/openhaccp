import type { UiLang } from '../../../../shared/lang.ts';

/**
 * A typed number, or null when it cannot be read for certain. „1.250“ in a German text is 1250 or 1,25: a factor of
 * 1000 in a recipe, so it is never guessed. „0.125“ is clear, and so is „1.250,5“.
 */
export function parseNumber(raw: string, lang: UiLang): number | null {
  const s = raw.trim().replace(/[\s\u00a0\u202f’']/g, '');
  const [decimal, group] = lang === 'en' ? ['.', ','] : [',', '.'];
  if (!/^\d+([.,]\d+)*$/.test(s)) return null;
  if (s.includes(decimal)) {
    const [whole, frac, ...more] = s.split(decimal);
    if (more.length || frac!.includes(group)) return null;
    if (whole!.includes(group) && !/^[1-9]\d{0,2}(\.\d{3}|,\d{3})+$/.test(whole!)) return null;
    return Number(`${whole!.split(group).join('')}.${frac}`);
  }
  if (!s.includes(group)) return Number(s);
  const parts = s.split(group);
  if (parts.length > 2 || (parts[1]!.length === 3 && !/^0/.test(parts[0]!))) return null;
  return Number(parts.join('.'));
}

/** A number for an input field, without thousands separators, so that it reads back the same. */
export const showNumber = (n: number | null | undefined, lang: UiLang) => (n == null ? '' : String(n).replace('.', lang === 'en' ? '.' : ','));
/** Grams for reading: at most `digits` decimals, nothing rounded to a false 0. */
export function showGrams(n: number, lang: UiLang, digits = 2): string {
  const low = 10 ** -digits;
  const loc = lang === 'en' ? 'en-GB' : 'de-DE';
  if (n > 0 && n < low) return `< ${low.toLocaleString(loc, { maximumFractionDigits: digits })}`;
  return n.toLocaleString(loc, { maximumFractionDigits: digits });
}
