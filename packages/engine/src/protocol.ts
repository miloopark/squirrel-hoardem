import type { Card } from './cards';
import type { HandValue } from './hand';
import type { MatchScore } from './match';
import { type TilePick, isValidPick } from './pick';
import type { Rules } from './rules';
import type { Seat } from './set';

/**
 * The messages that travel over the socket between a browser and the server.
 * Every message is one JSON object whose `t` field says what it is.
 */

/** What a browser may send. Browsers are never trusted: see parseClientMessage. */
export type ClientMessage =
  | { t: 'queue.join' }
  | { t: 'queue.leave' }
  /** The player's two tiles for a set, by tile number 0 to 15. */
  | { t: 'pick.lock'; set: number; tiles: TilePick }
  /** After a match in a friend room: play the same rival again. */
  | { t: 'rematch' }
  /** `sent` is the browser's own clock; the server echoes it back so the browser can measure the round trip. */
  | { t: 'ping'; sent: number };

/** How a rival is shown before and during a match. */
export interface RivalCard {
  name: string;
  /** Which squirrel colouring to draw. */
  look: number;
  /** Not sent in friend rooms, which sit outside the ladder. */
  rating?: number;
  streak?: number;
}

export interface Change {
  before: number;
  after: number;
}

/**
 * What the server sends. Every message carries `now`, the server clock in epoch
 * milliseconds, and deadlines are given on that same clock, so a browser can
 * draw its countdowns from the server's time instead of its own.
 */
export type ServerMessage = { now: number } & (
  /** The queue paired this player. The match is at /api/matches/<matchId>/ws. */
  | { t: 'match.found'; matchId: string; seat: Seat; rival: RivalCard }
  /** Nobody else is waiting. The browser plays the House instead, which scores nothing. */
  | { t: 'queue.empty' }
  | { t: 'set.countdown'; set: number; startsAt: number }
  /** The only time the grid is sent before the reveal. */
  | { t: 'set.memorize'; set: number; grid: Card[]; hideAt: number }
  /** The shared cards, sent only once the grid is hidden. */
  | { t: 'set.pick'; set: number; shared: Card[]; lockBy: number; youLocked: boolean; rivalLocked: boolean }
  | { t: 'set.rivalLocked'; set: number }
  | {
      t: 'set.result';
      set: number;
      grid: Card[];
      shared: Card[];
      picks: Record<Seat, TilePick>;
      hands: Record<Seat, HandValue>;
      winner: Seat | null;
      reason: 'hand' | 'speed' | 'dead-heat';
      best: TilePick;
      score: MatchScore;
    }
  /** `rating` and `streak` are sent only for ladder matches. `forfeit` means the loser was away for a whole set. */
  | { t: 'match.end'; winner: Seat; forfeit: boolean; rating?: Change; streak?: Change }
  | { t: 'pong'; sent: number }
  /** Sent to a player on entering a friend room, and again on every reconnect. */
  | { t: 'room.joined'; code: string; seat: Seat; rules: Rules; rival: RivalCard | null; rivalConnected: boolean; score: MatchScore }
  /** The rival arrived, dropped off or came back. */
  | { t: 'room.rival'; rival: RivalCard | null; connected: boolean }
  | { t: 'room.rematch'; by: Seat }
  /** The last message on a socket the server is about to close. */
  | { t: 'room.closed'; reason: 'full' | 'expired' | 'replaced' }
);

/** Longer messages are dropped unread. Real ones are under a hundred characters. */
export const MAX_CLIENT_MESSAGE_LENGTH = 1024;

/**
 * Reads one message from a browser. Returns the message with only the fields
 * the server uses, or null for anything it does not recognise. Never throws.
 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > MAX_CLIENT_MESSAGE_LENGTH) return null;

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;

  switch (message.t) {
    case 'queue.join':
      return { t: 'queue.join' };
    case 'queue.leave':
      return { t: 'queue.leave' };
    case 'rematch':
      return { t: 'rematch' };
    case 'pick.lock': {
      const { set, tiles } = message;
      if (typeof set !== 'number' || !Number.isInteger(set) || set < 1) return null;
      if (!isValidPick(tiles)) return null;
      return { t: 'pick.lock', set, tiles: [tiles[0], tiles[1]] };
    }
    case 'ping': {
      const { sent } = message;
      if (typeof sent !== 'number' || !Number.isFinite(sent)) return null;
      return { t: 'ping', sent };
    }
    default:
      return null;
  }
}
