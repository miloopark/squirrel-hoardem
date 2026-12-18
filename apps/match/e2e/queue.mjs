// Two socket clients meet through the queue and play a ladder match; a lone client is
// handed to the House; nobody is ever paired with themselves or after leaving.
//
//   npm run dev -- --var TIME_SCALE:0.1      (in apps/match, in another terminal)
//   node e2e/queue.mjs [http://127.0.0.1:8787]
import assert from 'node:assert/strict';
import { client, handshake, sleep } from './lib.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const who = (pid) => `pid=${pid}&name=${pid.slice(0, 3)}&look=1`;
/** Opens a queue socket and asks to join as soon as it is open, as the browser does. */
const queue = (pid) => {
  const c = client(base, `/api/queue/ws?${who(pid)}`);
  c.opened.then(() => c.say({ t: 'queue.join' }));
  return c;
};
const match = (id, pid) => client(base, `/api/matches/${id}/ws?${who(pid)}`);
const types = (c) => c.all.map((message) => message.t);
/** True once the server has started closing this socket. (Under local dev the close never completes for a Node client, so the scripts do not wait for it.) */
const letGo = async (c) => {
  for (let i = 0; i < 40 && c.ws.readyState === WebSocket.OPEN; i++) await sleep(50);
  return c.ws.readyState !== WebSocket.OPEN;
};

// Bad requests are turned away with their own status.
assert.equal((await handshake(base, '/api/queue/ws?pid=x&name=a')).status, 400);
assert.equal((await handshake(base, `/api/matches/not-a-match/ws?${who('zed-0000-0000')}`)).status, 404);
assert.equal((await handshake(base, `/api/matches/0b6f1c1e-7c1d-4f0a-9d53-3f8f2a6f5e10/ws?${who('zed-0000-0000')}`)).status, 404);
assert.equal((await handshake(base, `/api/queue/ws?${who('zed-0000-0000')}`, 'https://evil.example')).status, 403);

// Opening the socket is not joining: a player who never asks to join is never paired.
const idle = client(base, `/api/queue/ws?${who('idl-0000-0000')}`);
await idle.opened;

// Two players are paired, in order of arrival, and the queue lets both go.
const annQ = queue('ann-0000-0000');
await annQ.opened;
const bobQ = queue('bob-0000-0000');
const [foundA, foundB] = [await annQ.until('match.found'), await bobQ.until('match.found')];
assert.match(foundA.matchId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
assert.equal(foundA.matchId, foundB.matchId);
assert.deepEqual([foundA.seat, foundB.seat], ['a', 'b']);
assert.deepEqual([foundA.rival.name, foundB.rival.name], ['bob', 'ann']);
assert.deepEqual([foundA.ranked, foundB.ranked], [false, false]);
assert.deepEqual(types(idle), []);
idle.ws.close();
assert.ok((await letGo(annQ)) && (await letGo(bobQ)), 'the queue kept a paired player connected');
const id = foundA.matchId;

// A stranger who learns the match id still cannot sit down.
const eve = match(id, 'eve-0000-0000');
assert.equal((await eve.until('room.closed')).reason, 'full');

// The two play the match out on the server.
const ann = match(id, 'ann-0000-0000');
const bob = match(id, 'bob-0000-0000');
assert.deepEqual((({ seat, rival }) => ({ seat, rival: rival.name }))(await ann.until('room.joined')), { seat: 'a', rival: 'bob' });
assert.equal((await bob.until('room.joined')).seat, 'b');
let sets = 0;
let end;
while (!end) {
  await Promise.all([ann.until('set.memorize'), bob.until('set.memorize')]);
  const [pick] = await Promise.all([ann.until('set.pick'), bob.until('set.pick')]);
  ann.say({ t: 'pick.lock', set: pick.set, tiles: [0, 1] });
  bob.say({ t: 'pick.lock', set: pick.set, tiles: [2, 3] });
  const [result] = await Promise.all([ann.until('set.result'), bob.until('set.result')]);
  sets += 1;
  assert.ok(sets <= 12, 'match did not end');
  if (result.score.a === 2 || result.score.b === 2) end = await ann.until('match.end');
}
assert.equal((await bob.until('match.end')).winner, end.winner);

// There is no rematch on the ladder.
const before = ann.all.length + bob.all.length;
ann.say({ t: 'rematch' });
bob.say({ t: 'rematch' });
await sleep(1000);
assert.equal(ann.all.length + bob.all.length, before, `a rematch produced ${types(ann).slice(-2)} / ${types(bob).slice(-2)}`);
ann.ws.close();
bob.ws.close();

// Alone in the queue: told it is empty, once, and let go.
const cat = queue('cat-0000-0000');
await cat.until('queue.empty', 5000);
assert.ok(await letGo(cat), 'the queue kept a lone player connected');
assert.deepEqual(types(cat), ['queue.empty']);

// The same player in two tabs is one player: the older tab is dropped, and they are not paired with themselves.
const dan1 = queue('dan-0000-0000');
await dan1.opened;
const dan2 = queue('dan-0000-0000');
assert.equal((await dan1.until('room.closed')).reason, 'replaced');
await dan2.until('queue.empty', 5000);
assert.ok(![...types(dan1), ...types(dan2)].includes('match.found'), 'a player was paired with themselves');

// A player who leaves is not paired with the next arrival.
const eli = queue('eli-0000-0000');
await eli.opened;
eli.say({ t: 'queue.leave' });
assert.ok(await letGo(eli), 'the queue kept a player who left');
const fay = queue('fay-0000-0000');
await fay.until('queue.empty', 5000);
assert.deepEqual(types(eli), []);

console.log(`queue e2e passed: match ${id}, ${sets} sets, seat ${end.winner} won`);
process.exit(0);
