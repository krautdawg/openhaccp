import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ALLERGEN, BUSINESS_TYPE, CLASSIFICATION, DUE_STATUS, EQUIPMENT_KIND, FIELD_TYPE, HAZARD_KIND, KITCHEN_ROLE, LABELS_EN, NOTIFICATION_KIND, STAFF_RECORD_KIND, TEMPLATE_CATEGORY, label } from '../src/shared/haccp/labels.ts';
import { checkText, formatValue, limitText } from '../src/shared/haccp/format.ts';
import { product } from '../src/web/lang/catalog/product.ts';
import { text } from '../src/web/lang/index.ts';
import { baseLang } from '../src/web/pages/haccp/capture/lang.ts';
import type { Me } from '../src/shared/auth.ts';

/**
 * Lane L4 of suite-landing-mcp-english: the HACCP pages and the UI kit speak German and English from the product
 * catalog. Two checks: the catalog is complete (same keys, same placeholders, no German left in English), and no
 * German text is left as a literal in the lane's source files.
 */

const ROOTS = ['src/web/pages/haccp', 'src/web/components/kit'];
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !n.endsWith('.test.ts') ? [p] : [];
  });

/** Words that only German UI text uses. Umlauts and ß count too. */
const GERMAN = /[äöüßÄÖÜ]|\b(und|oder|nicht|der|die|das|den|dem|des|ein|eine|einen|einer|kein|keine|mit|für|von|zum|zur|ist|sind|wird|werden|Du|Dein|Deine|Dir|Dich|noch|auf|aus|bei|nach|wenn|schon|alle|Neu|neue|neuer|Speichern|Abbrechen|Bearbeiten|Hinzufügen|Zurück|Weiter|Schließen|erledigt|Kontrolle|Kontrollen|Gerät|Geräte|Tag|Tage|Woche|Monat|Uhr|Ja|Nein|Grund|Datei|Bitte|anlegen|Anlegen|ändern|löschen|Löschen|wählen|Wählen|keine|Liste|Seite|laden|lädt|Lieferant|Lieferanten|Fehler|Mängel|Mangel|Abweichung|Abweichungen|Vorlage|Vorlagen|Standort|Standorte|Betrieb|heute|Heute|gestern|morgen)\b/;
/** Names of laws and rules stay German in every language (D15), and a few product words. */
const ALLOWED = /^(LMHV|IfSG|LMIDV|VO \(EG\)|VO \(EU\)|Regulation|OpenHACCP|HACCP)/;

interface Hit { file: string; line: number; text: string }

/** JSX text and string literals that look German, except import paths, catalog keys, URL paths and lowercase tokens (route slugs and query values such as "alle"). */
function leftovers(file: string): Hit[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Hit[] = [];
  const add = (node: ts.Node, raw: string) => {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!t || t.startsWith('/') || /^[a-z][a-z_-]*$/.test(t) || ALLOWED.test(t) || !GERMAN.test(t)) return;
    hits.push({ file, line: src.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: t.slice(0, 80) });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    // Keys passed to tx(), t() and text() are not texts.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['tx', 't', 'text', 'translate'].includes(node.expression.text)) {
      node.arguments.slice(1).forEach(visit);
      return;
    }
    if (ts.isJsxText(node)) add(node, node.text);
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node, node.text);
    else if (ts.isTemplateExpression(node)) [node.head, ...node.templateSpans.map((s) => s.literal)].forEach((p) => add(node, p.text));
    ts.forEachChild(node, visit);
  };
  visit(src);
  return hits;
}

describe('English for the HACCP pages and the kit (L4)', () => {
  it('has an English entry for every German key, with the same placeholders and no German left', () => {
    const de = product.de as Record<string, string>;
    const en = product.en as Record<string, string>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const bad = Object.keys(de).filter((k) => {
      const e = en[k] ?? '';
      return !/^(haccp|kit)\./.test(k) || !e.trim() || vars(e).join() !== vars(de[k] ?? '').join() || (GERMAN.test(e) && !/(LMHV|LMIDV|IfSG|TLMV|Verordnung|Gesetz)/.test(e));
    });
    expect(bad).toEqual([]);
  });

  it('leaves no German literal in the HACCP pages and the kit', () => {
    const hits = ROOTS.flatMap(files).flatMap(leftovers);
    expect(hits.map((h) => `${h.file}:${h.line} ${h.text}`)).toEqual([]);
  });

  it('has English labels for every domain list, with the law names unchanged', () => {
    for (const [name, map] of Object.entries({ TEMPLATE_CATEGORY, EQUIPMENT_KIND, KITCHEN_ROLE, BUSINESS_TYPE, ALLERGEN, DUE_STATUS, NOTIFICATION_KIND, STAFF_RECORD_KIND, HAZARD_KIND, CLASSIFICATION, FIELD_TYPE })) {
      const en = LABELS_EN[name as keyof typeof LABELS_EN] as Record<string, string>;
      expect(Object.keys(en).sort(), name).toEqual(Object.keys(map).sort());
    }
    expect(label('en', 'TEMPLATE_CATEGORY', 'hot_holding')).toBe('Hot holding');
    expect(label('de', 'TEMPLATE_CATEGORY', 'hot_holding')).toBe('Heißhalten');
    expect(label('en', 'STAFF_RECORD_KIND', 'ifsg_instruction')).toContain('IfSG');
  });

  it('formats values and limits in the UI language', () => {
    expect(limitText({ min: null, max: 7, unit: '°C' })).toBe('höchstens 7,0 °C');
    expect(limitText({ min: null, max: 7, unit: '°C' }, 'en')).toBe('max. 7.0 °C');
    expect(limitText({ min: 2, max: 7, unit: '°C' }, 'en')).toBe('2.0 to 7.0 °C');
    expect(formatValue({ key: 'ok', type: 'yes_no', label: 'OK' }, true, 'en')).toBe('Yes');
    expect(checkText({ field: 't', label: 'Core temperature', rule: 'range', value: 68, min: 72, max: null, unit: '°C' } as never, 'en')).toBe('Core temperature 68.0 °C, min. 72.0 °C');
    expect(text('en', 'kit.status.overdue')).toBe('Overdue');
  });

  it('starts capture in the UI language for personal accounts, but not on stations (5.2)', () => {
    const person = { station: false, stationProfile: null, staffLanguage: null } as unknown as Me;
    expect(baseLang(person, 'en')).toBe('en');
    expect(baseLang(person)).toBe('de');
    expect(baseLang({ ...person, staffLanguage: 'tr' } as Me, 'en')).toBe('tr');
    const station = { station: true, stationProfile: { languages: ['de', 'pl'], defaultLanguage: 'pl' }, staffLanguage: null } as unknown as Me;
    expect(baseLang(station, 'en')).toBe('pl');
  });
});
