import { describe, expect, it } from 'vitest';
import { evaluateHand } from '../src/hand';
import { MAX_CLIENT_MESSAGE_LENGTH, type ServerMessage, parseClientMessage } from '../src/protocol';
import { DEFAULT_RULES } from '../src/rules';

describe('parseClientMessage', () => {
  it('reads a request to join the queue', () => {
    expect(parseClientMessage('{"t":"queue.join"}')).toEqual({ t: 'queue.join' });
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

  it('returns null for a message over 1,024 characters', () => {
    expect(MAX_CLIENT_MESSAGE_LENGTH).toBe(1024);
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
      { t: 'match.found', now, matchId: 'm1', seat: 'a', rival: { name: 'maple_knight', look: 2, rating: 1012, streak: 3 } },
      { t: 'queue.empty', now },
      { t: 'set.countdown', now, set: 1, startsAt: now + 3000 },
      { t: 'set.memorize', now, set: 1, grid: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], hideAt: now + 20000 },
      { t: 'set.pick', now, set: 1, shared: [16, 17, 18], lockBy: now + 20000, youLocked: false, rivalLocked: false },
      { t: 'set.rivalLocked', now, set: 1 },
      { t: 'set.result', now, set: 1, grid: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], shared: [16, 17, 18], picks: { a: [0, 1], b: [2, 3] }, hands: { a: hand, b: hand }, winner: null, reason: 'dead-heat', best: [0, 1], score: { a: 0, b: 0 } },
      { t: 'match.end', now, winner: 'a', forfeit: false, rating: { before: 1000, after: 1012 }, streak: { before: 0, after: 1 } },
      { t: 'match.end', now, winner: 'b', forfeit: true },
      { t: 'pong', now, sent: 5 },
      { t: 'room.joined', now, code: 'KNRT', seat: 'a', rules: DEFAULT_RULES, rival: null, rivalConnected: false, score: { a: 0, b: 0 } },
      { t: 'room.rival', now, rival: { name: 'hazel', look: 1 }, connected: true },
      { t: 'room.rematch', now, by: 'b' },
      { t: 'room.closed', now, reason: 'expired' },
    ];
    expect(match.map((message) => message.t)).toEqual(['match.found', 'queue.empty', 'set.countdown', 'set.memorize', 'set.pick', 'set.rivalLocked', 'set.result', 'match.end', 'match.end', 'pong', 'room.joined', 'room.rival', 'room.rematch', 'room.closed']);
    expect(match.every((message) => message.now === now)).toBe(true);
  });
});
