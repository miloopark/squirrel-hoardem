import { type ClientMessage, type Rng, type Seat, type ServerMessage, type TilePick, bestPick, isValidPick, scorePick, seededRng } from '@hoardem/engine';
import { describe, expect, it } from 'vitest';
import { LADDER_DONE_MS, LADDER_JOIN_MS, LADDER_MEMORIZE_MS, ROOM_IDLE_MS, type RoomEvent, type RoomState, createRoom, step } from '../src/room';

type Of<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** Drives the state machine the way the Durable Object does, with a clock the test controls. */
class Table {
  now = 1_000_000;
  rng: Rng = seededRng(7);
  state: RoomState;
  sent: Record<Seat, ServerMessage[]> = { a: [], b: [] };
  rejected: { pid: string; message: ServerMessage }[] = [];
  alarmAt: number | null;

  constructor(memorizeMs = 5000) {
    this.state = createRoom('KNRT', memorizeMs, this.now);
    this.alarmAt = this.state.expiresAt;
  }
  apply(event: RoomEvent) {
    // frozen input: any attempt by step() to change it in place throws
    const result = step(deepFreeze(this.state), event, this.rng);
    this.state = result.state;
    expect(result.effects.filter((effect) => effect.type === 'alarm')).toHaveLength(1);
    for (const effect of result.effects) {
      if (effect.type === 'send') this.sent[effect.seat].push(effect.message);
      else if (effect.type === 'reject') this.rejected.push(effect);
      else this.alarmAt = effect.at;
    }
  }
  join(pid: string) {
    this.apply({ type: 'join', player: { pid, name: pid, look: 1 }, now: this.now });
  }
  leave(pid: string) {
    this.apply({ type: 'leave', pid, now: this.now });
  }
  say(pid: string, message: ClientMessage) {
    this.apply({ type: 'message', pid, message, now: this.now });
  }
  lock(pid: string, tiles: TilePick, set = this.state.set) {
    this.say(pid, { t: 'pick.lock', set, tiles });
  }
  wait(ms: number) {
    this.now += ms;
  }
  /** Jumps to the next alarm and fires it. */
  tick() {
    if (this.alarmAt === null) throw new Error('no alarm is set');
    this.now = this.alarmAt;
    this.apply({ type: 'alarm', now: this.now });
  }
  last<T extends ServerMessage['t']>(seat: Seat, t: T): Of<T> {
    const found = [...this.sent[seat]].reverse().find((message) => message.t === t);
    if (!found) throw new Error(`no ${t} was sent to seat ${seat}`);
    return found as Of<T>;
  }
  count(seat: Seat, t: ServerMessage['t']) {
    return this.sent[seat].filter((message) => message.t === t).length;
  }
  clear() {
    this.sent = { a: [], b: [] };
  }
  /** Both players lock so that the given seat wins the set outright. */
  playSet(winner: Seat) {
    const deal = this.state.deal!;
    let worst: TilePick = [0, 1];
    for (let i = 0; i < 16; i++)
      for (let j = i + 1; j < 16; j++) if (scorePick(deal, [i, j]).score < scorePick(deal, worst).score) worst = [i, j];
    this.lock(winner === 'a' ? 'ann' : 'bob', bestPick(deal).pick);
    this.lock(winner === 'a' ? 'bob' : 'ann', worst);
  }
  /** From the end of one set's reveal to the next set's pick phase. */
  toNextPick() {
    this.tick(); // reveal ends, countdown starts
    this.tick(); // cards face up
    this.tick(); // cards buried
  }
}

const seated = (memorizeMs = 5000) => {
  const t = new Table(memorizeMs);
  t.join('ann');
  t.join('bob');
  return t;
};
const atMemorize = () => {
  const t = seated();
  t.tick();
  return t;
};
const atPick = () => {
  const t = atMemorize();
  t.tick();
  return t;
};

