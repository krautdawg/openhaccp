import { describe, expect, it } from 'vitest';
import { isValidElement } from 'react';
import { Values } from './Values.tsx';

const islands = (text: string) => {
  const frag = Values({ text }) as { props: { children: unknown[] } };
  return frag.props.children.filter(isValidElement).map((e) => (e.props as { children: string; dir: string }).children);
};

describe('Values', () => {
  it('isolates numbers with units, times, dates and percent values', () => {
    expect(islands('الحدّ على الأكثر 2 °C')).toEqual(['2 °C']);
    expect(islands('بين -1,5 °C و 7 °C')).toEqual(['-1,5 °C', '7 °C']);
    expect(islands('حتى 18:00')).toEqual(['18:00']);
    expect(islands('الحدّ على الأكثر 24 %')).toEqual(['24 %']);
    expect(islands('حتى الأحد، 20.12.')).toEqual(['20.12.']);
    expect(islands('Abweichung: 9 °C')).toEqual(['9 °C']);
  });
});
