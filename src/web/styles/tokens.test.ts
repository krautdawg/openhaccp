import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../../shared/brand.ts';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
/** A colour token in one theme: `light-dark(a, b)` or one value for both. */
function token(name: string, theme: 'light' | 'dark') {
  const m = css.match(new RegExp(`--${name}: (?:light-dark\\((#\\w{6}), (#\\w{6})\\)|(#\\w{6}));`));
  if (!m) throw new Error(`--${name} is not a hex colour`);
  return (m[3] ?? (theme === 'light' ? m[1] : m[2]))!;
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const GROUNDS = ['ground', 'surface', 'paper'];
const TEXT: [string, string[]][] = [
  ['ink', [...GROUNDS, 'surface-sunk', 'accent-soft', 'danger-soft', 'ok-soft', 'warn-soft']],
  ['ink-2', [...GROUNDS, 'surface-sunk']],
  ['ink-3', GROUNDS],
  ['accent', [...GROUNDS, 'accent-soft']],
  ['ok', [...GROUNDS, 'ok-soft']],
  ['warn', [...GROUNDS, 'warn-soft']],
  ['danger', [...GROUNDS, 'danger-soft']],
  ['open', ['open-soft']],
  ['accent-ink', ['accent', 'accent-hover']],
  ['ink-inverse', ['ink', 'ok', 'danger']],
  ['ink-inverse-2', ['ink']],
  ['rail-ink', ['rail', 'rail-raised']],
  ['rail-ink-muted', ['rail']],
  ['plate', ['rail-raised']],
  ['plate-ink', ['plate']],
  ['demo-ink', ['demo']],
];
const BOUNDARIES: [string, string[]][] = [
  ['line-strong', GROUNDS],
  ['focus', GROUNDS],
  ['focus-on-dark', ['rail', 'rail-raised']],
  ['focus-on-inverse', ['ink']],
];

describe.each(['light', 'dark'] as const)('tokens, %s theme', (theme) => {
  const pairs = (list: [string, string[]][]) => list.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const));
  it.each(pairs(TEXT))('text %s on %s has at least 4.5:1', (fg, bg) => {
    expect(contrast(token(fg, theme), token(bg, theme))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(pairs(BOUNDARIES))('boundary %s on %s has at least 3:1', (fg, bg) => {
    expect(contrast(token(fg, theme), token(bg, theme))).toBeGreaterThanOrEqual(3);
  });
  it('gives the browser bars the colour of the rail', () => {
    expect(theme === 'light' ? BRAND.themeColor : BRAND.themeColorDark).toBe(token('rail', theme));
  });
});
