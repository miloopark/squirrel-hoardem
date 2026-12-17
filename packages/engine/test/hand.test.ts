import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/cards';
import { describeHand, evaluateHand } from '../src/hand';

const hand = (codes: string) => evaluateHand(parseCards(codes));

describe('evaluateHand', () => {
  it.each([
    ['As Ks Qs Js Ts', 8],
    ['5c 4c 3c 2c Ac', 8],
    ['9c 9d 9h 9s 2c', 7],
    ['9c 9d 9h 2s 2c', 6],
    ['Ac Jc 8c 5c 2c', 5],
    ['5c 4d 3h 2s Ac', 4],
    ['7s 6s 5c 4d 3d', 4],
    ['Kc Qd Jh Ts 9c', 4],
    ['9c 9d 9h Ks 2c', 3],
    ['9c 9d Kh Ks 2c', 2],
    ['Jh Jd 5c 3d 6s', 1],
    ['Ah Kc 5c 3d 6s', 0],
  ])('puts %s in category %i', (codes, category) => {
    expect(hand(codes).category).toBe(category);
  });

  it('does not let a straight wrap around the ace', () => {
    expect(hand('Qc Kd Ah 2s 3c').category).toBe(0);
  });

  it.each([
    ['6s 5c 4d 3d 2c', '5c 4d 3h 2s Ac'], // the ace-low straight is the weakest straight
    ['7s 6s 5c 4d 3d', '5s 5c 3s 3d 6s'],
    ['Ah Ad Kc 3d 6s', 'Ah Ad Qc 3d 6s'], // a kicker decides equal pairs
    ['Kc Kd 2h 2s Ac', 'Qc Qd Jh Js Ac'], // the higher pair decides two pair
    ['9c 9d 9h 2s 2c', 'Ac Jc 8c 5c 2c'],
    ['Ac Jc 8c 5c 3c', 'Ac Jc 8c 5c 2c'], // flushes compare down to the last card
    ['2c 2d 2h 2s 3c', 'Ac Ad Ah Ks Kc'],
    ['3c 3d 3h 2s 2c', '2c 2d 2h As Ac'], // full houses compare the three of a kind first
  ])('scores %s above %s', (better, worse) => {
    expect(hand(better).score).toBeGreaterThan(hand(worse).score);
  });

  it('never uses suits to break a tie', () => {
    expect(hand('Ah Kd 5c 3d 6s').score).toBe(hand('As Kc 5h 3s 6d').score);
  });

  it('matches the known counts across all 2,598,960 five-card hands', () => {
    const counts = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const lowest = new Array<number>(9).fill(Infinity);
    const highest = new Array<number>(9).fill(-Infinity);
    const distinct = new Set<number>();
    for (let a = 0; a < 48; a++)
      for (let b = a + 1; b < 49; b++)
        for (let c = b + 1; c < 50; c++)
          for (let d = c + 1; d < 51; d++)
            for (let e = d + 1; e < 52; e++) {
              const { category, score } = evaluateHand([a, b, c, d, e]);
              counts[category] = counts[category]! + 1;
              if (score < lowest[category]!) lowest[category] = score;
              if (score > highest[category]!) highest[category] = score;
              distinct.add(score);
            }
    // high card, pair, two pair, three of a kind, straight, flush, full house, four of a kind, straight flush
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
    // every hand in a stronger category outscores every hand in a weaker one
    for (let category = 1; category < 9; category++) expect(lowest[category]).toBeGreaterThan(highest[category - 1]!);
    // poker has exactly 7,462 distinguishable hand strengths
    expect(distinct.size).toBe(7462);
  }, 120_000);

  it('rejects anything but five different cards', () => {
    expect(() => evaluateHand([0, 1, 2, 3])).toThrow(RangeError);
    expect(() => evaluateHand([0, 1, 2, 3, 4, 5])).toThrow(RangeError);
    expect(() => evaluateHand([0, 1, 2, 3, 3])).toThrow(RangeError);
    expect(() => evaluateHand([0, 1, 2, 3, 52])).toThrow(RangeError);
    expect(() => evaluateHand([0, 1, 2, 3, 4.5])).toThrow(RangeError);
  });
});

describe('describeHand', () => {
  it.each([
    ['As Ks Qs Js Ts', 'royal flush'],
    ['9s 8s 7s 6s 5s', 'straight flush, nine high'],
    ['6c 6d 6h 6s 2c', 'four sixes'],
    ['9c 9d 9h 2s 2c', 'full house, nines over twos'],
    ['Ac Jc 8c 5c 2c', 'flush, ace high'],
    ['5c 4d 3h 2s Ac', 'straight, five high'],
    ['Jc Jd Jh Ks 2c', 'three jacks'],
    ['5s 5c 3s 3d 6s', 'two pair, fives and threes'],
    ['Jh Jd 5c 3d 6s', 'pair of jacks'],
    ['Ah Qd 5c 3d 6s', 'ace high'],
  ])('calls %s "%s"', (codes, name) => {
    expect(describeHand(hand(codes))).toBe(name);
  });
});
