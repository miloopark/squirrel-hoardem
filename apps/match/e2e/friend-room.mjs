// Plays one friend-room match between two socket clients against a running server,
// including a dropped connection, a refused third player and a rematch.
//
//   npx wrangler dev --var TIME_SCALE:0.1      (in apps/match, in another terminal)
//   node e2e/friend-room.mjs [http://127.0.0.1:8787]
import assert from 'node:assert/strict';
import http from 'node:http';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const wsBase = base.replace(/^http/, 'ws');

/** One plain HTTP request with full control of its headers, which fetch and WebSocket do not give. */
function raw(method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(base + path, { method, headers }, (response) => {
      response.resume();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    request.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    request.on('error', reject);
    request.end(body);
  });
}
/** The opening request of a socket, optionally claiming to come from a page at `origin`. */
const handshake = (path, origin) =>
  raw('GET', path, { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'c3F1aXJyZWwtaG9hcmRlbQ==', ...(origin ? { Origin: origin } : {}) });

/** A socket client with an inbox it can wait on. */
function connect(code, pid) {
  const ws = new WebSocket(`${wsBase}/api/rooms/${code}/ws?pid=${pid}&name=${pid.slice(0, 3)}&look=1`);
  const inbox = [];
  const all = [];
  let wake = () => {};
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    inbox.push(message);
    all.push(message);
    wake();
  });
  const closed = new Promise((resolve) => ws.addEventListener('close', resolve));
  ws.addEventListener('error', () => {});
  /** Resolves with the next message of type t, discarding older ones. */
  async function until(t, ms = 10000) {
    const deadline = Date.now() + ms;
    for (;;) {
      const at = inbox.findIndex((message) => message.t === t);
      if (at >= 0) return inbox.splice(0, at + 1).at(-1);
      if (Date.now() > deadline) throw new Error(`${pid} waited ${ms} ms for ${t}; got ${all.map((m) => m.t).join(', ')}`);
      await new Promise((resolve) => {
        wake = resolve;
        setTimeout(resolve, 50);
      });
    }
  }
  return { ws, all, until, closed, say: (message) => ws.send(JSON.stringify(message)) };
}

const made = await fetch(`${base}/api/rooms`, { method: 'POST', body: JSON.stringify({ memorizeMs: 5000 }) });
assert.equal(made.status, 200);
const { code } = await made.json();
assert.match(code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);

/** True if the server turns the connection away before it opens. */
function refused(path) {
  return new Promise((resolve) => {
    const ws = new WebSocket(wsBase + path);
    ws.addEventListener('open', () => resolve(false));
    ws.addEventListener('error', () => resolve(true));
  });
}
// a made-up code and a malformed player are refused before any room is touched
assert.equal(await refused('/api/rooms/AEIO/ws?pid=zed-0000-0000&name=zed&look=1'), true);
assert.equal(await refused(`/api/rooms/${code}/ws?pid=x&name=a`), true);
assert.equal(await refused(`/api/rooms/${code}/ws?pid=zed-0000-0000&name=${'z'.repeat(500)}&look=1`), true);

// each refusal has its own status
assert.equal((await handshake('/api/rooms/AEIO/ws?pid=zed-0000-0000&name=zed&look=1')).status, 404);
assert.equal((await handshake(`/api/rooms/${code}/ws?pid=x&name=a`)).status, 400);

// other websites' pages are kept out; the site itself is let in
const SITE = 'https://squirrelhoardem.com';
const stranger = await raw('POST', '/api/rooms', { Origin: 'https://evil.example' }, '{}');
assert.equal(stranger.status, 403);
assert.equal(stranger.headers['access-control-allow-origin'], undefined);
const fromSite = await raw('POST', '/api/rooms', { Origin: SITE }, JSON.stringify({ memorizeMs: 5000 }));
assert.equal(fromSite.status, 200);
assert.equal(fromSite.headers['access-control-allow-origin'], SITE);
assert.match(fromSite.headers.vary ?? '', /origin/i);
const preflight = await raw('OPTIONS', '/api/rooms', { Origin: SITE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' });
assert.equal(preflight.status, 204);
assert.equal(preflight.headers['access-control-allow-origin'], SITE);
assert.match(preflight.headers['access-control-allow-methods'] ?? '', /POST/);
assert.equal((await handshake(`/api/rooms/${code}/ws?pid=eve-0000-0000&name=eve&look=1`, 'https://evil.example')).status, 403);
assert.equal((await handshake(`/api/rooms/${code}/ws?pid=eve-0000-0000&name=eve&look=1`, 'https://squirrelhoardem.com.evil.example')).status, 403);

const ann = connect(code, 'ann-0000-0000');
assert.deepEqual((({ seat, rival, code: c }) => ({ seat, rival, c }))(await ann.until('room.joined')), { seat: 'a', rival: null, c: code });

let bob = connect(code, 'bob-0000-0000');
assert.equal((await bob.until('room.joined')).seat, 'b');
assert.equal((await ann.until('room.rival')).connected, true);

let sets = 0;
let dropped = false;
let end;
while (!end) {
  const [gridA, gridB] = [await ann.until('set.memorize'), await bob.until('set.memorize')];
  assert.deepEqual(gridA.grid, gridB.grid);
  assert.equal(gridA.grid.length, 16);
  assert.ok(!('shared' in gridA), 'shared cards must not arrive with the grid');

  const pickA = await ann.until('set.pick');
  await bob.until('set.pick');
  assert.equal(pickA.shared.length, 3);
  assert.ok(!('grid' in pickA), 'the grid must not be sent again once hidden');

  if (!dropped) {
    // bob loses his connection mid-pick and comes back
    dropped = true;
    bob.ws.close();
    assert.equal((await ann.until('room.rival')).connected, false);
    bob = connect(code, 'bob-0000-0000');
    assert.equal((await bob.until('room.joined')).seat, 'b');
    const again = await bob.until('set.pick');
    assert.equal(again.youLocked, false);
    assert.ok(!bob.all.some((message) => 'grid' in message), 'a returning player must not get the hidden grid');
    assert.equal((await ann.until('room.rival')).connected, true);
  }

  ann.say({ t: 'pick.lock', set: pickA.set, tiles: [0, 1] });
  const told = await bob.until('set.rivalLocked');
  assert.deepEqual(Object.keys(told).sort(), ['now', 'set', 't']);
  bob.say({ t: 'pick.lock', set: pickA.set, tiles: [2, 3] });

  const [resultA, resultB] = [await ann.until('set.result'), await bob.until('set.result')];
  assert.deepEqual({ ...resultA, now: 0 }, { ...resultB, now: 0 });
  assert.deepEqual(resultA.picks, { a: [0, 1], b: [2, 3] });
  sets += 1;
  assert.ok(sets <= 8, 'the match should be over by now');
  if (resultA.score.a === 2 || resultA.score.b === 2) end = await ann.until('match.end');
}
const endB = await bob.until('match.end');
assert.equal(end.winner, endB.winner);
assert.equal(end.forfeit, false);
assert.ok(!('rating' in end), 'friend matches carry no rating');

// a third player is turned away
const cat = connect(code, 'cat-0000-0000');
assert.equal((await cat.until('room.closed')).reason, 'full');
await cat.closed;

// both ask for a rematch and a new match starts at set 1
ann.say({ t: 'rematch' });
assert.equal((await bob.until('room.rematch')).by, 'a');
bob.say({ t: 'rematch' });
assert.equal((await ann.until('set.countdown')).set, 1);

ann.ws.close();
bob.ws.close();
console.log(`friend room e2e passed: room ${code}, ${sets} sets, seat ${end.winner} won`);
