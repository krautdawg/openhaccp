import { describe, expect, it } from 'vitest';
import { parseTemp, temp } from './status.ts';
import { tempState } from './TemperatureInput.tsx';

describe('kit: temperature parsing and range', () => {
  it('reads commas, minus signs and rejects junk', () => {
    expect(parseTemp('4,5')).toBe(4.5);
    expect(parseTemp('−18')).toBe(-18);
    expect(parseTemp(' 7 ')).toBe(7);
    expect(parseTemp('7°')).toBeNull();
    expect(parseTemp('')).toBeNull();
    expect(temp(-18)).toBe('-18 °C');
    expect(temp(4.5)).toBe('4,5 °C');
  });
  it('limits are inclusive', () => {
    expect(tempState('7', undefined, 7)).toBe('in');
    expect(tempState('7,1', undefined, 7)).toBe('out');
    expect(tempState('-18', undefined, -18)).toBe('in');
    expect(tempState('72', 72, undefined)).toBe('in');
    expect(tempState('', undefined, 7)).toBe('empty');
    expect(tempState('abc', undefined, 7)).toBe('invalid');
  });
});
