import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, looserThanAllowed } from './limits.ts';

describe('limit profiles', () => {
  it('every default profile names its basis and an https source', () => {
    for (const p of DEFAULT_PROFILES) {
      expect(p.basis.length, p.key).toBeGreaterThan(5);
      expect(p.sourceUrl, p.key).toMatch(/^https:\/\//);
    }
  });
  it('lets statutory limits only get stricter', () => {
    const mince = { loosest_min_c: null, loosest_max_c: 2, legal_basis: 'Tier-LMHV Anlage 5' };
    expect(looserThanAllowed(mince, null, 1.5)).toBeNull();
    expect(looserThanAllowed(mince, null, 3)).toMatch(/strenger/);
    expect(looserThanAllowed({ loosest_min_c: 60, loosest_max_c: null, legal_basis: 'BfR' }, 58, null)).toMatch(/strenger/);
  });
});
