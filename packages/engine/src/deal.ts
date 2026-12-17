import { type Card, TILE_COUNT } from './cards';
import type { Rng } from './rng';

export const SHARED_COUNT = 3;

/** One set's cards: sixteen for the grid (tile A first) and three shared, all from one deck. */
export interface Deal {
  grid: Card[];
  shared: Card[];
}

/** Shuffles a fresh 52-card deck far enough to deal the grid and the shared cards. */
export function dealSet(rng: Rng): Deal {
  const deck = Array.from({ length: 52 }, (_, card) => card);
  const needed = TILE_COUNT + SHARED_COUNT;
  for (let i = 0; i < needed; i++) {
    const j = i + Math.floor(rng() * (deck.length - i));
    const held = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = held;
  }
  return { grid: deck.slice(0, TILE_COUNT), shared: deck.slice(TILE_COUNT, needed) };
}