describe('joining a room', () => {
  it('seats the first player and waits', () => {
    const t = new Table();
    t.join('ann');
    expect(t.last('a', 'room.joined')).toMatchObject({ code: 'KNRT', seat: 'a', rival: null, rivalConnected: false, score: { a: 0, b: 0 } });
    expect(t.state.phase).toBe('waiting');
    expect(t.alarmAt).toBe(t.now + ROOM_IDLE_MS);
  });

  it('starts the countdown when the second player arrives', () => {
    const t = seated();
    expect(t.last('b', 'room.joined')).toMatchObject({ seat: 'b', rival: { name: 'ann', look: 1 }, rivalConnected: true });
    expect(t.last('a', 'room.rival')).toMatchObject({ rival: { name: 'bob' }, connected: true });
    expect(t.last('a', 'set.countdown')).toMatchObject({ set: 1, startsAt: t.now + 3000 });
    expect(t.last('b', 'set.countdown')).toMatchObject({ set: 1, startsAt: t.now + 3000 });
    expect(t.state.phase).toBe('countdown');
    expect(t.alarmAt).toBe(t.now + 3000);
  });

  it('refuses a third player', () => {
    const t = seated();
    t.join('cat');
    expect(t.rejected).toHaveLength(1);
    expect(t.rejected[0]).toMatchObject({ pid: 'cat', message: { t: 'room.closed', reason: 'full' } });
    expect(t.state.seats.a?.pid).toBe('ann');
    expect(t.state.seats.b?.pid).toBe('bob');
  });

  it('lets a second tab with the same id keep its own seat', () => {
    const t = new Table();
    t.join('ann');
    t.join('ann');
    expect(t.rejected).toHaveLength(0);
    expect(t.state.seats.b).toBeNull();
    expect(t.count('a', 'room.joined')).toBe(2);
  });

  it('uses the memorize window the host chose, or 20 seconds if it is not on the list', () => {
    expect(createRoom('KNRT', 5000, 0).rules.memorizeMs).toBe(5000);
    expect(createRoom('KNRT', 10000, 0).rules.memorizeMs).toBe(10000);
    expect(createRoom('KNRT', 1234, 0).rules.memorizeMs).toBe(20000);
  });
});

describe('one set', () => {
  it('shows both players the same sixteen cards and no shared cards', () => {
    const t = atMemorize();
    const a = t.last('a', 'set.memorize');
    expect(a.grid).toHaveLength(16);
    expect(t.last('b', 'set.memorize').grid).toEqual(a.grid);
    expect(a.hideAt).toBe(t.now + 5000);
    expect(JSON.stringify(t.sent)).not.toContain('"shared"');
  });

  it('sends the three shared cards only once the grid is hidden', () => {
    const t = atPick();
    const pick = t.last('a', 'set.pick');
    expect(pick.shared).toHaveLength(3);
    expect(pick).toMatchObject({ set: 1, lockBy: t.now + 20000, youLocked: false, rivalLocked: false });
    expect(t.last('a', 'set.memorize').grid.some((card) => pick.shared.includes(card))).toBe(false);
    expect(Object.keys(pick)).not.toContain('grid');
  });

  it('tells only the rival that a player has locked, and not which tiles', () => {
    const t = atPick();
    t.lock('ann', [0, 1]);
    expect(t.count('b', 'set.rivalLocked')).toBe(1);
    expect(t.count('a', 'set.rivalLocked')).toBe(0);
    expect(Object.keys(t.last('b', 'set.rivalLocked')).sort()).toEqual(['now', 'set', 't']);
    expect(t.state.phase).toBe('pick');
  });

  it('reveals as soon as both players have locked', () => {
    const t = atPick();
    t.wait(2000);
    t.lock('ann', [0, 1]);
    t.wait(1000);
    t.lock('bob', [2, 3]);
    const result = t.last('a', 'set.result');
    expect(t.last('b', 'set.result')).toEqual(result);
    expect(result.picks).toEqual({ a: [0, 1], b: [2, 3] });
    expect(result.grid).toEqual(t.last('a', 'set.memorize').grid);
    expect(isValidPick(result.best)).toBe(true);
    expect(t.state.phase).toBe('reveal');
    expect(t.alarmAt).toBe(t.now + 6000);
  });

  it('ignores a lock sent while the cards are still face up', () => {
    const t = atMemorize();
    t.lock('ann', [0, 1]);
    expect(t.count('b', 'set.rivalLocked')).toBe(0);
    expect(t.state.locks.a).toBeNull();
  });

  it('ignores a lock for another set', () => {
    const t = atPick();
    t.lock('ann', [0, 1], 2);
    expect(t.state.locks.a).toBeNull();
  });

  it('keeps the first lock when a player sends two', () => {
    const t = atPick();
    t.lock('ann', [0, 1]);
    t.lock('ann', [5, 6]);
    t.lock('bob', [2, 3]);
    expect(t.last('a', 'set.result').picks.a).toEqual([0, 1]);
    expect(t.count('b', 'set.rivalLocked')).toBe(1);
  });

  it('fills in missing picks when time runs out', () => {
    const t = atPick();
    t.lock('ann', [4, 9]);
    t.tick();
    const result = t.last('b', 'set.result');
    expect(result.picks.a).toEqual([4, 9]);
    expect(isValidPick(result.picks.b)).toBe(true);
  });

  it('gives equal hands to the faster lock', () => {
    const t = atPick();
    t.wait(1000);
    t.lock('bob', [0, 1]);
    t.wait(2000);
    t.lock('ann', [0, 1]);
    expect(t.last('a', 'set.result')).toMatchObject({ winner: 'b', reason: 'speed', score: { a: 0, b: 1 } });
  });

  it('replays the same set number after a dead heat and leaves the score alone', () => {
    const t = atPick();
    const firstGrid = t.last('a', 'set.memorize').grid;
    t.lock('ann', [0, 1]);
    t.lock('bob', [0, 1]);
    expect(t.last('a', 'set.result')).toMatchObject({ winner: null, reason: 'dead-heat', score: { a: 0, b: 0 } });
    t.tick();
    expect(t.last('a', 'set.countdown').set).toBe(1);
    t.tick();
    expect(t.last('a', 'set.memorize').grid).not.toEqual(firstGrid);
  });
});

