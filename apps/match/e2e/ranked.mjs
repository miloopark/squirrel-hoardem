// Signed-in players meet through the queue, play a ranked match, and the result
// reaches the database: ratings move, streaks count, the leaderboard lists them.
// Runs against the Worker and the local Supabase stand-in:
//
//   node ../../supabase/test/local-supabase.mjs                                 (one terminal)
//   npm run dev -- --var TIME_SCALE:0.1 --var SUPABASE_URL:http://127.0.0.1:54321 \
//     --var SUPABASE_PUBLISHABLE_KEY:sb_publishable_local --var SUPABASE_SECRET_KEY:sb_secret_local   (another)
//   node e2e/ranked.mjs [http://127.0.0.1:8787]
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LOCAL_PUBLISHABLE_KEY, LOCAL_SECRET_KEY, LOCAL_SUPABASE_URL, localToken } from '../../../supabase/test/local-keys.mjs';
import { client, sleep } from './lib.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const who = (pid) => `pid=${pid}&name=${pid.slice(0, 3)}&look=1`;
const types = (c) => c.all.map((message) => message.t);
const SQUIRREL = /^[a-z_]+(_\d+)?$/;

/** Opens a queue socket and joins: signed in as `uid` if given, as a guest if not, or with exactly `token`. */
function queue(pid, { uid, token } = {}) {
  const c = client(base, `/api/queue/ws?${who(pid)}`);
  c.opened.then(() => c.say({ t: 'queue.join', ...(token !== undefined ? { token } : uid ? { token: localToken(uid) } : {}) }));
  return c;
}
const match = (id, pid) => client(base, `/api/matches/${id}/ws?${who(pid)}`);

