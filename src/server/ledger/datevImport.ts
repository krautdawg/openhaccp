// Pure parsers for the two ledger imports: the chart of accounts as CSV (own format, common DATEV-style headers,
// EXTF Sachkontenbeschriftung) and the DATEV EXTF Buchungsstapel (format 700, category 21).
import { createHash } from 'node:crypto';
import { parseCsvLines, uniqueHeaders } from '../../shared/import.ts';
import type { LedgerAccountTable, Sphere } from '../db.ts';

type Kind = LedgerAccountTable['kind'];
const norm = (s: string) => s.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** "1.234,56" or "1234,56" or "1234.56" → cents; anything else → null. */
export function cents(v: string): number | null {
  const s = v.trim();
  let m = s.match(/^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/);
  if (m) return Number(m[1]!.replaceAll('.', '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  m = s.match(/^(\d+)\.(\d{1,2})$/);
  return m ? Number(m[1]) * 100 + Number(m[2]!.padEnd(2, '0')) : null;
}

// ---------- Chart of accounts ----------

export const CHART_COLUMNS = ['Konto', 'Bezeichnung', 'Art', 'Sphäre', 'DATEV-Konto', 'aktiv', 'ausgeblendet'] as const;
type ChartField = 'number' | 'name' | 'kind' | 'sphere' | 'datev' | 'active' | 'hidden';
const CHART_HEADERS: Record<string, ChartField> = Object.fromEntries(
  (
    [
      ['number', ['Konto', 'Kontonummer', 'Konto-Nr.', 'Kontonr', 'Nr', 'Nummer', 'Sachkonto']],
      ['name', ['Bezeichnung', 'Kontenbeschriftung', 'Kontobezeichnung', 'Kontenbezeichnung', 'Beschriftung', 'Name']],
      ['kind', ['Art', 'Kontoart', 'Kontenart', 'Typ', 'Kontotyp']],
      ['sphere', ['Sphäre', 'Sphaere', 'Bereich', 'Steuerbereich', 'Tätigkeitsbereich', 'KOST1']],
      ['datev', ['DATEV-Konto', 'DATEV', 'DATEV-Kontonummer', 'DATEV Konto']],
      ['active', ['aktiv', 'bebuchbar']],
      ['hidden', ['ausgeblendet', 'versteckt']],
    ] as const
  ).flatMap(([field, names]) => names.map((n) => [norm(n), field])),
);

const KINDS: Record<string, Kind> = { geldkonto: 'money', geld: 'money', money: 'money', bank: 'money', kasse: 'money', einnahmen: 'income', einnahme: 'income', ertrag: 'income', ertraege: 'income', erloese: 'income', income: 'income', ausgaben: 'expense', ausgabe: 'expense', aufwand: 'expense', aufwendungen: 'expense', expense: 'expense', steuer: 'tax', tax: 'tax', geldtransit: 'transit', transit: 'transit', sonstiges: 'other', sonstige: 'other', other: 'other' };
const SPHERE_OF: Record<string, Sphere> = { '1': 'ideell', ideell: 'ideell', ideellerbereich: 'ideell', '2': 'vermoegen', vermoegen: 'vermoegen', vermoegensverwaltung: 'vermoegen', '3': 'zweck', zweck: 'zweck', zweckbetrieb: 'zweck', '4': 'wirtschaft', wirtschaft: 'wirtschaft', wirtschaftlichergeschaeftsbetrieb: 'wirtschaft', wgb: 'wirtschaft' };
const YES = new Set(['ja', 'j', 'yes', 'y', '1', 'x', 'true', 'wahr']);
const NO = new Set(['nein', 'n', 'no', '0', 'false', 'falsch']);

export interface ChartRow { line: number; number?: string; name?: string; kind?: Kind; sphere?: Sphere; datev?: string; active?: boolean; hidden?: boolean; errors: string[] }

/** Parses a chart CSV; `ignored` are header names without a place in OpenVerein (e.g. Steuerschlüssel). */
export function parseChart(text: string): { rows: ChartRow[]; ignored: string[]; extf: boolean } {
  let table = parseCsvLines(text);
  // DATEV "Sachkontenbeschriftung" (EXTF category 20): a format line before the headers; "Konto" is the DATEV number.
  const extf = /^(EXTF|DTVF)$/.test(table[0]?.cells[0]?.trim() ?? '');
  if (extf) table = table.slice(1);
  const headers = uniqueHeaders(table[0]?.cells ?? []);
  const fields = headers.map((h) => CHART_HEADERS[norm(h)] ?? null);
  const ignored = headers.filter((h, i) => !fields[i] && h !== 'Spalte');
  const rows = table.slice(1).map(({ cells, line }) => {
    const row: ChartRow = { line, errors: [] };
    const bool = (v: string, label: string) => (YES.has(norm(v)) ? true : NO.has(norm(v)) ? false : (row.errors.push(`${label} „${v}“: bitte ja oder nein.`), undefined));
    fields.forEach((f, i) => {
      const v = cells[i]?.trim() ?? '';
      if (!f || !v) return;
      if (f === 'number') {
        if (/^[0-9]{3,8}$/.test(v)) row.number = v;
        else row.errors.push(`Konto „${v}“: 3 bis 8 Ziffern.`);
      } else if (f === 'name') {
        if (v.length <= 120) row.name = v;
        else row.errors.push('Bezeichnung ist länger als 120 Zeichen.');
      } else if (f === 'kind') {
        row.kind = KINDS[norm(v)];
        if (!row.kind) row.errors.push(`Art „${v}“ unbekannt: Geldkonto, Einnahmen, Ausgaben, Steuer, Geldtransit oder Sonstiges.`);
      } else if (f === 'sphere') {
        row.sphere = SPHERE_OF[norm(v)];
        if (!row.sphere) row.errors.push(`Sphäre „${v}“ unbekannt: ideell, Vermögensverwaltung, Zweckbetrieb oder wirtschaftlich (1–4).`);
      } else if (f === 'datev') {
        if (/^[0-9]{4,9}$/.test(v)) row.datev = v;
        else row.errors.push(`DATEV-Konto „${v}“: 4 bis 9 Ziffern.`);
      } else if (f === 'active') row.active = bool(v, 'aktiv');
      else row.hidden = bool(v, 'ausgeblendet');
    });
    if (extf && row.number && !row.datev) row.datev = row.number;
    if (!row.number && !row.errors.length) row.errors.push('Kontonummer fehlt.');
    return row;
  });
  return { rows, ignored, extf };
}

// ---------- DATEV Buchungsstapel ----------

export interface DatevHeaderIn { consultant: string; client: string; from: string | null; to: string | null; fiscalYearStart: string | null; accountLength: number | null }
export interface DatevRowIn {
  line: number;
  amountCents: number;
  /** S: Konto is debited, Gegenkonto credited; H: the other way round. */
  side: 'S' | 'H';
  account: string;
  contra: string;
  buKey: string;
  date: string;
  voucher: string;
  text: string;
  kost1: string;
  kost2: string;
  /** Fingerprint of the row (with its occurrence in the file, so two identical rows both count). */
  key: string;
  errors: string[];
}

/** The tax rates behind the BU keys of the standard DATEV charts. */
export const BU_KEYS: Record<string, { rateBp: number; tax: 'output' | 'input' }> = { '2': { rateBp: 700, tax: 'output' }, '3': { rateBp: 1900, tax: 'output' }, '8': { rateBp: 700, tax: 'input' }, '9': { rateBp: 1900, tax: 'input' } };

const COLS = { amount: ['Umsatz (ohne Soll/Haben-Kz)', 'Umsatz'], side: ['Soll/Haben-Kennzeichen'], currency: ['WKZ Umsatz'], account: ['Konto'], contra: ['Gegenkonto (ohne BU-Schlüssel)', 'Gegenkonto'], bu: ['BU-Schlüssel'], date: ['Belegdatum'], voucher: ['Belegfeld 1'], text: ['Buchungstext'], kost1: ['KOST1 - Kostenstelle', 'KOST1'], kost2: ['KOST2 - Kostenstelle', 'KOST2'], reversal: ['Generalumkehr (GU)', 'Generalumkehr'] } as const;
// Fixed positions of EXTF 700 category 21, for files whose header line is missing or renamed.
const POS = { amount: 0, side: 1, currency: 2, account: 6, contra: 7, bu: 8, date: 9, voucher: 10, text: 13, kost1: 36, kost2: 37, reversal: -1 } as const;
const isoOf = (v: string) => (/^\d{8}$/.test(v.trim()) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

export class DatevFormatError extends Error {}

/** Parses an EXTF Buchungsstapel. Throws DatevFormatError when the file is not one; row problems go into `errors`. */
export function parseBuchungsstapel(text: string): { header: DatevHeaderIn; rows: DatevRowIn[] } {
  const table = parseCsvLines(text);
  const h = table[0]?.cells.map((c) => c.trim()) ?? [];
  if (!/^(EXTF|DTVF)$/.test(h[0] ?? '')) throw new DatevFormatError('Die Datei ist kein DATEV-Format (die erste Zeile beginnt nicht mit „EXTF“).');
  if (h[2] !== '21') throw new DatevFormatError(`Die Datei ist kein Buchungsstapel (Kategorie ${h[2] || '?'}, erwartet 21).`);
  const header: DatevHeaderIn = { consultant: h[10] ?? '', client: h[11] ?? '', fiscalYearStart: isoOf(h[12] ?? ''), accountLength: Number(h[13]) || null, from: isoOf(h[14] ?? ''), to: isoOf(h[15] ?? '') };
  const names = (table[1]?.cells ?? []).map((c) => norm(c));
  const col = Object.fromEntries(Object.entries(COLS).map(([k, list]) => {
    const i = list.map((n) => names.indexOf(norm(n))).find((x) => x >= 0);
    return [k, i ?? POS[k as keyof typeof POS]];
  })) as Record<keyof typeof COLS, number>;
  const years = [...new Set([header.from, header.to, header.fiscalYearStart].filter((d): d is string => !!d).map((d) => Number(d.slice(0, 4))))];
  const seen = new Map<string, number>();
  const rows = table.slice(2).map(({ cells, line }) => {
    const get = (k: keyof typeof COLS) => (col[k] >= 0 ? (cells[col[k]] ?? '').trim() : '');
    const errors: string[] = [];
    const raw = get('amount');
    const amount = cents(raw);
    if (amount === null || amount <= 0) errors.push(`Umsatz „${raw}“ ist kein positiver Betrag.`);
    const side = get('side').toUpperCase();
    if (side !== 'S' && side !== 'H') errors.push(`Soll/Haben-Kennzeichen „${get('side')}“: S oder H.`);
    const currency = get('currency').toUpperCase();
    if (currency && currency !== 'EUR') errors.push(`Währung ${currency}: nur Euro.`);
    const account = get('account');
    const contra = get('contra');
    if (!/^\d{1,9}$/.test(account)) errors.push(`Konto „${account}“ fehlt oder ist keine Nummer.`);
    if (!/^\d{1,9}$/.test(contra)) errors.push(`Gegenkonto „${contra}“ fehlt oder ist keine Nummer.`);
    const buKey = get('bu');
    if (buKey && buKey !== '0' && !BU_KEYS[buKey]) errors.push(`BU-Schlüssel ${buKey} wird nicht übernommen (nur 2, 3, 8, 9). Buche die Steuer als eigene Zeile.`);
    if (get('reversal') === '1') errors.push('Generalumkehr wird nicht übernommen.');
    // Belegdatum is TTMM; the year comes from the period in the header.
    const dm = get('date').padStart(4, '0');
    let date = '';
    if (!/^\d{4}$/.test(dm)) errors.push(`Belegdatum „${get('date')}“: TTMM.`);
    else {
      const candidates = years.map((y) => `${y}-${dm.slice(2, 4)}-${dm.slice(0, 2)}`).filter((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d));
      date = candidates.find((d) => (!header.from || d >= header.from) && (!header.to || d <= header.to)) ?? '';
      if (!date) errors.push(`Belegdatum ${dm.slice(0, 2)}.${dm.slice(2, 4)}. liegt nicht im Zeitraum des Stapels.`);
    }
    const r = { amountCents: amount ?? 0, side: side as 'S' | 'H', account, contra, buKey: buKey === '0' ? '' : buKey, date, voucher: get('voucher'), text: get('text'), kost1: get('kost1'), kost2: get('kost2') };
    const base = JSON.stringify(r);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { line, ...r, key: createHash('sha256').update(`${base}#${n}`).digest('hex').slice(0, 40), errors };
  });
  return { header, rows };
}