describe('a whole match', () => {
  const wonTwoNil = () => {
    const t = atPick();
    t.playSet('a');
    t.toNextPick();
    t.playSet('a');
    return t;
  };

  it('moves to set 2 after the reveal', () => {
    const t = atPick();
    t.playSet('b');
    expect(t.last('a', 'set.result')).toMatchObject({ winner: 'b', reason: 'hand', score: { a: 0, b: 1 } });
    t.tick();
    expect(t.last('a', 'set.countdown').set).toBe(2);
  });

  it('ends when a player has two sets', () => {
    const t = wonTwoNil();
    expect(t.last('b', 'set.result').score).toEqual({ a: 2, b: 0 });
    expect(t.count('a', 'match.end')).toBe(0);
    t.tick();
    expect(t.last('a', 'match.end')).toMatchObject({ winner: 'a', forfeit: false });
    expect(t.last('b', 'match.end')).toMatchObject({ winner: 'a', forfeit: false });
    expect(Object.keys(t.last('a', 'match.end'))).not.toContain('rating');
    expect(t.state.phase).toBe('over');
    expect(t.alarmAt).toBe(t.now + ROOM_IDLE_MS);
  });

  it('starts again at nil all when both players ask for a rematch', () => {
    const t = wonTwoNil();
    t.tick();
    t.say('bob', { t: 'rematch' });
    expect(t.last('a', 'room.rematch').by).toBe('b');
    expect(t.state.phase).toBe('over');
    t.say('ann', { t: 'rematch' });
    expect(t.last('b', 'set.countdown').set).toBe(1);
    expect(t.state.score).toEqual({ a: 0, b: 0 });
    expect(t.state.phase).toBe('countdown');
  });

  it('ignores a rematch request in the middle of a match', () => {
    const t = atPick();
    t.say('ann', { t: 'rematch' });
    expect(t.count('b', 'room.rematch')).toBe(0);
  });
});

