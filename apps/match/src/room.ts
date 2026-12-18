import {
  type ClientMessage,
  DEFAULT_RULES,
  type Deal,
  type Lock,
  type MatchScore,
  type Phase,
  type RivalCard,
  type Rng,
  type Rules,
  type Seat,
  type ServerMessage,
  type Standing,
  applySet,
  completePick,
  dealSet,
  matchWinner,
  newScore,
  phaseMs,
  resolveSet,
} from '@hoardem/engine';

/**
 * A room as a state machine. A friend room is made empty and fills as players
 * arrive with its code; a ladder room is made by the lobby for two players it
 * has already paired. `step` takes the room as it is, one thing
 * that happened, and returns the room as it now is plus what to do about it.
 * It never reads the clock, never sends anything and never changes its input,
 * so the whole match can be tested without a server.
 */

export interface PlayerInfo {
  /** A random id the player's browser keeps, so a reconnect gets the same seat. */
  pid: string;
  name: string;
  look: number;
  /**
   * The player's account, with their rating and streak at the time. Set only by
   * the lobby, after Supabase has confirmed the sign-in; never read from a browser.
   */
  uid?: string;
  rating?: number;
  streak?: number;
}

export interface SeatState extends PlayerInfo {
  connected: boolean;
}

/** waiting: fewer than two players. over: match finished, a rematch is possible. closed: the room is gone. */
export type RoomPhase = 'waiting' | Phase | 'over' | 'closed';

/** Everything about a room. Plain JSON, so it can be saved and loaded as is. */
export interface RoomState {
  /** friend: opened with a code, rematches allowed. ladder: made by the lobby for two named players. */
  mode: 'friend' | 'ladder';
  code: string;
  rules: Rules;
  phase: RoomPhase;
  phaseStartedAt: number;
  /** When the current phase ends, or null when nothing is timed (waiting, over, closed). */
  phaseEndsAt: number | null;
  /** When an idle room closes itself. */
  expiresAt: number;
  seats: Record<Seat, SeatState | null>;
  score: MatchScore;
  /** The set being played, counting from 1. A dead heat replays the same number. */
  set: number;
  deal: Deal | null;
  locks: Record<Seat, Lock | null>;
  /** Who was already disconnected when this set began. Used to spot a player who missed a whole set. */
  absentAtStart: Record<Seat, boolean>;
  replay: boolean;
  lastResult: Extract<ServerMessage, { t: 'set.result' }> | null;
  winner: Seat | null;
  forfeit: boolean;
  rematch: Record<Seat, boolean>;
  /** A ladder match between two signed-in players. Only a ranked match is recorded. */
  ranked: boolean;
  /** What recording the result did to each player, once known. */
  recorded: Record<Seat, Standing> | null;
  /** Recording was tried and gave up. */
  recordFailed: boolean;
}

export type RoomEvent =
  | { type: 'join'; player: PlayerInfo; now: number }
  | { type: 'leave'; pid: string; now: number }
  | { type: 'message'; pid: string; message: ClientMessage; now: number }
  /** The finished ranked match was saved; here is what it did to each player. */
  | { type: 'recorded'; result: Record<Seat, Standing>; now: number }
  | { type: 'record-failed'; now: number }
  | { type: 'alarm'; now: number };

export type RoomEffect =
  | { type: 'send'; seat: Seat; message: ServerMessage }
  /** Tell a connection that has no seat why, then close it. */
  | { type: 'reject'; pid: string; message: ServerMessage }
  /** When to wake the room next, or null to cancel any alarm. Exactly one per step. */
  | { type: 'alarm'; at: number | null };

export const ROOM_IDLE_MS = 10 * 60 * 1000;
/** How long the two players of a ladder match have to arrive before it is called off. */
export const LADDER_JOIN_MS = 15 * 1000;
/** How long a finished ladder match stays, so a player who dropped at the end can still see the result. */
export const LADDER_DONE_MS = 60 * 1000;
export const LADDER_MEMORIZE_MS = 20 * 1000;
export const MEMORIZE_CHOICES: readonly number[] = [5000, 10000, 20000];

const SEATS: readonly Seat[] = ['a', 'b'];
const other = (seat: Seat): Seat => (seat === 'a' ? 'b' : 'a');

/** A server message before it is stamped with the clock. */
type Body = ServerMessage extends infer M ? (M extends { now: number } ? Omit<M, 'now'> : never) : never;

/**
 * Without `ladder`, an empty friend room. With it, a ladder room whose two seats
 * already belong to the paired players; nobody else can take one.
 */
