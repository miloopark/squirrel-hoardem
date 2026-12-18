import type { PlayerInfo } from './room';

/**
 * The queue behind "Find a rival", as a state machine. Like the room, it never
 * reads the clock, sends nothing and never changes its input.
 *
 * The rule is first come, first served: a player who arrives while someone is
 * waiting is paired with whoever has waited longest. A player nobody joins
 * within the wait is told the queue is empty, and plays the House instead.
 */

export interface Waiting extends PlayerInfo {
  /** When this player started waiting, on the server clock. */
  since: number;
}

/** Plain JSON, so it can be saved and loaded as is. */
export interface LobbyState {
  /** Oldest first. */
  waiting: Waiting[];
}

export type LobbyEvent =
  | { type: 'join'; player: PlayerInfo; now: number }
  | { type: 'leave'; pid: string; now: number }
  | { type: 'alarm'; now: number };

export type LobbyEffect =
  /** Make a match for these two. `a` is the one who waited. */
  | { type: 'pair'; a: PlayerInfo; b: PlayerInfo }
  /** Nobody came for this player. */
  | { type: 'empty'; pid: string }
  /** When to wake the lobby next, or null to cancel any alarm. Exactly one per step, always last. */
  | { type: 'alarm'; at: number | null };

/** How long a player waits alone before the House sits in. */
export const HOUSE_AFTER_MS = 8000;

export function newLobby(): LobbyState {
  return { waiting: [] };
}

export function stepLobby(input: LobbyState, event: LobbyEvent, houseAfterMs: number): { state: LobbyState; effects: LobbyEffect[] } {
  let waiting = input.waiting.map((player) => ({ ...player }));
  const effects: LobbyEffect[] = [];

  if (event.type === 'join') {
    const { player, now } = event;
    const already = waiting.find((other) => other.pid === player.pid);
    if (already) {
      // The same browser again (a second tab, a reconnect): one place in line, newest details.
      Object.assign(already, player);
    } else if (waiting.length > 0) {
      const { since: _since, ...first } = waiting.shift()!;
      effects.push({ type: 'pair', a: first, b: { ...player } });
    } else {
      waiting.push({ ...player, since: now });
    }
  } else if (event.type === 'leave') {
    waiting = waiting.filter((player) => player.pid !== event.pid);
  } else {
    const [done, still] = [waiting.filter((player) => event.now >= player.since + houseAfterMs), waiting.filter((player) => event.now < player.since + houseAfterMs)];
    done.forEach((player) => effects.push({ type: 'empty', pid: player.pid }));
    waiting = still;
  }

  effects.push({ type: 'alarm', at: waiting.length > 0 ? Math.min(...waiting.map((player) => player.since + houseAfterMs)) : null });
  return { state: { waiting }, effects };
}