describe('dropping out and coming back', () => {
  it('tells the rival when a player leaves and returns', () => {
    const t = atPick();
    t.leave('bob');
    expect(t.last('a', 'room.rival').connected).toBe(false);
    t.join('bob');
    expect(t.last('a', 'room.rival').connected).toBe(true);
  });

  it('shows the grid again to a player who returns while it is face up', () => {
    const t = atMemorize();
    const before = t.last('b', 'set.memorize');
    t.leave('bob');
    t.clear();
    t.wait(1500);
    t.join('bob');
    expect(t.last('b', 'room.joined')).toMatchObject({ seat: 'b', rivalConnected: true });
    expect(t.last('b', 'set.memorize')).toMatchObject({ grid: before.grid, hideAt: before.hideAt });
  });

  it('gives a player who returns during the pick the shared cards, their lock state and never the grid', () => {
    const t = atPick();
    t.lock('bob', [2, 3]);
    t.leave('bob');
    t.clear();
    t.join('bob');
    expect(t.last('b', 'set.pick')).toMatchObject({ youLocked: true, rivalLocked: false });
    expect(t.count('b', 'set.memorize')).toBe(0);
    expect(JSON.stringify(t.sent.b)).not.toContain('"grid"');
    expect(JSON.stringify(t.sent.b)).not.toContain('"tiles"');
  });

  it('shows the result again to a player who returns during the reveal', () => {
    const t = atPick();
    t.playSet('a');
    t.leave('bob');
    t.clear();
    t.join('bob');
    expect(t.last('b', 'set.result').winner).toBe('a');
  });

  it('forfeits the match for a player who is away for a whole set', () => {
    const t = atPick();
    t.playSet('a');
    t.leave('bob');
    t.toNextPick();
    t.lock('ann', [0, 1]);
    t.tick();
    expect(t.last('a', 'match.end')).toMatchObject({ winner: 'a', forfeit: true });
    expect(t.state.phase).toBe('over');
  });

  it('does not forfeit a player who was away only briefly', () => {
    const t = atMemorize();
    t.leave('bob');
    t.tick();
    t.join('bob');
    t.tick();
    expect(isValidPick(t.last('a', 'set.result').picks.b)).toBe(true);
    expect(t.count('a', 'match.end')).toBe(0);
  });

  it('closes the room when both players are away for a whole set', () => {
    const t = atPick();
    t.playSet('a');
    t.leave('ann');
    t.leave('bob');
    t.toNextPick();
    t.tick();
    expect(t.state.phase).toBe('closed');
    expect(t.alarmAt).toBeNull();
  });
});

describe('housekeeping', () => {
  it('closes a room nobody joins', () => {
    const t = new Table();
    t.join('ann');
    t.tick();
    expect(t.last('a', 'room.closed').reason).toBe('expired');
    expect(t.state.phase).toBe('closed');
    expect(t.alarmAt).toBeNull();
  });

  it('answers a ping with the same number', () => {
    const t = new Table();
    t.join('ann');
    t.say('ann', { t: 'ping', sent: 42 });
    expect(t.last('a', 'pong').sent).toBe(42);
  });

  it('ignores messages from someone who is not seated', () => {
    const t = seated();
    t.clear();
    t.say('zed', { t: 'ping', sent: 1 });
    expect(t.sent).toEqual({ a: [], b: [] });
  });

  it('stamps every message with the server clock', () => {
    const t = atPick();
    t.playSet('a');
    const all = [...t.sent.a, ...t.sent.b];
    expect(all.length).toBeGreaterThan(8);
    expect(all.every((message) => Number.isFinite(message.now))).toBe(true);
  });
});