export function createRoom(code: string, memorizeMs: number, now: number, ladder?: { a: PlayerInfo; b: PlayerInfo; joinMs: number }): RoomState {
  return {
    mode: ladder ? 'ladder' : 'friend',
    code,
    rules: { ...DEFAULT_RULES, memorizeMs: MEMORIZE_CHOICES.includes(memorizeMs) ? memorizeMs : DEFAULT_RULES.memorizeMs },
    phase: 'waiting',
    phaseStartedAt: now,
    phaseEndsAt: null,
    expiresAt: now + (ladder ? ladder.joinMs : ROOM_IDLE_MS),
    seats: ladder ? { a: { ...ladder.a, connected: false }, b: { ...ladder.b, connected: false } } : { a: null, b: null },
    score: newScore(),
    set: 0,
    deal: null,
    locks: { a: null, b: null },
    absentAtStart: { a: false, b: false },
    replay: false,
    lastResult: null,
    winner: null,
    forfeit: false,
    rematch: { a: false, b: false },
    ranked: ladder !== undefined && ladder.a.uid !== undefined && ladder.b.uid !== undefined,
    recorded: null,
    recordFailed: false,
  };
}

export function step(input: RoomState, event: RoomEvent, rng: Rng): { state: RoomState; effects: RoomEffect[] } {
  const state = JSON.parse(JSON.stringify(input)) as RoomState;
  const effects: RoomEffect[] = [];
  const { now } = event;

  const send = (seat: Seat, body: Body) => effects.push({ type: 'send', seat, message: { ...body, now } as ServerMessage });
  const both = (body: Body) => SEATS.forEach((seat) => send(seat, body));
  const seatOf = (pid: string): Seat | null => SEATS.find((seat) => state.seats[seat]?.pid === pid) ?? null;
  const connected = (seat: Seat): boolean => state.seats[seat]?.connected ?? false;
  const cardOf = (seat: Seat): RivalCard | null => {
    const player = state.seats[seat];
    if (!player) return null;
    const standing = player.rating !== undefined && player.streak !== undefined ? { rating: player.rating, streak: player.streak } : {};
    return { name: player.name, look: player.look, ...standing };
  };

  const ladder = state.mode === 'ladder';
  /** How long the room stays once nothing is timed. A ladder room still waiting for its players keeps its first deadline. */
  const stayOpen = () => {
    if (ladder && state.phase === 'waiting') return;
    state.expiresAt = now + (ladder ? LADDER_DONE_MS : ROOM_IDLE_MS);
  };

  const startPhase = (phase: Phase) => {
    state.phase = phase;
    state.phaseStartedAt = now;
    state.phaseEndsAt = now + phaseMs(phase, state.rules);
  };

  const startSet = () => {
    if (!state.replay) state.set += 1;
    state.replay = false;
    state.deal = null;
    state.locks = { a: null, b: null };
    state.lastResult = null;
    state.absentAtStart = { a: !connected('a'), b: !connected('b') };
    startPhase('countdown');
    both({ t: 'set.countdown', set: state.set, startsAt: state.phaseEndsAt! });
  };

  const pickMessage = (seat: Seat): Body => ({
    t: 'set.pick',
    set: state.set,
    shared: state.deal!.shared,
    lockBy: state.phaseEndsAt!,
    youLocked: state.locks[seat] !== null,
    rivalLocked: state.locks[other(seat)] !== null,
  });

  /** What a player who has just (re)joined needs for the phase in progress, and nothing they should not see. */
  const catchUp = (seat: Seat) => {
    if (state.phase === 'countdown') send(seat, { t: 'set.countdown', set: state.set, startsAt: state.phaseEndsAt! });
    else if (state.phase === 'memorize') send(seat, { t: 'set.memorize', set: state.set, grid: state.deal!.grid, hideAt: state.phaseEndsAt! });
    else if (state.phase === 'pick') send(seat, pickMessage(seat));
    else if (state.phase === 'reveal' && state.lastResult) send(seat, state.lastResult);
    else if (state.phase === 'over' && state.winner) {
      send(seat, { t: 'match.end', winner: state.winner, forfeit: state.forfeit, ranked: state.ranked });
      if (state.recorded) send(seat, { t: 'match.recorded', ...state.recorded[seat] });
      else if (state.recordFailed) send(seat, { t: 'match.unrecorded' });
    }
  };

  const endMatch = () => {
    state.phase = 'over';
    state.phaseEndsAt = null;
    state.rematch = { a: false, b: false };
    stayOpen();
    both({ t: 'match.end', winner: state.winner!, forfeit: state.forfeit, ranked: state.ranked });
  };

  const close = () => {
    both({ t: 'room.closed', reason: 'expired' });
    state.phase = 'closed';
    state.phaseEndsAt = null;
  };

  const resolve = () => {
    const missedWholeSet = (seat: Seat) => state.absentAtStart[seat] && !connected(seat) && state.locks[seat] === null;
    if (missedWholeSet('a') && missedWholeSet('b')) return close();
    for (const seat of SEATS) {
      if (missedWholeSet(seat)) {
        state.winner = other(seat);
        state.forfeit = true;
        return endMatch();
      }
    }

    const deal = state.deal!;
    const outOfTime = (): Lock => ({ pick: completePick([], rng), lockMs: state.rules.pickMs });
    const locks = { a: state.locks.a ?? outOfTime(), b: state.locks.b ?? outOfTime() };
    const result = resolveSet(deal, locks, state.rules);

    state.score = applySet(state.score, result);
    state.replay = result.winner === null;
    state.winner = matchWinner(state.score, state.rules);
    startPhase('reveal');
    state.lastResult = {
      t: 'set.result',
      now,
      set: state.set,
      grid: deal.grid,
      shared: deal.shared,
      picks: { a: locks.a.pick, b: locks.b.pick },
      hands: result.hands,
      winner: result.winner,
      reason: result.reason,
      best: result.best.pick,
      score: state.score,
    };
    both(state.lastResult);
  };

  if (event.type === 'join') {
    const { player } = event;
    let seat = seatOf(player.pid);
    if (state.phase === 'closed') {
      effects.push({ type: 'reject', pid: player.pid, message: { t: 'room.closed', reason: 'expired', now } });
    } else if (!seat && state.seats.a && state.seats.b) {
      effects.push({ type: 'reject', pid: player.pid, message: { t: 'room.closed', reason: 'full', now } });
    } else {
      seat ??= state.seats.a ? 'b' : 'a';
      // In a ladder room the seat keeps what the lobby put there: the browser's own
      // word for its name, squirrel or account counts for nothing.
      state.seats[seat] = ladder ? { ...state.seats[seat]!, connected: true } : { pid: player.pid, name: player.name, look: player.look, connected: true };
      if (state.phase !== 'over') stayOpen();
      const rival = other(seat);
      send(seat, { t: 'room.joined', code: state.code, seat, rules: state.rules, rival: cardOf(rival), rivalConnected: connected(rival), score: state.score });
      if (state.seats[rival]) send(rival, { t: 'room.rival', rival: cardOf(seat), connected: true });
      if (state.phase === 'waiting' && connected('a') && connected('b')) startSet();
      else catchUp(seat);
    }
  } else if (event.type === 'leave') {
    const seat = seatOf(event.pid);
    if (seat && state.phase !== 'closed') {
      state.seats[seat] = { ...state.seats[seat]!, connected: false };
      send(other(seat), { t: 'room.rival', rival: cardOf(seat), connected: false });
    }
  } else if (event.type === 'message') {
    const seat = seatOf(event.pid);
    const { message } = event;
    if (!seat || state.phase === 'closed') {
      // not a player in this room: say nothing
    } else if (message.t === 'ping') {
      send(seat, { t: 'pong', sent: message.sent });
    } else if (message.t === 'pick.lock') {
      if (state.phase === 'pick' && message.set === state.set && !state.locks[seat]) {
        state.locks[seat] = { pick: message.tiles, lockMs: now - state.phaseStartedAt };
        send(other(seat), { t: 'set.rivalLocked', set: state.set });
        if (state.locks.a && state.locks.b) resolve();
      }
    } else if (message.t === 'rematch') {
      if (!ladder && state.phase === 'over' && !state.rematch[seat]) {
        state.rematch[seat] = true;
        stayOpen();
        both({ t: 'room.rematch', by: seat });
        if (state.rematch.a && state.rematch.b) {
          state.score = newScore();
          state.set = 0;
          state.winner = null;
          state.forfeit = false;
          state.replay = false;
          startSet();
        }
      }
    }
  } else if (event.type === 'recorded') {
    if (state.ranked && state.phase === 'over' && !state.recorded) {
      state.recorded = event.result;
      state.recordFailed = false;
      SEATS.forEach((seat) => send(seat, { t: 'match.recorded', ...event.result[seat] }));
    }
  } else if (event.type === 'record-failed') {
    if (state.ranked && state.phase === 'over' && !state.recorded && !state.recordFailed) {
      state.recordFailed = true;
      both({ t: 'match.unrecorded' });
    }
  } else if (state.phase !== 'closed') {
    // alarm
    if (state.phaseEndsAt !== null && now >= state.phaseEndsAt) {
      if (state.phase === 'countdown') {
        state.deal = dealSet(rng);
        startPhase('memorize');
        both({ t: 'set.memorize', set: state.set, grid: state.deal.grid, hideAt: state.phaseEndsAt! });
      } else if (state.phase === 'memorize') {
        startPhase('pick');
        SEATS.forEach((seat) => send(seat, pickMessage(seat)));
      } else if (state.phase === 'pick') {
        resolve();
      } else if (state.phase === 'reveal') {
        if (state.winner) endMatch();
        else startSet();
      }
    } else if (state.phaseEndsAt === null && now >= state.expiresAt) {
      close();
    }
  }

  effects.push({ type: 'alarm', at: state.phase === 'closed' ? null : (state.phaseEndsAt ?? state.expiresAt) });
  return { state, effects };
}
