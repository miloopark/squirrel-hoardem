import { describe, expect, it } from 'vitest';
import { describeHand } from '../src/hand';
import { bestPick, completePick, isValidPick, scorePick } from '../src/pick';
import { seededRng } from '../src/rng';
import { CLIP } from './fixtures';

describe('isValidPick', () => {
  it('accepts two different tiles', () => {
    expect(isValidPick([7, 9])).toBe(true);
    expect(isValidPick([0, 15])).toBe(true);
  });

  it.each([[[7, 7]], [[-1, 3]], [[3, 16]], [[1.5, 2]], [[1]], [[1, 2, 3]], ['ab'], [null], [undefined], [{ 0: 1, 1: 2, length: 2 }], [['1', '2']]])(
    'rejects %j',
    (value) => {
      expect(isValidPick(value)).toBe(false);
    },
  );
});

describe('scorePick', () => {
  it('scores the two picked tiles with the three shared cards', () => {
    expect(describeHand(scorePick(CLIP, [2, 4]))).toBe('two pair, fives and threes');
    expect(describeHand(scorePick(CLIP, [5, 10]))).toBe('ace high');
    expect(describeHand(scorePick(CLIP, [7, 9]))).toBe('straight, seven high');
  });

  it('does not care which tile is named first', () => {
    expect(scorePick(CLIP, [9, 7]).score).toBe(scorePick(CLIP, [7, 9]).score);
  });
});

describe('bestPick', () => {
  it('finds H + J in the clip set', () => {
    const best = bestPick(CLIP);
    expect(best.pick).toEqual([7, 9]);
    expect(describeHand(best.hand)).toBe('straight, seven high');
  });

  it('looks only at the tiles it is given', () => {
    expect(bestPick(CLIP, [5, 10, 6]).pick).toEqual([5, 6]);
  });

  it('returns the earliest pair when several tie, whatever order the tiles come in', () => {
    // tiles A and M are both twos, so A + H and H + M make the same six-high straight
    expect(bestPick(CLIP, [12, 7, 0]).pick).toEqual([0, 7]);
  });

  it('needs at least two different tiles, all on the grid', () => {
    expect(() => bestPick(CLIP, [3])).toThrow(RangeError);
    expect(() => bestPick(CLIP, [3, 3])).toThrow(RangeError);
    expect(() => bestPick(CLIP, [1, 99])).toThrow(RangeError);
  });
});

describe('completePick', () => {
  const valid = (pick: readonly number[]) => isValidPick(pick);

  it('fills both tiles when nothing was picked', () => {
    for (let seed = 1; seed <= 200; seed++) expect(valid(completePick([], seededRng(seed)))).toBe(true);
  });

  it('keeps a single pick and adds a different tile', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const pick = completePick([4], seededRng(seed));
      expect(pick[0]).toBe(4);
      expect(valid(pick)).toBe(true);
    }
  });

  it('treats a repeated tile as one pick', () => {
    const pick = completePick([4, 4], seededRng(3));
    expect(pick[0]).toBe(4);
    expect(valid(pick)).toBe(true);
  });

  it('skips anything that is not a tile', () => {
    expect(completePick([4, 99, 'x', 6], seededRng(1))).toEqual([4, 6]);
  });

  it('keeps only the first two picks', () => {
    expect(completePick([4, 6, 9], seededRng(1))).toEqual([4, 6]);
  });

  it('can fill with any tile', () => {
    const used = new Set<number>();
    for (let seed = 1; seed <= 2000; seed++) for (const tile of completePick([], seededRng(seed))) used.add(tile);
    expect(used.size).toBe(16);
  });
});