describe('a ladder room', () => {
  const ANN = { pid: 'ann', name: 'ann', look: 1 };
  const BOB = { pid: 'bob', name: 'bob', look: 1 };
  /** A room as the lobby makes it: both players seated, neither connected yet. */
  const ladder = () => {
    const t = new Table();
    t.state = createRoom('0b6f1c1e-7c1d-4f0a-9d53-3f8f2a6f5e10', LADDER_MEMORIZE_MS, t.now, { a: ANN, b: BOB, joinMs: LADDER_JOIN_MS });
    t.alarmAt = t.state.expiresAt;
    return t;
  };
  const finished = () => {
    const t = ladder();
    t.join('ann');
    t.join('bob');
    t.tick(); // cards face up
    t.tick(); // cards buried
    t.playSet('a');
    t.toNextPick();
    t.playSet('a');
    t.tick(); // reveal ends, match over
    return t;
  };

  it('starts with both players seated, nobody connected, and a deadline to arrive', () => {
    const t = ladder();
    expect(t.state.mode).toBe('ladder');
    expect(t.state.seats).toEqual({ a: { ...ANN, connected: false }, b: { ...BOB, connected: false } });
    expect(t.state.rules.memorizeMs).toBe(LADDER_MEMORIZE_MS);
    expect(t.state.expiresAt).toBe(t.now + LADDER_JOIN_MS);
  });

  it('tells the first to arrive who the rival is, and does not move the deadline', () => {
    const t = ladder();
    const deadline = t.state.expiresAt;
    t.wait(2000);
    t.join('bob');
    expect(t.last('b', 'room.joined')).toMatchObject({ seat: 'b', rival: { name: 'ann', look: 1 }, rivalConnected: false });
    expect(t.state.phase).toBe('waiting');
    expect(t.state.expiresAt).toBe(deadline);
    expect(t.alarmAt).toBe(deadline);
  });

  it('starts set 1 once both have arrived', () => {
    const t = ladder();
    t.join('ann');
    t.join('bob');
    expect(t.last('a', 'set.countdown').set).toBe(1);
    expect(t.last('b', 'set.countdown').set).toBe(1);
  });

  it('refuses a stranger, whether or not the players have arrived', () => {
    const t = ladder();
    t.join('eve');
    t.join('ann');
    t.join('eve');
    expect(t.rejected.map((r) => r.message)).toMatchObject([
      { t: 'room.closed', reason: 'full' },
      { t: 'room.closed', reason: 'full' },
    ]);
    expect(t.state.seats.b).toEqual({ ...BOB, connected: false });
  });

  it('closes when a player never arrives', () => {
    const t = ladder();
    t.join('ann');
    t.tick();
    expect(t.last('a', 'room.closed').reason).toBe('expired');
    expect(t.state.phase).toBe('closed');
    expect(t.alarmAt).toBeNull();
  });

  it('plays to the end of the match like any room', () => {
    const t = finished();
    expect(t.last('a', 'match.end')).toMatchObject({ winner: 'a', forfeit: false });
    expect(t.last('b', 'match.end')).toMatchObject({ winner: 'a', forfeit: false });
  });

  it('ignores a rematch', () => {
    const t = finished();
    t.clear();
    t.say('ann', { t: 'rematch' });
    t.say('bob', { t: 'rematch' });
    expect(t.count('a', 'room.rematch') + t.count('b', 'room.rematch')).toBe(0);
    expect(t.count('a', 'set.countdown')).toBe(0);
    expect(t.state.phase).toBe('over');
  });

  it('closes a minute after the match ends, even if a player comes back', () => {
    const t = finished();
    const closesAt = t.now + LADDER_DONE_MS;
    expect(t.state.expiresAt).toBe(closesAt);
    t.wait(5000);
    t.leave('bob');
    t.join('bob');
    expect(t.state.expiresAt).toBe(closesAt);
    expect(t.last('b', 'match.end').winner).toBe('a');
  });
});

describe('a friend room', () => {
  it('is what createRoom makes when no ladder players are given', () => {
    expect(createRoom('KNRT', 5000, 0).mode).toBe('friend');
  });
});

