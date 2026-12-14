import { expect, it } from 'vitest';
import { BRAND_INK, contrast, organizationPatch } from './organization.ts';

it('checks club colours for readable text on them', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#bf3a13', BRAND_INK.secondary)).toBeGreaterThan(4.5); // shipped default passes
  expect(organizationPatch.parse({ brandPrimary: '#12355B' }).brandPrimary).toBe('#12355b');
  expect(organizationPatch.parse({ brandSecondary: null }).brandSecondary).toBeNull();
  expect(contrast('#12355b', BRAND_INK.primary)).toBeGreaterThan(4.5);
  expect(organizationPatch.safeParse({ brandSecondary: '#ffd700' }).success).toBe(false);
  expect(organizationPatch.safeParse({ brandPrimary: '#686868' }).success).toBe(false); // fine for --rail-ink, too light for muted rail text
  expect(organizationPatch.safeParse({ brandPrimary: 'red' }).success).toBe(false);
});
