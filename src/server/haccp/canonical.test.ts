import { describe, expect, it } from 'vitest';
import { canonicalJson } from './canonical.ts';

describe('canonical JSON', () => {
  it('sorts keys recursively, normalises strings to NFC and keeps arrays in order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: 'Käse' } })).toBe('{"a":{"c":"Käse","d":[3,1]},"b":1}');
    expect(canonicalJson({ x: 5.0 })).toBe(canonicalJson({ x: 5 }));
  });
  it('refuses undefined and non-finite numbers', () => {
    expect(() => canonicalJson({ a: undefined })).toThrow();
    expect(() => canonicalJson(Number.NaN)).toThrow();
  });
});
