import { describe, expect, it } from 'vitest';
import { pinProblem } from './pin.ts';

describe('PIN rules', () => {
  it('takes four digits that are not trivial', () => {
    expect(pinProblem('4071')).toBeNull();
    for (const bad of ['123', '12a4', '1111', '1234', '9876', '12345']) expect(pinProblem(bad), bad).not.toBeNull();
  });
});
