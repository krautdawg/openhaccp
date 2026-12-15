import { describe, expect, it } from 'vitest';
import { PACKS } from '../../src/server/packs/index.ts';
import { commonPack } from '../../src/server/packs/common.ts';
import { PACK_DICTIONARIES, packTexts } from '../../src/server/packs/i18n/index.ts';
import { LANGS, localizeTexts, type Lang } from '../../src/shared/haccp/i18n.ts';
import { CATALOGS } from '../../src/web/i18n/index.ts';
import { de, type Key } from '../../src/web/i18n/de.ts';

const OTHER = LANGS.filter((l): l is Exclude<Lang, 'de'> => l !== 'de');
/** Keys added to de.ts after the W2 catalogs were written; W7 translates them and empties this list. */
const PENDING: Key[] = [];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('capture catalogs', () => {
  for (const lang of OTHER) {
    it(`${lang}: every German key, no empty strings, same placeholders`, () => {
      const cat = CATALOGS[lang];
      const missing = (Object.keys(de) as Key[]).filter((k) => !(k in cat) && !PENDING.includes(k));
      expect(missing).toEqual([]);
      for (const [k, v] of Object.entries(cat) as [Key, string][]) {
        expect(k in de, `${lang}: unknown key ${k}`).toBe(true);
        expect(v.trim(), `${lang}: ${k} empty`).not.toBe('');
        expect(placeholders(v), `${lang}: ${k}`).toEqual(placeholders(de[k]));
      }
    });
  }
});

/** Every German string of a shipped template that a person reads while capturing. */
function germanStrings(t: (typeof commonPack.templates)[number]) {
  const d = t.definition;
  const out = [t.name, ...(d.intro ? [d.intro] : []), ...d.correctiveActions.map((a) => a.label)];
  for (const f of d.fields) {
    out.push(f.label);
    if (f.help) out.push(f.help);
    if (f.type === 'info' && f.text) out.push(f.text);
    if (f.type === 'choice') out.push(...(f.options ?? []).map((o) => o.label));
  }
  return out;
}

describe('pack texts', () => {
  const packs = [...PACKS, commonPack];
  const all = new Set(packs.flatMap((p) => p.templates.flatMap(germanStrings)));

  for (const lang of OTHER) {
    it(`${lang}: every text of the seven trade packs and common, and no text that no pack has`, () => {
      const dict = PACK_DICTIONARIES[lang];
      expect([...all].filter((s) => !dict[s])).toEqual([]);
      expect(Object.keys(dict).filter((s) => !all.has(s))).toEqual([]);
      expect(Object.values(dict).filter((v) => !v.trim())).toEqual([]);
    });
  }

  it('packTexts gives name, fields, options and actions; German and unknown templates give null', () => {
    const t = packTexts('en', 'restaurant', 'chill');
    expect(t?.name).toBe(PACK_DICTIONARIES.en['Kühltemperatur']);
    expect(Object.keys(t?.fields ?? {}).length).toBeGreaterThan(0);
    expect(Object.keys(t?.correctiveActions ?? {}).length).toBeGreaterThan(0);
    expect(packTexts('de', 'restaurant', 'chill')).toBeNull();
    expect(packTexts('en', 'restaurant', 'no-such-template')).toBeNull();
    expect(packTexts('en', null, 'chill')).toBeNull();
    const incident = packTexts('ar', 'common', 'incident');
    expect(incident?.fields?.kind?.options && Object.keys(incident.fields.kind.options).length).toBeGreaterThan(0);
  });

  it('localizeTexts falls back to German per string the owner changed', () => {
    const shipped = packs.find((p) => p.key === 'restaurant')!.templates.find((x) => x.key === 'chill')!;
    const german = { ...shipped.definition, name: shipped.name };
    const first = shipped.definition.fields[0]!;
    const changed = { ...german, fields: german.fields.map((f) => (f.key === first.key ? { ...f, label: 'Temperatur innen hinten' } : f)) };
    const texts = localizeTexts(changed, german, packTexts('en', 'restaurant', 'chill'));
    expect(texts.fields?.[first.key]?.label).toBeUndefined();
    expect(texts.name).toBe(PACK_DICTIONARIES.en['Kühltemperatur']);
    expect(Object.keys(texts.correctiveActions ?? {}).length).toBe(shipped.definition.correctiveActions.length);
  });
});
