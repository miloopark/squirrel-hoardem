import { describe, expect, it } from 'vitest';
import { evaluateHand } from '../src/hand';
import { MAX_CLIENT_MESSAGE_LENGTH, type ServerMessage, parseClientMessage } from '../src/protocol';
import { DEFAULT_RULES } from '../src/rules';

describe('parseClientMessage', () => {
  it('reads a request to join the queue', () => {
    expect(parseClientMessage('{"t":"queue.join"}')).toEqual({ t: 'queue.join' });
  });

  it('reads a sign-in token sent with a request to join the queue', () => {
    const token = 'eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ1In0.c2ln-_';
    expect(parseClientMessage(JSON.stringify({ t: 'queue.join', token }))).toEqual({ t: 'queue.join', token });
    const long = 'a'.repeat(3000);
    expect(parseClientMessage(JSON.stringify({ t: 'queue.join', token: long }))).toEqual({ t: 'queue.join', token: long });
  });

  it('refuses a join whose token is not shaped like one, instead of letting the player in as a guest', () => {
    for (const token of ['has spaces', '', 42, null, ['a'], 'a'.repeat(3601), 'semi;colon']) {
      expect(parseClientMessage(JSON.stringify({ t: 'queue.join', token })), JSON.stringify(token)).toBeNull();
    }
  });

  it('reads a request to leave the queue', () => {
    expect(parseClientMessage('{"t":"queue.leave"}')).toEqual({ t: 'queue.leave' });
  });

  it('reads a lock', () => {
    expect(parseClientMessage('{"t":"pick.lock","set":1,"tiles":[7,9]}')).toEqual({ t: 'pick.lock', set: 1, tiles: [7, 9] });
  });

  it('reads a ping', () => {
    expect(parseClientMessage('{"t":"ping","sent":123}')).toEqual({ t: 'ping', sent: 123 });
  });

  it('reads a request for a rematch', () => {
    expect(parseClientMessage('{"t":"rematch"}')).toEqual({ t: 'rematch' });
  });

  it('drops fields it does not know', () => {
    expect(parseClientMessage('{"t":"ping","sent":5,"admin":true}')).toEqual({ t: 'ping', sent: 5 });
    expect(parseClientMessage('{"t":"queue.join","rating":9999}')).toEqual({ t: 'queue.join' });
  });

  it.each([
    [42],
    [undefined],
    [null],
    [''],
    ['not json'],
    ['[1,2]'],
    ['7'],
    ['null'],
    ['"ping"'],
    ['{}'],
    ['{"t":"match.end"}'],
    ['{"t":"pick.lock","set":1,"tiles":[7,7]}'],
    ['{"t":"pick.lock","set":1,"tiles":[7]}'],
    ['{"t":"pick.lock","set":1,"tiles":[7,16]}'],
    ['{"t":"pick.lock","set":1,"tiles":["H","J"]}'],
    ['{"t":"pick.lock","set":1}'],
    ['{"t":"pick.lock","set":0,"tiles":[7,9]}'],
    ['{"t":"pick.lock","set":-1,"tiles":[7,9]}'],
    ['{"t":"pick.lock","set":1.5,"tiles":[7,9]}'],
    ['{"t":"pick.lock","set":"1","tiles":[7,9]}'],
    ['{"t":"pick.lock","tiles":[7,9]}'],
    ['{"t":"ping"}'],
    ['{"t":"ping","sent":"now"}'],
    ['{"t":"ping","sent":null}'],
    ['{"t":"ping","sent":1e999}'],
  ])('returns null for %j', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it('returns null for a message over 4,096 characters', () => {
    expect(MAX_CLIENT_MESSAGE_LENGTH).toBe(4096);
    const padded = JSON.stringify({ t: 'ping', sent: 1, pad: 'x'.repeat(MAX_CLIENT_MESSAGE_LENGTH) });
    expect(parseClientMessage(padded)).toBeNull();
  });

  it('never throws, whatever it is given', () => {
    const odd: unknown[] = [Symbol('x'), {}, [], () => 1, 12n, '{"t":{"toString":1}}', '{"__proto__":{"t":"ping","sent":1}}', '{"t":"pick.lock","set":1,"tiles":{"length":2}}'];
    for (const raw of odd) expect(() => parseClientMessage(raw)).not.toThrow();
    for (const raw of odd) expect(parseClientMessage(raw)).toBeNull();
  });
});

describe('server messages', () => {
  it('cover a whole match, each stamped with the server clock', () => {
    const hand = evaluateHand([0, 1, 2, 3, 17]);
    const now = 1_797_550_000_000;
    // if a message shape changes, this list stops compiling
    const match: ServerMessage[] = [
      { t: 'match.found', now, matchId: 'm1', seat: 'a', rival: { name: 'maple_knight', look: 2, rating: 1012, streak: 3 }, ranked: true },
      { t: 'queue.empty', now },
      { t: 'queue.denied', now, reason: 'signin' },
      { t: 'set.countdown', now, set: 1, startsAt: now + 3000 },
      { t: 'set.memorize', now, set: 1, grid: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], hideAt: now + 20000 },
      { t: 'set.pick', now, set: 1, shared: [16, 17, 18], lockBy: now + 20000, youLocked: false, rivalLocked: false },
      { t: 'set.rivalLocked', now, set: 1 },
      { t: 'set.result', now, set: 1, grid: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], shared: [16, 17, 18], picks: { a: [0, 1], b: [2, 3] }, hands: { a: hand, b: hand }, winner: null, reason: 'dead-heat', best: [0, 1], score: { a: 0, b: 0 } },
      { t: 'match.end', now, winner: 'a', forfeit: false, ranked: true },
      { t: 'match.recorded', now, rating: { before: 1000, after: 1016 }, streak: { before: 0, after: 1 } },
      { t: 'match.unrecorded', now },
      { t: 'match.end', now, winner: 'b', forfeit: true, ranked: false },
      { t: 'pong', now, sent: 5 },
      { t: 'room.joined', now, code: 'KNRT', seat: 'a', rules: DEFAULT_RULES, rival: null, rivalConnected: false, score: { a: 0, b: 0 } },
      { t: 'room.rival', now, rival: { name: 'hazel', look: 1 }, connected: true },
      { t: 'room.rematch', now, by: 'b' },
      { t: 'room.closed', now, reason: 'expired' },
    ];
    expect(match.map((message) => message.t)).toEqual(['match.found', 'queue.empty', 'queue.denied', 'set.countdown', 'set.memorize', 'set.pick', 'set.rivalLocked', 'set.result', 'match.end', 'match.recorded', 'match.unrecorded', 'match.end', 'pong', 'room.joined', 'room.rival', 'room.rematch', 'room.closed']);
    expect(match.every((message) => message.now === now)).toBe(true);
  });
});
