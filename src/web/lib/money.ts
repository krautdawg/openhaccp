/** Parses "12,50", "1.234,5" or "12.50" to cents; null when it is not an amount. */
export function parseEuro(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, '');
  if (!s) return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export const euro = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
export const euroInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
