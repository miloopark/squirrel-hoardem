import { describe, expect, it } from 'vitest';
import { dealSet } from '../src/deal';
import { cryptoRng, seededRng } from '../src/rng';

describe('random sources', () => {
  it('seededRng stays from zero up to one and repeats for the same seed', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('seededRng gives different numbers for different seeds', () => {
    expect(seededRng(1)()).not.toBe(seededRng(2)());
  });

  it('cryptoRng stays from zero up to one', () => {
    const rng = cryptoRng();
    for (let i = 0; i < 1000; i++) {
      const x = rng();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('dealSet', () => {
  it('deals sixteen grid cards and three shared cards with no repeats', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const deal = dealSet(seededRng(seed));
      expect(deal.grid).toHaveLength(16);
      expect(deal.shared).toHaveLength(3);
      const all = [...deal.grid, ...deal.shared];
      expect(new Set(all).size).toBe(19);
      expect(all.every((card) => Number.isInteger(card) && card >= 0 && card <= 51)).toBe(true);
    }
  });

  it('gives the same deal for the same seed', () => {
    expect(dealSet(seededRng(7))).toEqual(dealSet(seededRng(7)));
  });

  it('puts every card on the first tile about equally often', () => {
    const onFirstTile = new Array<number>(52).fill(0);
    for (let seed = 1; seed <= 5200; seed++) {
      const card = dealSet(seededRng(seed)).grid[0]!;
      onFirstTile[card] = onFirstTile[card]! + 1;
    }
    // 100 expected for each card; a biased shuffle lands far outside this band
    expect(Math.min(...onFirstTile)).toBeGreaterThan(55);
    expect(Math.max(...onFirstTile)).toBeLessThan(150);
  });

  it('puts every card among the shared cards about equally often', () => {
    const shared = new Array<number>(52).fill(0);
    for (let seed = 1; seed <= 5200; seed++)
      for (const card of dealSet(seededRng(seed)).shared) shared[card] = shared[card]! + 1;
    // 300 expected for each card
    expect(Math.min(...shared)).toBeGreaterThan(220);
    expect(Math.max(...shared)).toBeLessThan(380);
  });
});
