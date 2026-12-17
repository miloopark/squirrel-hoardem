import { describe, expect, it } from 'vitest';
import { describeHand } from '../src/hand';
import { DEFAULT_RULES } from '../src/rules';
import { resolveSet } from '../src/set';
import { CLIP } from './fixtures';

describe('resolveSet', () => {
  it('gives the set to the stronger hand, however late it was locked', () => {
    const result = resolveSet(CLIP, { a: { pick: [2, 4], lockMs: 9000 }, b: { pick: [5, 10], lockMs: 2000 } }, DEFAULT_RULES);
    expect(result.winner).toBe('a');
    expect(result.reason).toBe('hand');
    expect(describeHand(result.hands.a)).toBe('two pair, fives and threes');
    expect(describeHand(result.hands.b)).toBe('ace high');
  });

  it('reports the best possible pick for the set', () => {
    const result = resolveSet(CLIP, { a: { pick: [2, 4], lockMs: 9000 }, b: { pick: [5, 10], lockMs: 2000 } }, DEFAULT_RULES);
    expect(result.best.pick).toEqual([7, 9]);
    expect(describeHand(result.best.hand)).toBe('straight, seven high');
  });

  it('gives equal hands to the faster lock', () => {
    const result = resolveSet(CLIP, { a: { pick: [7, 9], lockMs: 4000 }, b: { pick: [7, 9], lockMs: 4250 } }, DEFAULT_RULES);
    expect(result.winner).toBe('a');
    expect(result.reason).toBe('speed');
  });

  it('lets either seat win on speed', () => {
    const result = resolveSet(CLIP, { a: { pick: [7, 9], lockMs: 9000 }, b: { pick: [7, 9], lockMs: 4000 } }, DEFAULT_RULES);
    expect(result.winner).toBe('b');
    expect(result.reason).toBe('speed');
  });

  it('calls equal hands locked less than 250 ms apart a dead heat', () => {
    const result = resolveSet(CLIP, { a: { pick: [7, 9], lockMs: 4000 }, b: { pick: [7, 9], lockMs: 4249 } }, DEFAULT_RULES);
    expect(result.winner).toBeNull();
    expect(result.reason).toBe('dead-heat');
  });

  it('settles different tiles that make equal hands the same way', () => {
    // tiles A and M are both twos: A + H and H + M are the same six-high straight
    const result = resolveSet(CLIP, { a: { pick: [0, 7], lockMs: 8000 }, b: { pick: [7, 12], lockMs: 3000 } }, DEFAULT_RULES);
    expect(result.winner).toBe('b');
    expect(result.reason).toBe('speed');
  });

  it('takes the dead-heat window from the rules', () => {
    const rules = { ...DEFAULT_RULES, deadHeatMs: 1000 };
    const result = resolveSet(CLIP, { a: { pick: [7, 9], lockMs: 4000 }, b: { pick: [7, 9], lockMs: 4500 } }, rules);
    expect(result.winner).toBeNull();
  });

  it('refuses a lock time that is not a real, non-negative number', () => {
    const lock = (lockMs: number) => ({ a: { pick: [7, 9] as const, lockMs }, b: { pick: [7, 9] as const, lockMs: 4000 } });
    expect(() => resolveSet(CLIP, lock(Number.NaN), DEFAULT_RULES)).toThrow(RangeError);
    expect(() => resolveSet(CLIP, lock(-1), DEFAULT_RULES)).toThrow(RangeError);
    expect(() => resolveSet(CLIP, lock(Number.POSITIVE_INFINITY), DEFAULT_RULES)).toThrow(RangeError);
  });
});
