import { ALLERGEN_WORDS, parseMarks } from '../../../../shared/labels/ingredient.ts';

/** Label text as a person edits it: the plain words and which parts are bold. The API stores the same with `[[ ]]`. */
export interface Marked { text: string; marks: [number, number][] }

export function fromApi(s: string): Marked {
  let text = '';
  const marks: Marked['marks'] = [];
  for (const r of parseMarks(s)) {
    if (r.bold) marks.push([text.length, text.length + r.text.length]);
    text += r.text;
  }
  return { text, marks };
}

export function toApi({ text, marks }: Marked): string {
  let out = '';
  let at = 0;
  for (const [a, b] of marks) {
    out += `${text.slice(at, a)}[[${text.slice(a, b)}]]`;
    at = b;
  }
  return (out + text.slice(at)).trim();
}

/** The field was edited: marks before and after the change stay with their words, a mark the change cuts into goes. */
export function edit(m: Marked, typed: string): Marked {
  // Square brackets are the storage form of a mark; a person who types them means round ones.
  const next = typed.replace(/\[/g, '(').replace(/\]/g, ')');
  const max = Math.min(m.text.length, next.length);
  let start = 0;
  while (start < max && m.text[start] === next[start]) start++;
  let tail = 0;
  while (tail < max - start && m.text[m.text.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const end = m.text.length - tail;
  const shift = next.length - m.text.length;
  return { text: next, marks: m.marks.flatMap(([a, b]): Marked['marks'] => (b <= start ? [[a, b]] : a >= end ? [[a + shift, b + shift]] : [])) };
}

/** Highlights a range, or takes the highlight away when it touches one. Spaces at the edges stay outside. */
export function toggle(m: Marked, from: number, to: number): Marked {
  while (from < to && /\s/.test(m.text[from]!)) from++;
  while (to > from && /\s/.test(m.text[to - 1]!)) to--;
  if (from >= to) return m;
  const rest = m.marks.filter(([a, b]) => b <= from || a >= to);
  if (rest.length < m.marks.length) return { ...m, marks: rest };
  return { ...m, marks: [...rest, [from, to] as [number, number]].sort((x, y) => x[0] - y[0]) };
}

/** Adds the name of an allergen that the text does not contain: „Butter“ becomes „Butter (Milch)“. */
export function append(m: Marked, name: string): Marked {
  const base = m.text.trimEnd();
  const at = base.length + (base ? 2 : 1);
  return { text: `${base}${base ? ' ' : ''}(${name})`, marks: [...m.marks, [at, at + name.length]] };
}

export interface Piece { from: number; to: number; text: string; bold: boolean }
/** The words to tap. A word that contains a name of Annex II offers just that name: „Weizen“ in „Weizenmehl“. */
export function pieces({ text, marks }: Marked): Piece[] {
  const out: Piece[] = [];
  for (const w of text.matchAll(/[\p{L}\p{N}\p{M}-]+/gu)) {
    const start = w.index;
    const end = start + w[0].length;
    const cuts = new Set([start, end]);
    const inside = marks.filter(([a, b]) => a < end && b > start);
    if (inside.length) for (const [a, b] of inside) { cuts.add(Math.max(a, start)); cuts.add(Math.min(b, end)); }
    else {
      const hit = ALLERGEN_WORDS.map((re) => re.exec(w[0])).filter((x) => x !== null).sort((x, y) => y[0].length - x[0].length)[0];
      if (hit) { cuts.add(start + hit.index); cuts.add(start + hit.index + hit[0].length); }
    }
    const c = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < c.length - 1; i++) out.push({ from: c[i]!, to: c[i + 1]!, text: text.slice(c[i], c[i + 1]), bold: marks.some(([a, b]) => a <= c[i]! && b >= c[i + 1]!) });
  }
  return out;
}
