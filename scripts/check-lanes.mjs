// Checks design.md §8 of an OpenSpec change: no owned path of one lane among W1-W6 equals or lies inside a path of
// another. Usage: node scripts/check-lanes.mjs openspec/changes/haccp-wave-2/design.md
import { readFileSync } from 'node:fs';

const text = readFileSync(process.argv[2] ?? 'openspec/changes/haccp-wave-2/design.md', 'utf8');
const section = text.slice(text.indexOf('## 8. Build lanes'), text.indexOf('## 9.'));
const expand = (p) => {
  const m = p.match(/^(.*)\{([^}]+)\}(.*)$/);
  return m ? m[2].split(',').flatMap((x) => expand(`${m[1]}${x.trim()}${m[3]}`)) : [p];
};
const lanes = [];
for (const row of section.split('\n').filter((l) => /^\| W[1-6] /.test(l))) {
  const [, name, owns] = row.split('|').map((c) => c.trim());
  const paths = [...owns.matchAll(/`([^`]+)`/g)].flatMap((m) => expand(m[1])).map((p) => p.replace(/\/\*\*$/, ''));
  lanes.push({ name: name.split(' ')[0], paths });
}
const inside = (a, b) => a === b || a.startsWith(`${b}/`);
const clashes = [];
for (const [i, a] of lanes.entries())
  for (const b of lanes.slice(i + 1))
    for (const p of a.paths) for (const q of b.paths) if (inside(p, q) || inside(q, p)) clashes.push(`${a.name} ${p} <-> ${b.name} ${q}`);
const dupes = lanes.flatMap((l) => l.paths.filter((p, i) => l.paths.indexOf(p) !== i).map((p) => `${l.name} lists ${p} twice`));
console.log(`${lanes.length} lanes, ${lanes.reduce((n, l) => n + l.paths.length, 0)} owned paths`);
for (const c of [...clashes, ...dupes]) console.log(`CLASH ${c}`);
process.exit(clashes.length || dupes.length || lanes.length !== 6 ? 1 : 0);
