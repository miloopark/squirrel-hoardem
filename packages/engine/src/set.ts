import type { Deal } from './deal';
import type { HandValue } from './hand';
import { type TilePick, bestPick, scorePick } from './pick';
import type { Rules } from './rules';

/** The two players in a match. The server decides who is which. */
export type Seat = 'a' | 'b';

/** A player's final answer for a set. */
export interface Lock {
  pick: TilePick;
  /** Milliseconds from the start of the pick window to the moment the server received the lock. */
  lockMs: number;
}

export interface SetResult {
  /** The seat that takes the set, or null for a dead heat (the set is played again). */
  winner: Seat | null;
  /** hand: one hand was stronger. speed: equal hands, one locked sooner. dead-heat: equal hands, locked together. */
  reason: 'hand' | 'speed' | 'dead-heat';
  hands: Record<Seat, HandValue>;
  /** The strongest pick the set allowed, to show players what they missed. */
  best: { pick: TilePick; hand: HandValue };
}

/**
 * Decides one set. The stronger hand wins. Equal hands go to whoever locked
 * sooner, unless the locks were closer together than the dead-heat window.
 */
export function resolveSet(deal: Deal, locks: Record<Seat, Lock>, rules: Rules): SetResult {
  for (const seat of ['a', 'b'] as const) {
    const { lockMs } = locks[seat];
    if (!Number.isFinite(lockMs) || lockMs < 0) throw new RangeError(`Lock time for seat ${seat} must be zero or more: ${lockMs}`);
  }
  const hands = { a: scorePick(deal, locks.a.pick), b: scorePick(deal, locks.b.pick) };
  const best = bestPick(deal);

  if (hands.a.score !== hands.b.score) {
    return { winner: hands.a.score > hands.b.score ? 'a' : 'b', reason: 'hand', hands, best };
  }
  if (Math.abs(locks.a.lockMs - locks.b.lockMs) < rules.deadHeatMs) {
    return { winner: null, reason: 'dead-heat', hands, best };
  }
  return { winner: locks.a.lockMs < locks.b.lockMs ? 'a' : 'b', reason: 'speed', hands, best };
}