/** Calls a database function on the stand-in the way a browser (publishable key) or anything else would. */
async function database(fn, args, headers = { apikey: LOCAL_PUBLISHABLE_KEY }) {
  const response = await fetch(`${LOCAL_SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(args) });
  return { status: response.status, body: await response.json() };
}
const leaderboard = async (kind) => (await database('leaderboard', { p_kind: kind, p_limit: 10 })).body;

/** Both join their match and seat a wins it two sets to none. Returns each player's messages after the end. */
async function play(id, pidA, pidB) {
  const [a, b] = [match(id, pidA), match(id, pidB)];
  await Promise.all([a.until('room.joined'), b.until('room.joined')]);
  for (;;) {
    const [memorize] = await Promise.all([a.until('set.memorize'), b.until('set.memorize')]);
    const [pick] = await Promise.all([a.until('set.pick'), b.until('set.pick')]);
    // seat a digs up the best two tiles there are; seat b digs up nothing useful
    const best = await bestTiles(memorize.grid, pick.shared);
    a.say({ t: 'pick.lock', set: pick.set, tiles: best.best });
    b.say({ t: 'pick.lock', set: pick.set, tiles: best.worst });
    const [result] = await Promise.all([a.until('set.result'), b.until('set.result')]);
    if (result.score.a === 2 || result.score.b === 2) break;
  }
  return { a, b, endA: await a.until('match.end'), endB: await b.until('match.end') };
}
const engine = await import('../public/engine.js');
async function bestTiles(grid, shared) {
  let best = [0, 1];
  let worst = [0, 1];
  for (let i = 0; i < 16; i++)
    for (let j = i + 1; j < 16; j++) {
      const score = engine.scorePick({ grid, shared }, [i, j]).score;
      if (score > engine.scorePick({ grid, shared }, best).score) best = [i, j];
      if (score < engine.scorePick({ grid, shared }, worst).score) worst = [i, j];
    }
  return { best, worst };
}

// Start from an empty database, so the numbers below are exact.
assert.equal((await fetch(`${LOCAL_SUPABASE_URL}/local/reset`, { method: 'POST' })).status, 204);

// The stand-in keeps Supabase's rule about keys, so the Worker is held to it too.
assert.equal((await database('leaderboard', { p_kind: 'rating', p_limit: 5 }, { apikey: LOCAL_PUBLISHABLE_KEY, Authorization: `Bearer ${LOCAL_SECRET_KEY}` })).status, 401);
assert.equal((await database('leaderboard', { p_kind: 'rating', p_limit: 5 }, { apikey: LOCAL_PUBLISHABLE_KEY, Authorization: `Bearer ${LOCAL_PUBLISHABLE_KEY}` })).status, 200);
const FAKE = { p_match_id: randomUUID(), p_player_a: randomUUID(), p_player_b: randomUUID(), p_sets_a: 2, p_sets_b: 0, p_forfeit: false, p_memorize_ms: 20000 };
// a browser, signed in or not, cannot record a match
assert.equal((await database('record_match', { ...FAKE, p_winner: FAKE.p_player_a }, { apikey: LOCAL_PUBLISHABLE_KEY })).status, 401);
assert.equal((await database('record_match', { ...FAKE, p_winner: FAKE.p_player_a }, { apikey: LOCAL_PUBLISHABLE_KEY, Authorization: `Bearer ${localToken(randomUUID())}` })).status, 403);
assert.deepEqual(await leaderboard('rating'), []);

// 1. Two signed-in players: a ranked match.
const [ANN, BOB] = [randomUUID(), randomUUID()];
const annQ = queue('ann-0000-0000', { uid: ANN });
await sleep(300);
assert.deepEqual(types(annQ), [], 'a lone signed-in player should be waiting');
const bobQ = queue('bob-0000-0000', { uid: BOB });
const [fa, fb] = [await annQ.until('match.found'), await bobQ.until('match.found')];
assert.deepEqual([fa.ranked, fb.ranked], [true, true]);
assert.deepEqual([fa.seat, fb.seat], ['a', 'b']);
// each sees the other's saved squirrel name and standing, not the name the browser sent
assert.match(fa.rival.name, SQUIRREL);
assert.notEqual(fa.rival.name, 'bob');
assert.deepEqual([fa.rival.rating, fa.rival.streak, fb.rival.rating, fb.rival.streak], [1000, 0, 1000, 0]);

const first = await play(fa.matchId, 'ann-0000-0000', 'bob-0000-0000');
assert.deepEqual([first.endA.winner, first.endA.ranked, first.endB.ranked], ['a', true, true]);
const [savedA, savedB] = [await first.a.until('match.recorded'), await first.b.until('match.recorded')];
assert.deepEqual([savedA.rating, savedA.streak], [{ before: 1000, after: 1016 }, { before: 0, after: 1 }]);
assert.deepEqual([savedB.rating, savedB.streak], [{ before: 1000, after: 984 }, { before: 0, after: 0 }]);
first.a.ws.close();
first.b.ws.close();

// The database agrees, and the leaderboard lists both, winner first.
const board = await leaderboard('rating');
assert.deepEqual(board.map((row) => [row.rank, row.rating, row.wins, row.matches]), [[1, 1016, 1, 1], [2, 984, 0, 1]]);
assert.equal(board[0].handle, fb.rival.name);
assert.equal((await leaderboard('streak'))[0].best_streak, 1);

// 2. The next time, each is shown the other's new standing before the match.
const annQ2 = queue('ann-0000-0000', { uid: ANN });
await sleep(200);
const bobQ2 = queue('bob-0000-0000', { uid: BOB });
const [fa2, fb2] = [await annQ2.until('match.found'), await bobQ2.until('match.found')];
assert.deepEqual([fb2.rival.rating, fb2.rival.streak, fa2.rival.rating], [1016, 1, 984]);
const second = await play(fa2.matchId, 'ann-0000-0000', 'bob-0000-0000');
assert.deepEqual((await second.a.until('match.recorded')).streak, { before: 1, after: 2 });
second.a.ws.close();
second.b.ws.close();

// 3. A signed-in player and a guest: a casual match, and nothing is saved.
const CAT = randomUUID();
const catQ = queue('cat-0000-0000', { uid: CAT });
await sleep(200);
const danQ = queue('dan-0000-0000');
const [fc, fd] = [await catQ.until('match.found'), await danQ.until('match.found')];
assert.deepEqual([fc.ranked, fd.ranked], [false, false]);
assert.equal(fc.rival.rating, undefined, 'a guest has no rating to show');
const casual = await play(fc.matchId, 'cat-0000-0000', 'dan-0000-0000');
assert.deepEqual([casual.endA.ranked, casual.endB.ranked], [false, false]);
await sleep(1500);
assert.ok(![...types(casual.a), ...types(casual.b)].some((t) => t === 'match.recorded' || t === 'match.unrecorded'), 'a casual match must not be recorded');
assert.equal((await leaderboard('rating')).length, 2);
casual.a.ws.close();
casual.b.ws.close();

// 4. A sign-in Supabase does not accept is refused, not let in as a guest.
for (const [what, token] of [['made up', 'not.a.token'], ['expired', localToken(randomUUID(), -60)], ['an API key', LOCAL_SECRET_KEY], ['misshapen', 'has spaces']]) {
  const refused = queue('eve-0000-0000', { token });
  assert.equal((await refused.until('queue.denied', 5000)).reason, 'signin', what);
  assert.deepEqual(types(refused), ['queue.denied'], what);
}

// 5. One account in two browsers is never paired with itself.
const FAY = randomUUID();
const [phone, laptop] = [queue('fay-phone-0000', { uid: FAY }), queue('fay-laptop-000', { uid: FAY })];
await Promise.all([phone.until('queue.empty', 5000), laptop.until('queue.empty', 5000)]);
assert.ok(![...types(phone), ...types(laptop)].includes('match.found'), 'an account was paired with itself');

console.log(`ranked e2e passed: ${board[0].handle} 1016 beat ${board[1].handle} 984; casual and refused sign-ins left the ladder alone`);
process.exit(0);
