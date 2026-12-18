# Match Server and Friend Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two browsers can play a full match of Squirrel Hoard'em against each other from a room code, with the server dealing, timing and scoring.

**Architecture:** One Cloudflare Durable Object per room. All match logic lives in a pure state machine, `step(state, event, rng)`, which returns the next state and a list of effects (messages to send, the next alarm). The Durable Object is a thin shell: it turns sockets and alarms into events, carries out the effects, and saves the state. The same Worker serves the browser client as static files.

**Tech Stack:** Cloudflare Workers and Durable Objects (WebSocket hibernation, alarms, SQLite storage), Wrangler 4, `@hoardem/engine`, Vitest 5, esbuild for the client's copy of the engine.

**Spec:** "Blind poker web game design", https://claude.ai/artifact/PRCBZKtQWgetnciRqacQSq, sections "Friend rooms" and "System design". The rules it pins are copied below.

## Global Constraints

- The server deals, times and scores. A browser only sends `pick.lock`, `rematch` and `ping`.
- Shared cards are never sent before the grid is hidden. A rival's picks are never sent before the set result. The grid is never sent again after it is hidden, until the result.
- Every server message carries `now` (server clock, epoch ms) and deadlines on that clock.
- A room code is 4 letters from `BCDFGHJKLMNPQRSTVWXZ` (no vowels, so no words; no look-alikes). The code is the Durable Object's name.
- A room has two seats. A third player is refused. An unused or idle room closes after 10 minutes.
- The host picks the memorize window: 5, 10 or 20 seconds. Other timers come from `DEFAULT_RULES`.
- Friend matches carry no rating or streak change.
- A missed lock deadline fills missing picks at random. A player absent for a whole set forfeits the match.
- The state machine never reads the clock or a random generator of its own; `now` and `rng` are passed in.
- Player identity in this phase is a random id the browser keeps. Accounts arrive in phase 3.

## Review Focus

1. A lock for the wrong set, in the wrong phase, or sent twice changes nothing (Task 3).
2. A player who reconnects mid-set gets the current phase only, never the hidden grid or the rival's picks (Task 3).
3. A second tab with the same player id takes over the seat instead of taking the rival's (Task 3, Task 4).
4. A dead heat replays the same set number and leaves the score alone (Task 3).
5. Junk in the join request (missing id, a 500-character name, a made-up code) is refused without reaching the state machine (Task 2, Task 4).

## File Structure

```
packages/engine/src/protocol.ts   room messages, `rematch`
apps/match/
  package.json, tsconfig.json, wrangler.jsonc
  src/codes.ts      make and check room codes
  src/room.ts       the room state machine: createRoom, step
  src/index.ts      Worker routes and the MatchRoom Durable Object
  test/*.test.ts    codes and room tests (plain Vitest, no Cloudflare runtime)
  e2e/friend-room.mjs   two socket clients play a match against `wrangler dev`
  public/           the browser client: index.html, app.js, engine.js (built)
```

---

### Task 1: Room messages in the engine

**Files:** Modify `packages/engine/src/protocol.ts`; Test `packages/engine/test/protocol.test.ts`

**Interfaces (produces):**
- `ClientMessage` gains `{ t: 'rematch' }`.
- `RivalCard.rating` and `RivalCard.streak` become optional.
- `ServerMessage` gains `room.joined { code: string; seat: Seat; rules: Rules; rival: RivalCard | null; rivalConnected: boolean; score: MatchScore }`, `room.rival { rival: RivalCard | null; connected: boolean }`, `room.rematch { by: Seat }`, `room.closed { reason: 'full' | 'expired' | 'replaced' }`.
- `set.pick` gains `youLocked: boolean; rivalLocked: boolean`. `match.end` gains `forfeit: boolean`; its `rating` and `streak` become optional.

- [ ] Write failing tests: `'{"t":"rematch"}'` parses to `{ t: 'rematch' }`; the typed sample list includes one of each new server message.
- [ ] Run `npm test`. Expected: FAIL. Implement. Run `npm test` and `npm run typecheck`. Expected: pass. Commit `add room messages`.

### Task 2: Room codes

**Files:** Create `apps/match/package.json`, `apps/match/tsconfig.json`, `apps/match/src/codes.ts`; Test `apps/match/test/codes.test.ts`

**Interfaces (produces):** `CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'`; `CODE_LENGTH = 4`; `makeCode(rng: Rng): string`; `normalizeCode(text: unknown): string | null` (trims, upper-cases, returns the code or `null`).

- [ ] Write failing tests: `makeCode` gives 4 letters from the alphabet for 500 seeds and reaches every letter; `normalizeCode(' knrt ')` is `'KNRT'`; `null` for `'KNR'`, `'KNRTT'`, `'KNAT'`, `'KN1T'`, `42`, `null`.
- [ ] Run, FAIL, implement, run `npm test` and `npm run typecheck`, pass. Commit `add room codes`.