describe('a ranked match', () => {
  const ANN = { pid: 'ann', name: 'acornado', look: 2, uid: 'user-ann', rating: 1000, streak: 0 };
  const BOB = { pid: 'bob', name: 'bushytail', look: 3, uid: 'user-bob', rating: 1016, streak: 1 };
  const RESULT = {
    a: { rating: { before: 1000, after: 1016 }, streak: { before: 0, after: 1 } },
    b: { rating: { before: 1016, after: 1000 }, streak: { before: 1, after: 0 } },
  };
  const ladder = (a: object = ANN, b: object = BOB) => {
    const t = new Table();
    t.state = createRoom('0b6f1c1e-7c1d-4f0a-9d53-3f8f2a6f5e10', LADDER_MEMORIZE_MS, t.now, { a: a as typeof ANN, b: b as typeof BOB, joinMs: LADDER_JOIN_MS });
    t.alarmAt = t.state.expiresAt;
    return t;
  };
  const finished = (t = ladder()) => {
    t.join('ann');
    t.join('bob');
    t.tick();
    t.tick();
    t.playSet('a');
    t.toNextPick();
    t.playSet('a');
    t.tick();
    return t;
  };

  it('is ranked only when the lobby vouched for both players', () => {
    expect(ladder().state.ranked).toBe(true);
    expect(ladder(ANN, { pid: 'bob', name: 'bob', look: 1 }).state.ranked).toBe(false);
    expect(ladder({ pid: 'ann', name: 'ann', look: 1 }, BOB).state.ranked).toBe(false);
    expect(createRoom('KNRT', 5000, 0).ranked).toBe(false);
  });

  it("shows each player the rival's saved name, rating and streak", () => {
    const t = ladder();
    t.join('ann');
    expect(t.last('a', 'room.joined').rival).toEqual({ name: 'bushytail', look: 3, rating: 1016, streak: 1 });
  });

  it('keeps the name, squirrel and account the lobby checked, whatever the joining browser claims', () => {
    const t = ladder();
    t.apply({ type: 'join', player: { pid: 'ann', name: 'IMPOSTOR', look: 4, uid: 'user-bob', rating: 9999 } as never, now: t.now });
    expect(t.state.seats.a).toEqual({ ...ANN, connected: true });
  });

  it('says at the end whether the match was ranked', () => {
    expect(finished().last('a', 'match.end')).toMatchObject({ winner: 'a', ranked: true });
    expect(finished(ladder(ANN, { pid: 'bob', name: 'bob', look: 1 })).last('b', 'match.end')).toMatchObject({ ranked: false });
  });

  it('tells each player their own new rating and streak once the result is recorded', () => {
    const t = finished();
    t.apply({ type: 'recorded', result: RESULT, now: t.now });
    expect(t.last('a', 'match.recorded')).toMatchObject(RESULT.a);
    expect(t.last('b', 'match.recorded')).toMatchObject(RESULT.b);
    expect(t.state.recorded).toEqual(RESULT);
  });

  it('tells both players when the result could not be saved', () => {
    const t = finished();
    t.apply({ type: 'record-failed', now: t.now });
    expect(t.count('a', 'match.unrecorded')).toBe(1);
    expect(t.count('b', 'match.unrecorded')).toBe(1);
    expect(t.state.recordFailed).toBe(true);
  });

  it('gives a player who comes back after the end the result and then their new standing', () => {
    const t = finished();
    t.apply({ type: 'recorded', result: RESULT, now: t.now });
    t.leave('bob');
    t.clear();
    t.join('bob');
    expect(t.sent.b.map((message) => message.t)).toEqual(['room.joined', 'match.end', 'match.recorded']);
    expect(t.last('b', 'match.recorded')).toMatchObject(RESULT.b);
  });

  it('takes a recorded result only once, and only for a finished ranked match', () => {
    const t = finished();
    t.apply({ type: 'recorded', result: RESULT, now: t.now });
    t.apply({ type: 'recorded', result: { a: RESULT.b, b: RESULT.a }, now: t.now });
    expect(t.count('a', 'match.recorded')).toBe(1);
    expect(t.state.recorded).toEqual(RESULT);

    const midway = ladder();
    midway.join('ann');
    midway.join('bob');
    midway.apply({ type: 'recorded', result: RESULT, now: midway.now });
    expect(midway.state.recorded).toBeNull();

    const casual = finished(ladder(ANN, { pid: 'bob', name: 'bob', look: 1 }));
    casual.apply({ type: 'recorded', result: RESULT, now: casual.now });
    casual.apply({ type: 'record-failed', now: casual.now });
    expect(casual.count('a', 'match.recorded') + casual.count('a', 'match.unrecorded')).toBe(0);
  });
});
