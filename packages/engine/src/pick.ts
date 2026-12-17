import { TILE_COUNT } from './cards';
import type { Deal } from './deal';
import { type HandValue, evaluateHand } from './hand';
import type { Rng } from './rng';

/** The two tiles a player digs up, as tile numbers 0 to 15. The order does not matter. */
export type TilePick = readonly [number, number];

const ALL_TILES: readonly number[] = Array.from({ length: TILE_COUNT }, (_, tile) => tile);

const isTile = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < TILE_COUNT;

/** True only for an array of exactly two different tile numbers. Safe to call on anything a browser sends. */
export function isValidPick(value: unknown): value is TilePick {
  return Array.isArray(value) && value.length === 2 && isTile(value[0]) && isTile(value[1]) && value[0] !== value[1];
}

/** The hand made by two picked tiles plus the three shared cards. */
export function scorePick(deal: Deal, pick: TilePick): HandValue {
  if (!isValidPick(pick)) throw new RangeError(`Not a valid pick: ${JSON.stringify(pick)}`);
  return evaluateHand([deal.grid[pick[0]]!, deal.grid[pick[1]]!, ...deal.shared]);
}

/**
 * The strongest pair of tiles among those given (all sixteen by default).
 * When several pairs tie, the one that comes first in tile order is returned.
 */
export function bestPick(deal: Deal, among: readonly number[] = ALL_TILES): { pick: TilePick; hand: HandValue } {
  const tiles = [...new Set(among)].sort((a, b) => a - b);
  if (!tiles.every(isTile)) throw new RangeError('Tiles must be whole numbers from 0 to 15');
  if (tiles.length < 2) throw new RangeError('Need at least two different tiles to choose from');

  let best: { pick: TilePick; hand: HandValue } | undefined;
  for (let i = 0; i < tiles.length; i++)
    for (let j = i + 1; j < tiles.length; j++) {
      const pick: TilePick = [tiles[i]!, tiles[j]!];
      const hand = scorePick(deal, pick);
      if (!best || hand.score > best.hand.score) best = { pick, hand };
    }
  return best!;
}

/**
 * Turns whatever a player managed to pick into a full pick. Keeps the first two
 * different, valid tiles in order and fills any gap with a random unused tile.
 */
export function completePick(partial: readonly unknown[], rng: Rng): TilePick {
  const kept: number[] = [];
  for (const value of partial) {
    if (kept.length === 2) break;
    if (isTile(value) && !kept.includes(value)) kept.push(value);
  }
  while (kept.length < 2) {
    const unused = ALL_TILES.filter((tile) => !kept.includes(tile));
    kept.push(unused[Math.floor(rng() * unused.length)]!);
  }
  return [kept[0]!, kept[1]!];
}
