import { describe, expect, it } from 'vitest';
import { dealSet } from '../src/deal';
import { HOUSE_MAX_LEVEL, HOUSE_MIN_LEVEL, houseLevel, housePlay } from '../src/house';
import { bestPick, isValidPick, scorePick } from '../src/pick';
import { seededRng } from '../src/rng';
import { DEFAULT_RULES } from '../src/rules';

const DEALS = 2000;

/** How often a House that remembers `level` tiles finds the best hand, over many seeded deals. */
function shareOfBestHands(level: number): number {
  let found = 0;
  for (let seed = 1; seed <= DEALS; seed++) {
    const rng = seededRng(seed);
    const deal = dealSet(rng);
    const play = housePlay(deal, level, DEFAULT_RULES, rng);
    if (scorePick(deal, play.pick).score === bestPick(deal).hand.score) found++;
  }
  return found / DEALS;
}

describe('houseLevel', () => {
  it('runs from 4 remembered tiles to 14', () => {
    expect(HOUSE_MIN_LEVEL).toBe(4);
    expect(HOUSE_MAX_LEVEL).toBe(14);
  });

  it('is 4 at a rating of 800 or less', () => {
    expect(houseLevel(300)).toBe(4);
    expect(houseLevel(800)).toBe(4);
  });

  it('is 7 at the starting rating of 1,000', () => {
    expect(houseLevel(1000)).toBe(7);
  });

  it('is 14 at 1,400 and above', () => {
    expect(houseLevel(1400)).toBe(14);
    expect(houseLevel(2400)).toBe(14);
  });

  it('falls back to the lowest level when the rating is not a real number', () => {
    expect(houseLevel(Number.NaN)).toBe(HOUSE_MIN_LEVEL);
    expect(houseLevel(Number.POSITIVE_INFINITY)).toBe(HOUSE_MAX_LEVEL);
    expect(houseLevel(Number.NEGATIVE_INFINITY)).toBe(HOUSE_MIN_LEVEL);
  });

  it('never falls as rating rises and never gives a fraction', () => {
    let previous = HOUSE_MIN_LEVEL;
    for (let rating = 0; rating <= 2500; rating += 7) {
      const level = houseLevel(rating);
      expect(Number.isInteger(level)).toBe(true);
      expect(level).toBeGreaterThanOrEqual(previous);
      expect(level).toBeLessThanOrEqual(HOUSE_MAX_LEVEL);
      previous = level;
    }
  });
});

describe('housePlay', () => {
  it.each([4, 9, 14])('at level %i always makes a valid pick inside the pick window', (level) => {
    for (let seed = 1; seed <= DEALS; seed++) {
      const rng = seededRng(seed);
      const play = housePlay(dealSet(rng), level, DEFAULT_RULES, rng);
      expect(isValidPick(play.pick)).toBe(true);
      expect(play.lockMs).toBeGreaterThanOrEqual(3500);
      expect(play.lockMs).toBeLessThanOrEqual(13000);
    }
  });

  it('finds the best hand more often the more it remembers', () => {
    const low = shareOfBestHands(4);
    const middle = shareOfBestHands(9);
    const high = shareOfBestHands(14);
    expect(middle).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(middle);
  }, 60_000);

  it('with every tile remembered, misses only when a tile slips', () => {
    const share = shareOfBestHands(16);
    expect(share).toBeGreaterThan(0.8);
    expect(share).toBeLessThan(0.95);
  }, 60_000);

  it('plays the same way for the same seed', () => {
    const play = (seed: number) => {
      const rng = seededRng(seed);
      return housePlay(dealSet(rng), 8, DEFAULT_RULES, rng);
    };
    expect(play(11)).toEqual(play(11));
  });

  it('scales its lock time with the pick window', () => {
    const rules = { ...DEFAULT_RULES, pickMs: 10000 };
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seededRng(seed);
      const { lockMs } = housePlay(dealSet(rng), 8, rules, rng);
      expect(lockMs).toBeGreaterThanOrEqual(1750);
      expect(lockMs).toBeLessThanOrEqual(6500);
    }
  });

  it('still plays when asked for a level it cannot have', () => {
    for (const level of [0, 1, 99, 7.5]) {
      const rng = seededRng(5);
      expect(isValidPick(housePlay(dealSet(rng), level, DEFAULT_RULES, rng).pick)).toBe(true);
    }
  });
});
