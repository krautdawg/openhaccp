import { describe, expect, it } from 'vitest';
import { searchBls } from '../../src/server/labels/bls.ts';

describe('search in the BLS (M1)', () => {
  it.each([
    ['Ei', 'E111100'], ['Eier', 'E111100'], ['Milch', 'M111300'], ['Salz', 'R111000'], ['Hefe', 'R459000'], ['Sahne', 'M173800'], ['Quark', 'M713100'], ['Mehl', 'C214100'], ['Käse', 'M402600'],
    ['Butter', 'Q611000'], ['Zucker', 'S111000'], ['Zwiebel', 'G480100'], ['Zwiebeln', 'G480100'], ['Kartoffel', 'K110100'], ['Reis', 'C352000'], ['Kuvertüre', 'S671000'], ['Weizenmehl', 'C214100'], ['Walnüsse', 'H120100'], ['Honig', 'S120000'],
  ])('%s shows the basic food first', (word, code) => expect(searchBls(word)[0]!.code).toBe(code));
  it('shows nothing rather than a senseless hit', () => expect(searchBls('Natron')).toEqual([]));
  it('takes a synonym only when the word itself finds nothing', () => {
    expect(searchBls('Kuvertüre').map((h) => h.code)).not.toContain('S500000');
    expect(searchBls('Staubzucker')[0]!.code).toBe('S111000');
  });
  it('says what is cooked and what is salted', () => {
    expect(searchBls('Zwiebeln überbacken')[0]).toMatchObject({ cooked: true });
    expect(searchBls('Butter gesalzen')[0]).toMatchObject({ code: 'Q6A4000', salted: true });
    expect(searchBls('Butter')[0]).toMatchObject({ salted: false });
    expect(searchBls('Reiswaffeln ungesalzen')[0]).toMatchObject({ salted: false });
  });
});