### Task 3: The room state machine

**Files:** Create `apps/match/src/room.ts`; Test `apps/match/test/room.test.ts`

**Interfaces (produces):**
- `interface PlayerInfo { pid: string; name: string; look: number }`
- `type RoomPhase = 'waiting' | 'countdown' | 'memorize' | 'pick' | 'reveal' | 'over' | 'closed'`
- `interface RoomState` (plain JSON: code, rules, phase, deadlines, seats, score, set, deal, locks, last result, winner, rematch flags, expiry)
- `type RoomEvent = { type: 'join'; player: PlayerInfo; now } | { type: 'leave'; pid; now } | { type: 'message'; pid; message: ClientMessage; now } | { type: 'alarm'; now }`
- `type RoomEffect = { type: 'send'; seat: Seat; message: ServerMessage } | { type: 'reject'; pid: string; message: ServerMessage } | { type: 'alarm'; at: number | null }`
- `ROOM_IDLE_MS = 600000`; `MEMORIZE_CHOICES = [5000, 10000, 20000]`
- `createRoom(code: string, memorizeMs: number, now: number): RoomState` (an unlisted `memorizeMs` falls back to 20000)
- `step(state: RoomState, event: RoomEvent, rng: Rng): { state: RoomState; effects: RoomEffect[] }` (never mutates `state`; always ends with one `alarm` effect)

- [ ] Write failing tests, one behaviour each: first join seats `a` and waits; second join starts the countdown; third is rejected `full`; countdown to memorize sends the same 16 cards to both and no shared cards; memorize to pick sends 3 shared cards; a lock tells only the rival, with no tiles; both locks end the pick phase at once; a lock for the wrong set, wrong phase or a second time is ignored; the deadline fills missing picks; a dead heat replays the same set number; equal hands go to the faster lock; first to two sets sends `match.end`; reconnect during memorize gets the grid; reconnect during pick gets `set.pick` with `youLocked` and never the grid; the rival hears about a leave and a return; absent for a whole set forfeits; away briefly does not; both `rematch` messages restart at nil all; an idle room closes with `expired`; `ping` gets `pong`; the input state is never mutated.
- [ ] Run, FAIL, implement, run `npm test` and `npm run typecheck`, pass. Commit `add the room state machine`.

### Task 4: Worker, Durable Object and an end-to-end match

**Files:** Create `apps/match/wrangler.jsonc`, `apps/match/src/index.ts`, `apps/match/e2e/friend-room.mjs`; Modify root `package.json` (typecheck both projects)

**Interfaces (consumes):** `createRoom`, `step`, `RoomState`, `RoomEffect` (Task 3); `makeCode`, `normalizeCode` (Task 2); `parseClientMessage`, `cryptoRng` (engine).

**Routes:** `POST /api/rooms` with `{ memorizeMs }` returns `{ code }`. `GET /api/rooms/:code/ws?pid=&name=&look=` upgrades to a socket (404 for an unknown room, 400 for a bad id or name). Everything else is a static file, and `/r/:code` serves the client.

- [ ] Implement the shell: load state from storage, apply `step`, save, carry out effects, close and wipe a `closed` room. `TIME_SCALE` (a Wrangler var, default 1) shortens every timer for tests.
- [ ] Write `e2e/friend-room.mjs`: create a room, connect two sockets, drop and reconnect one mid-match, play to `match.end`, and check both sides agree on the winner and that no message broke a secrecy rule.
- [ ] Run `wrangler dev --var TIME_SCALE:0.02` and `node e2e/friend-room.mjs`. Expected: `friend room e2e passed`. Run `npm test` and `npm run typecheck`. Commit `add the match Worker and friend rooms`.

### Task 5: The browser client

**Files:** Create `apps/match/public/index.html`, `apps/match/public/app.js`; Modify `apps/match/package.json` (build the client's `engine.js` with esbuild), `.gitignore`, both READMEs

- [ ] Port the prototype's screens. Home offers Play a friend (pick 5, 10 or 20 seconds), Join with a code, and Practice against the House (runs in the browser with the engine). Add the room screen: code, link, copy button. Drive the match screens from server messages. Add Rematch.
- [ ] Check in two real browser windows against `wrangler dev`: create, join by code, play to the result, rematch. Commit `add the browser client`.

---

## Closing check

- [ ] `npm test` passes; `npm run typecheck` prints no errors.
- [ ] `grep -n "Math.random\|Date.now" apps/match/src/room.ts apps/match/src/codes.ts` prints nothing.
- [ ] The end-to-end script passes against a fresh `wrangler dev`.
