import { describe, expect, it } from 'vitest';
import { copyName } from './access.ts';

describe('copyName', () => {
  const roles = (...names: string[]) => names.map((name) => ({ name }));

  it('appends (Kopie) once, then numbers further copies', () => {
    expect(copyName('Kassenwart', roles('Kassenwart'))).toBe('Kassenwart (Kopie)');
    expect(copyName('Kassenwart', roles('Kassenwart', 'Kassenwart (Kopie)'))).toBe('Kassenwart (Kopie 2)');
  });

  it('does not stack suffixes when copying a copy', () => {
    expect(copyName('Kassenwart (Kopie)', roles('Kassenwart', 'Kassenwart (Kopie)'))).toBe('Kassenwart (Kopie 2)');
    expect(copyName('Kassenwart (Kopie 2)', roles('Kassenwart (Kopie)', 'Kassenwart (Kopie 2)'))).toBe('Kassenwart (Kopie 3)');
  });

  it('stays within 80 characters', () => {
    expect(copyName('x'.repeat(80), []).length).toBeLessThanOrEqual(80);
  });
});
