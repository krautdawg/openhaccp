import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shell } from '../src/web/lang/catalog/shell.ts';
import { text } from '../src/web/lang/index.ts';
import { ACTION_LABEL, copyName, FIELD_LABEL, MODULE_LABEL } from '../src/shared/access.ts';
import { waitingRows } from '../src/web/lib/waiting.ts';
import { bytes, day } from '../src/web/lib/format.ts';
import { nav } from '../src/web/lib/nav.ts';
import type { OverviewCounts } from '../src/shared/auth.ts';

/** Lane L3 of suite-landing-mcp-english: the shell catalog is complete, and the shell files hold no German left over. */

const de = shell.de as Record<string, string>;
const en = shell.en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('shell catalog', () => {
  it('has a German and an English text for every key, with the same placeholders', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    for (const k of Object.keys(de)) {
      expect(de[k]!.trim(), `de ${k}`).not.toBe('');
      expect(en[k]!.trim(), `en ${k}`).not.toBe('');
      expect(vars(en[k]!), `placeholders of ${k}`).toEqual(vars(de[k]!));
    }
  });

  it('keeps its keys inside the L3 prefixes', () => {
    const own = /^(shell|auth|setup|overview|persons|documents|tasks|comm|settings|nav)\./;
    for (const k of Object.keys(de)) expect(k, k).toMatch(own);
  });

  it('covers every module, field and audit action the shared labels know', () => {
    for (const m of Object.keys(MODULE_LABEL)) expect(de[`settings.module.${m}`], m).toBe(MODULE_LABEL[m]);
    for (const f of Object.keys(FIELD_LABEL)) expect(de[`settings.field.${f}`], f).toBe(FIELD_LABEL[f]);
    for (const a of Object.keys(ACTION_LABEL)) expect(de[`settings.action.${a}`], a).toBe(ACTION_LABEL[a]);
  });

  it('labels every navigation entry in both languages', () => {
    for (const n of nav) {
      expect(de[n.label], n.path).toBeTruthy();
      expect(en[n.label], n.path).toBeTruthy();
    }
  });
});

describe('shell texts in use', () => {
  const counts = { openDeviations: 2, sensorAlarms: 1, overdueFindings: 0, missedDues: 1, staffDue: 0, setup: { haccp: true, mfa: false, orgDetails: true, users: null } } as unknown as OverviewCounts;

  it('builds the waiting rows in the requested language', () => {
    const rowsDe = waitingRows(counts, 'de');
    const rowsEn = waitingRows(counts, 'en');
    expect(rowsDe.map((r) => r.what)).toEqual(['2 offene Abweichungen', '1 Fühler-Alarm', '1 versäumte Kontrolle', 'Erste Schritte: 1 von 3 offen']);
    expect(rowsEn.map((r) => r.what)).toEqual(['2 open deviations', '1 sensor alarm', '1 missed check', 'First steps: 1 of 3 open']);
    expect(rowsEn.at(-1)!.why).toBe('Next: Set up a second factor.');
    // Without a language the rows stay German, as before.
    expect(waitingRows(counts)).toEqual(rowsDe);
  });

  it('formats days and sizes in German and English', () => {
    expect(day('2026-12-31', 'de')).toBe('31.12.2026');
    expect(day('2026-12-31', 'en')).toBe('31/12/2026');
    expect(bytes(1536, 'de')).toBe('1,5 KB');
    expect(bytes(1536, 'en')).toBe('1.5 KB');
  });

  it('fills placeholders and copies role names in the interface language', () => {
    expect(text('en', 'persons.count.many', { count: 3 })).toBe('3 people');
    expect(copyName('Koch', [{ name: 'Koch' }], text('en', 'settings.copySuffix'))).toBe('Koch (copy)');
    expect(copyName('Koch (copy)', [{ name: 'Koch (copy)' }], 'copy')).toBe('Koch (copy 2)');
    expect(copyName('Koch', [])).toBe('Koch (Kopie)');
  });
});

// ---- German left in the shell files -------------------------------------------------------------------------------

const ROOT = join(import.meta.dirname, '..');
/** The files of lane L3 (design.md §9), minus the catalog and the exceptions below. */
function laneFiles(): string[] {
  const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = [
    ...walk('src/web/components').filter((f) => !f.includes('/kit/') && !f.endsWith('LangSwitch.tsx')),
    ...readdirSync(join(ROOT, 'src/web/pages')).filter((f) => f.endsWith('.tsx')).map((f) => `src/web/pages/${f}`),
    ...walk('src/web/pages/settings').filter((f) => !f.endsWith('Agents.tsx')),
    ...walk('src/web/lib'),
  ];
  // Design.tsx is the developer reference of the kit (/design) with sample kitchen data; it stays German (hand-off note).
  return files.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && !f.endsWith('pages/Design.tsx'));
}

/** Code without comments, so German explanations in comments do not count. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
/** Data, not interface text: search keywords (bilingual by design), role names stored in the database, the ids of
 * sign-in errors in the URL fragment, and the umlaut transliteration of field keys. */
const ALLOWED = [/keywords: '/, /'Inhaber:in'/, /const OIDC_ERRORS = \[/, /\.replace\(\/ä\/g, 'ae'\)/];
const GERMAN = [
  /[äöüÄÖÜß]/,
  // Common German words as interface text: inside JSX text or a quoted string that holds a space.
  /(>|['"`])[^<>'"`{}]*\b(und|oder|nicht|keine?|Bitte|Dein[e]?|wird|werden|mit|für|noch|Alle|Speichern|Abbrechen|Löschen|anlegen|Zurück|hinzufügen)\b[^<>'"`{}]*(<|['"`])/,
];

function germanLeft(): string[] {
  const hits: string[] = [];
  for (const f of laneFiles()) {
    stripComments(readFileSync(join(ROOT, f), 'utf8')).split('\n').forEach((line, i) => {
      if (ALLOWED.some((a) => a.test(line))) return;
      if (GERMAN.some((g) => g.test(line))) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  return hits;
}

describe('German left in the shell files', () => {
  it('finds none outside the catalog', () => {
    expect(germanLeft()).toEqual([]);
  });
});
