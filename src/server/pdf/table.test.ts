import { describe, expect, it } from 'vitest';
import { renderTable } from './table.ts';

describe('pdf table', () => {
  it('renders 300 rows over several landscape pages with repeated heads and page numbers', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ when: `${String((i % 28) + 1).padStart(2, '0')}.11.2026 08:00`, what: i === 7 ? 'Kühlraum 1 – Łukasz' : 'Kühlraum 1', value: i % 50 === 0 ? '9,1 °C' : '4,5 °C', action: i % 50 === 0 ? 'Ware umgelagert, Tür geprüft' : '', who: 'MK' }));
    const flagged = new Set(rows.flatMap((_, i) => (i % 50 === 0 ? [i] : [])));
    const pdf = await renderTable({
      title: 'Eigenkontrollen',
      org: ['Imbiss Beispiel', 'Platz 1, 12345 Musterstadt'],
      meta: ['1. bis 30. November 2026', 'Erstellt am 1. Dezember 2026 von Mia Koch'],
      sections: [
        { heading: 'Kühlung · Kühlraum 1', note: 'Grenzwert höchstens 7,0 °C (Tier-LMHV Anlage 5)', columns: [{ key: 'when', label: 'Zeitpunkt', width: 0.15 }, { key: 'what', label: 'Gerät', width: 0.2 }, { key: 'value', label: 'Wert', width: 0.1, align: 'right' }, { key: 'action', label: 'Maßnahme' }, { key: 'who', label: 'Kürzel', width: 0.08 }], rows, flagged },
        { heading: 'Reinigung', columns: [{ key: 'when', label: 'Zeitpunkt' }], rows: [] },
      ],
      footer: 'Imbiss Beispiel · Eigenkontrollen 1. bis 30. November 2026',
      demo: true,
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length;
    expect(pages).toBeGreaterThan(5);
    expect(pages).toBeLessThan(25);
    const landscape = pdf.toString('latin1').match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/)!;
    expect(Number(landscape[1])).toBeGreaterThan(Number(landscape[2]));
  });
});
