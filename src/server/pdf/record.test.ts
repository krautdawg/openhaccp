import { describe, expect, it } from 'vitest';
import { brandCovers } from './brand.ts';
import { renderRecord } from './record.ts';

describe('pdf record', () => {
  it('renders a multi-page table with fallback text and page numbers', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ when: `0${(i % 9) + 1}.11.2026 08:00`, what: i === 3 ? 'Kühlraum 1 – Łukasz' : 'Kühlraum 1', value: '4,5 °C', who: 'MK' }));
    const pdf = await renderRecord({ title: 'Temperaturkontrolle Kühlung', org: 'Imbiss Beispiel', period: 'November 2026', columns: [{ key: 'when', label: 'Zeitpunkt', width: 0.25 }, { key: 'what', label: 'Kontrolle' }, { key: 'value', label: 'Wert', width: 0.15, align: 'right' }, { key: 'who', label: 'Kürzel', width: 0.1 }], rows, flagged: new Set([5]) });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length;
    expect(pages).toBeGreaterThan(1);
    expect(pages).toBeLessThan(6);
  });
  it('knows which text the brand subset covers', () => {
    expect(brandCovers('Kühlraum 4,5 °C – € ß')).toBe(true);
    expect(brandCovers('Łukasz')).toBe(false);
  });
});
