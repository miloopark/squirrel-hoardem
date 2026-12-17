import { describe, expect, it } from 'vitest';
import { PHASES, applySet, matchWinner, newScore, phaseMs } from '../src/match';
import { DEFAULT_RULES } from '../src/rules';
import { resolveSet } from '../src/set';
import { CLIP } from './fixtures';

const wonBy = (seat: 'a' | 'b') =>
  resolveSet(CLIP, { a: { pick: seat === 'a' ? [7, 9] : [5, 10], lockMs: 5000 }, b: { pick: seat === 'b' ? [7, 9] : [5, 10], lockMs: 5000 } }, DEFAULT_RULES);
const deadHeat = resolveSet(CLIP, { a: { pick: [7, 9], lockMs: 5000 }, b: { pick: [7, 9], lockMs: 5000 } }, DEFAULT_RULES);

describe('rules', () => {
  it('default to first to two sets with the agreed timers', () => {
    expect(DEFAULT_RULES).toEqual({ setsToWin: 2, countdownMs: 3000, memorizeMs: 20000, pickMs: 20000, revealMs: 6000, deadHeatMs: 250 });
  });
});

describe('match score', () => {
  it('starts at nil all', () => {
    expect(newScore()).toEqual({ a: 0, b: 0 });
  });

  it('adds a set to the winner and leaves the old score untouched', () => {
    const before = newScore();
    const after = applySet(before, wonBy('b'));
    expect(after).toEqual({ a: 0, b: 1 });
    expect(before).toEqual({ a: 0, b: 0 });
  });

  it('does not move on a dead heat', () => {
    expect(applySet({ a: 1, b: 1 }, deadHeat)).toEqual({ a: 1, b: 1 });
  });

  it('has no winner until a seat reaches two sets', () => {
    expect(matchWinner({ a: 0, b: 0 }, DEFAULT_RULES)).toBeNull();
    expect(matchWinner({ a: 1, b: 1 }, DEFAULT_RULES)).toBeNull();
    expect(matchWinner({ a: 2, b: 0 }, DEFAULT_RULES)).toBe('a');
    expect(matchWinner({ a: 1, b: 2 }, DEFAULT_RULES)).toBe('b');
  });

  it('takes the match length from the rules', () => {
    const rules = { ...DEFAULT_RULES, setsToWin: 3 };
    expect(matchWinner({ a: 2, b: 0 }, rules)).toBeNull();
    expect(matchWinner({ a: 3, b: 1 }, rules)).toBe('a');
  });

  it('plays a whole match: a, dead heat, b, a', () => {
    let score = newScore();
    for (const result of [wonBy('a'), deadHeat, wonBy('b'), wonBy('a')]) score = applySet(score, result);
    expect(score).toEqual({ a: 2, b: 1 });
    expect(matchWinner(score, DEFAULT_RULES)).toBe('a');
  });
});

describe('phases', () => {
  it('run countdown, memorize, pick, reveal', () => {
    expect(PHASES).toEqual(['countdown', 'memorize', 'pick', 'reveal']);
  });

  it('last as long as the rules say', () => {
    expect(PHASES.map((phase) => phaseMs(phase, DEFAULT_RULES))).toEqual([3000, 20000, 20000, 6000]);
    expect(phaseMs('memorize', { ...DEFAULT_RULES, memorizeMs: 8000 })).toBe(8000);
  });
});
