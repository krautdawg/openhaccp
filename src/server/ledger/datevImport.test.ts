import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buchungsstapel } from '../exports/datev.ts';
import { cents, parseBuchungsstapel, parseChart } from './datevImport.ts';

const fixture = (name: string, encoding: 'utf-8' | 'windows-1252') => new TextDecoder(encoding).decode(readFileSync(new URL(`../../../tests/fixtures/datev/${name}`, import.meta.url)));

describe('DATEV import parsers', () => {
  it('reads amounts in German and plain notation', () => {
    expect(cents('1234,56')).toBe(123456);
    expect(cents('1.234,5')).toBe(123450);
    expect(cents('12.50')).toBe(1250);
    expect(cents('7')).toBe(700);
    expect(cents('-3,00')).toBeNull();
    expect(cents('abc')).toBeNull();
  });

  it('parses a Windows-1252 Buchungsstapel with the year from the header', () => {
    const { header, rows } = parseBuchungsstapel(fixture('EXTF_Buchungsstapel_2026.csv', 'windows-1252'));
    expect(header).toMatchObject({ from: '2026-01-01', to: '2026-02-28', consultant: '1234567', client: '10042', accountLength: 4 });
    expect(rows).toHaveLength(7);
    expect(rows[2]).toMatchObject({ amountCents: 11900, side: 'S', account: '1800', contra: '4300', buKey: '3', date: '2026-01-15', voucher: 'R-2026-001', text: 'Kursgebühr Yoga Frühjahr', kost1: '3', errors: [] });
    expect(rows[3]).toMatchObject({ side: 'H', date: '2026-01-20' });
    expect(new Set(rows.map((r) => r.key)).size).toBe(7);
  });

  it('reads back OpenVerein’s own export and gives identical rows distinct keys', () => {
    const line = { entryNumber: 1, date: '2026-03-01', text: 'Spende', debitAccount: '1800', creditAccount: '4100', amountCents: 5000, sphere: 'ideell' as const, costCenter: null };
    const text = buchungsstapel({ consultant: 1001, client: 1, fiscalYearStart: '2026-01-01', accountLength: 4, from: '2026-01-01', to: '2026-12-31', createdAt: new Date() }, [line, line]);
    const { rows } = parseBuchungsstapel(text);
    expect(rows.map((r) => [r.amountCents, r.account, r.contra, r.date, r.kost1, r.errors.length])).toEqual([[5000, '1800', '4100', '2026-03-01', '1', 0], [5000, '1800', '4100', '2026-03-01', '1', 0]]);
    expect(rows[0]!.key).not.toBe(rows[1]!.key);
  });

  it('reports row problems instead of guessing', () => {
    const head = '"EXTF";700;21;"Buchungsstapel";13;;;;;;1;1;20260101;4;20260101;20260131\r\nUmsatz;Soll/Haben-Kennzeichen;WKZ Umsatz;Konto;Gegenkonto;BU-Schlüssel;Belegdatum;Buchungstext\r\n';
    const { rows } = parseBuchungsstapel(head + '10,00;S;USD;1800;4000;;0101;a\r\n10,00;X;EUR;1800;4000;5;0102;b\r\n10,00;S;EUR;1800;4000;;0102;c\r\n');
    expect(rows[0]!.errors.join(' ')).toMatch(/Währung USD/);
    expect(rows[1]!.errors.join(' ')).toMatch(/S oder H.*BU-Schlüssel 5|BU-Schlüssel 5/);
    expect(rows[2]!.errors.join(' ')).toMatch(/nicht im Zeitraum/);
    expect(() => parseBuchungsstapel('Konto;Name\r\n1;a\r\n')).toThrow(/kein DATEV-Format/);
    expect(() => parseBuchungsstapel('"EXTF";700;20;"Kontenbeschriftungen"\r\nKonto\r\n1\r\n')).toThrow(/kein Buchungsstapel/);
  });

  it('parses the chart in the own format and as EXTF Sachkontenbeschriftung', () => {
    const own = parseChart(fixture('Kontenplan.csv', 'utf-8'));
    expect(own.ignored).toEqual(['Steuerschlüssel']);
    expect(own.rows[0]).toMatchObject({ number: '1000', name: 'Kasse', kind: 'money', sphere: 'ideell', datev: '1600', active: true, hidden: false, errors: [] });
    expect(own.rows.find((r) => r.number === '4600')).toMatchObject({ kind: 'income', sphere: 'wirtschaft' });
    const extf = parseChart('"EXTF";700;20;"Kontenbeschriftungen";2\r\nKonto;Kontenbeschriftung;Sprach-ID\r\n4300;Kursgebühren;de-DE\r\n');
    expect(extf.extf).toBe(true);
    expect(extf.rows[0]).toMatchObject({ number: '4300', datev: '4300', name: 'Kursgebühren' });
    const bad = parseChart('Konto;Art;Sphäre;aktiv\r\n12;Konfetti;7;vielleicht\r\n');
    expect(bad.rows[0]!.errors).toHaveLength(4);
  });
});
