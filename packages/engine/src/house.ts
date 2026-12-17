import { TILE_COUNT } from './cards';
import type { Deal } from './deal';
import { bestPick } from './pick';
import type { Rng } from './rng';
import type { Rules } from './rules';
import type { Lock } from './set';

/**
 * The House is the rival that sits in when no player is waiting. Its strength
 * is its level: how many of the sixteen tiles it remembers.
 */
export const HOUSE_MIN_LEVEL = 4;
export const HOUSE_MAX_LEVEL = 14;

const LOWEST_RATING = 800;
const RATING_PER_LEVEL = 60;
/** How often one of its tiles lands on the tile next door, the way a person misplaces a card. */
const SLIP_CHANCE = 0.12;
/** It locks somewhere between these shares of the pick window. */
const EARLIEST_LOCK = 0.175;
const LATEST_LOCK = 0.65;
const TILES_PER_ROW = 4;

/** The level that gives a player of this rating a fair game: 4 at 800 and below, 7 at 1,000, 14 at 1,400 and above. */
export function houseLevel(rating: number): number {
  if (Number.isNaN(rating)) return HOUSE_MIN_LEVEL;
  const level = HOUSE_MIN_LEVEL + Math.floor((rating - LOWEST_RATING) / RATING_PER_LEVEL);
  return Math.max(HOUSE_MIN_LEVEL, Math.min(HOUSE_MAX_LEVEL, level));
}

/**
 * The House's answer for one set. It remembers `level` random tiles, plays the
 * best pair among them, now and then lets one tile slip sideways, and locks
 * partway through the pick window.
 */
export function housePlay(deal: Deal, level: number, rules: Rules, rng: Rng): Lock {
  const remembered = Math.max(2, Math.min(TILE_COUNT, Math.floor(level) || 0));

  const tiles = Array.from({ length: TILE_COUNT }, (_, tile) => tile);
  for (let i = 0; i < remembered; i++) {
    const j = i + Math.floor(rng() * (TILE_COUNT - i));
    const held = tiles[i]!;
    tiles[i] = tiles[j]!;
    tiles[j] = held;
  }
  let [first, second] = bestPick(deal, tiles.slice(0, remembered)).pick;

  if (rng() < SLIP_CHANCE) {
    const slipFirst = rng() < 0.5;
    const from = slipFirst ? first : second;
    const other = slipFirst ? second : first;
    const sameRow = (tile: number) => Math.floor(tile / TILES_PER_ROW) === Math.floor(from / TILES_PER_ROW);
    const neighbours = [from - 1, from + 1].filter((tile) => tile >= 0 && tile < TILE_COUNT && sameRow(tile) && tile !== other);
    const to = neighbours[Math.floor(rng() * neighbours.length)];
    if (to !== undefined) {
      if (slipFirst) first = to;
      else second = to;
    }
  }

  const share = EARLIEST_LOCK + (LATEST_LOCK - EARLIEST_LOCK) * rng();
  return { pick: [first, second], lockMs: Math.round(rules.pickMs * share) };
}
