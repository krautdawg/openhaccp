import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fold, NUTRIENTS, stem, type BlsHit, type Reading } from '../../shared/labels/ingredient.ts';

/** The nutrient database BLS 4.0 (CC BY 4.0, see bls/LICENSE.md), read on first use and kept in memory. */

interface Food extends BlsHit { words: string[]; english: string[] }

/** `-` is a missing value, never 0; traces and values below a detection limit keep their own state. */
export function readState(raw: string): Reading {
  if (raw === '' || raw === '-') return { state: 'missing' };
  if (raw === 'TR') return { state: 'trace' };
  if (raw.startsWith('<')) return { state: 'below_limit' };
  const amount = Number(raw);
  if (!Number.isFinite(amount)) throw new Error(`BLS: unknown value ${raw}`);
  return { state: 'value', amount };
}

const cells = (line: string) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1]?.replace(/""/g, '"') ?? m[2] ?? '');
const split = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
const COOKED = /ge(kocht|backen|braten|gart|dünstet|schmort|grillt|röstet|dämpft)|überbacken|frittiert|blanchiert|pochiert/i;

let foods: Map<string, Food> | undefined;
export function blsFoods(): Map<string, Food> {
  if (foods) return foods;
  const lines = gunzipSync(readFileSync(new URL('./bls/bls-4.0.csv.gz', import.meta.url))).toString('utf8').trimEnd().split('\n').slice(1);
  foods = new Map(lines.map((line) => {
    const c = cells(line);
    const energy = readState(c[14]!);
    // The columns stand in the order of NUTRIENTS.
    const values = Object.fromEntries(NUTRIENTS.map((k, i) => [k, readState(c[3 + i]!)])) as Food['values'];
    return [c[0]!, { code: c[0]!, name: c[1]!, nameEn: c[2]!, cooked: COOKED.test(c[1]!), salted: /(?<!un)gesalzen/i.test(c[1]!), energyKj: energy.amount ?? null, values, words: split(c[1]!), english: split(c[2]!) }];
  }));
  return foods;
}

/** Words of the trade the BLS files under another name; used only when the word itself finds nothing. */
const SYNONYMS: Record<string, string> = { puderzucker: 'zucker weiss', staubzucker: 'zucker weiss', kochsalz: 'speisesalz' };
/** Everyday words and the basic food meant by them, checked by hand against BLS 4.0. */
const MEANT: Record<string, string[]> = {
  ei: ['E111100'], eier: ['E111100'], milch: ['M111300'], salz: ['R111000'], hefe: ['R459000', 'R458000'], sahn: ['M173800', 'M173900'], quark: ['M713100'],
    zucker: ['S111000'], zwiebel: ['G480100'], mehl: ['C214100', 'C214200', 'C223300'], kase: ['M402600'],
};
/** Bread, pastry, drinks other than water, sausages, fillings and ready-made dishes: rarely an ingredient, so they stand below the basic foods. */
const DISH = /^([BDWXY]|N[2-9]|R9)/;
const PROCESSED = /getrocknet|pulver|konserve|tiefgefroren|geräuchert|instant|gezuckert|gesüßt/i;

/**
 * How well a name answers the word: 0 its first word (also written apart, „Weizen Mehl“), 1 the kind of thing its first word
 * names („Speisezwiebel“), 2 the start of the first word, 3 a later word, 4 inside any word, null not there.
 */
function match(words: string[], w: string): number | null {
  const places = words.flatMap((word, i) => {
    let joined = '';
    for (let j = i; j < words.length && joined.length < w.length; j++) joined += words[j]!;
    const whole = joined === w || stem(joined) === w;
    if (whole) return [i ? 3 : 0];
    if (!i && (word.endsWith(w) || stem(word).endsWith(w))) return [1];
    return joined.startsWith(w) ? [i ? 4 : 2] : word.includes(w) ? [4] : [];
  });
  return places.length ? Math.min(...places) : null;
}
const matchAll = (words: string[], asked: string[]) => asked.reduce<number | null>((sum, w) => {
  const m = match(words, w);
  return sum === null || m === null ? null : sum + m;
}, 0);

/** Foods whose name contains every word asked for: basic before dish, whole word before part, raw before processed, unsalted before salted. */
export function searchBls(q: string): BlsHit[] {
  const asked = split(q).map(stem);
  if (!asked.length) return [];
  const meant = asked.length === 1 ? (MEANT[asked[0]!] ?? []) : [];
  const find = (words: string[]) => [...blsFoods().values()].flatMap((f) => {
    const de = matchAll(f.words, words);
    const place = de ?? (matchAll(f.english, words) === null ? null : 20);
    if (place === null && !meant.includes(f.code)) return [];
    const first = meant.includes(f.code) ? meant.indexOf(f.code) : meant.length;
    return [{ f, rank: [first, DISH.test(f.code) ? 1 : 0, place ?? 0, f.cooked ? 3 : PROCESSED.test(f.name) ? 2 : f.words.includes('roh') ? 0 : 1, f.salted ? 1 : 0, f.name.length] }];
  });
  let found = find(asked);
  if (!found.length) found = find(asked.flatMap((w) => (SYNONYMS[w] ?? w).split(' ')));
  return found
    .sort((a, b) => a.rank.reduce((d, v, i) => d || v - b.rank[i]!, 0) || a.f.name.localeCompare(b.f.name, 'de'))
    .slice(0, 25)
    .map(({ f: { code, name, nameEn, cooked, salted, energyKj, values } }) => ({ code, name, nameEn, cooked, salted, energyKj, values }));
}
