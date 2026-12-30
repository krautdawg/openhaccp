import { fold, stem } from '../../../../shared/labels/ingredient.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { parseNumber } from './numbers.ts';

/** One line of a pasted recipe. `grams` is null when the line has no weight in g or kg: it stays open, nothing is converted. */
export interface RecipeLine { raw: string; name: string; grams: number | null }

const WEIGHT = /(^|[\s(:;,–-])(\d[\d.,]*)\s*(kilogramm|gramm|kg|gr|g)(?![\p{L}\d])\.?/giu;
/** Words that say the weight is no measured weight, or not the weight of the whole row („2 Eier à 60 g“). */
const UNSURE = /(^|\s)(ca|circa|etwa|ungefähr|rund|knapp|gut|about|approx|je|à|a|x|×|bis|oder|to|or|each)(?=[\s.\d]|$)|\d\s*[x×]|\d\s*[-–]\s*$/iu;
const UNITS = /^[\d.,/½¼¾⅓⅔\s–-]+(stück|stk|st|el|tl|esslöffel|teelöffel|prisen?|päckchen|pck|pkg|bund|tassen?|becher|dosen?|zehen?|msp|messerspitzen?|ml|cl|dl|liter|l|mg|tbsp|tsp|cups?|pinch(?:es)?|pieces?)?\.?(\s+|$)/iu;

/** Reads a recipe as people write it down, one ingredient per line. */
export function parseRecipe(source: string, lang: UiLang): RecipeLine[] {
  return source.split(/\r?\n/).map((l) => l.replace(/^[\s•*·–-]+/, '').trim()).filter((l) => /\p{L}/u.test(l)).map((raw) => {
    const found = [...raw.matchAll(WEIGHT)];
    const one = found.length === 1 ? found[0]! : null;
    // The match takes an opening bracket with it („Haselnüsse (200 g, geröstet)“), so its partner goes too.
    const after = one ? raw.slice(one.index + one[0].length) : '';
    const rest = one ? `${raw.slice(0, one.index)} ${one[1] === '(' ? after.replace(')', '') : after}` : raw;
    const name = rest.replace(UNITS, '').replace(/^[\s:;,()–-]+|[\s:;,(–-]+$/g, '').replace(/\(\s*\)/g, '').replace(/\s+(?=[\s,;])/g, '').replace(/\s+/g, ' ').trim();
    const n = one ? parseNumber(one[2]!, lang) : null;
    // A count in front of the name („2 Eier 60 g“) leaves open whether the weight is for one or for all.
    const counted = /^[\d½¼¾⅓⅔]+([.,/]\d+)?\s/.test(rest.trim());
    if (!one || !n || counted || UNSURE.test(rest) || UNSURE.test(raw.slice(0, one.index + one[1]!.length))) return { raw, name: name || raw, grams: null };
    const grams = Math.round(n * (/^k/i.test(one[3]!) ? 1000 : 1) * 1000) / 1000;
    return { raw, name: name || raw, grams: grams > 0 ? grams : null };
  });
}

const words = (s: string) => s.split(/[^\p{L}\d]+/u).filter((w) => w.length > 1).map(stem);
/** Same name apart from capitals, umlauts and plural: only then an ingredient is filled in. */
export function sameIngredient<T extends { name: string }>(name: string, all: T[]): T | undefined {
  const exact = all.filter((i) => fold(i.name.trim()) === fold(name.trim()));
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const key = words(name).join(' ');
  const like = all.filter((i) => key && words(i.name).join(' ') === key);
  return like.length === 1 ? like[0] : undefined;
}
/** Ingredients that share a word, offered first. */
export function similarIngredients<T extends { name: string }>(name: string, all: T[]): T[] {
  const w = words(name).filter((x) => x.length > 3);
  return all.filter((i) => words(i.name).some((x) => w.some((y) => x.includes(y) || (x.length > 3 && y.includes(x)))));
}
