import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fold, NUTRIENTS, stem, type BlsHit, type Reading } from '../../shared/labels/ingredient.ts';

/** The nutrient database BLS 4.0 (CC BY 4.0, see bls/LICENSE.md), read on first use and kept in memory. */

interface Food extends BlsHit { squeezed: string; english: string }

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
const squeeze = (s: string) => fold(s).replace(/[^a-z0-9]/g, '');
const COOKED = /ge(kocht|backen|braten|gart|dünstet|schmort|grillt|röstet|dämpft)|frittiert|blanchiert|pochiert/i;

let foods: Map<string, Food> | undefined;
export function blsFoods(): Map<string, Food> {
  if (foods) return foods;
  const lines = gunzipSync(readFileSync(new URL('./bls/bls-4.0.csv.gz', import.meta.url))).toString('utf8').trimEnd().split('\n').slice(1);
  foods = new Map(lines.map((line) => {
    const c = cells(line);
    const energy = readState(c[14]!);
    // The columns stand in the order of NUTRIENTS.
    const values = Object.fromEntries(NUTRIENTS.map((k, i) => [k, readState(c[3 + i]!)])) as Food['values'];
    return [c[0]!, { code: c[0]!, name: c[1]!, nameEn: c[2]!, cooked: COOKED.test(c[1]!), energyKj: energy.amount ?? null, values, squeezed: squeeze(c[1]!), english: squeeze(c[2]!) }];
  }));
  return foods;
}

/** Words of the trade the BLS files under another name. */
const SYNONYMS: Record<string, string> = { kuverture: 'schokolade', puderzucker: 'zucker weiss', staubzucker: 'zucker weiss', kochsalz: 'speisesalz' };

/** Foods whose name contains every word asked for; names that start with it, raw foods and short names first. */
export function searchBls(q: string): BlsHit[] {
  const words = fold(q).split(/[^a-z0-9]+/).filter(Boolean).flatMap((w) => (SYNONYMS[stem(w)] ?? SYNONYMS[w] ?? w).split(' ')).map(stem);
  if (!words.length) return [];
  const rank = (f: Food) => (f.squeezed.startsWith(words[0]!) ? 0 : 2) + (f.cooked ? 1 : 0);
  return [...blsFoods().values()]
    .filter((f) => words.every((w) => f.squeezed.includes(w)) || words.every((w) => f.english.includes(w)))
    .sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.name.localeCompare(b.name, 'de'))
    .slice(0, 25)
    .map(({ code, name, nameEn, cooked, energyKj, values }) => ({ code, name, nameEn, cooked, energyKj, values }));
}
