# Find a Rival (Queue) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Find a rival button that pairs two waiting players into a server-run match, or hands a lone player to the House.

**Architecture:** A pure lobby state machine pairs players; a Lobby Durable Object runs it and creates a MatchRoom with both players pre-seated. The client reaches the match over the same socket protocol friend rooms use.

**Tech Stack:** TypeScript, Vitest, Wrangler (Durable Objects), esbuild, playwright-core.

**Spec:** `docs/superpowers/specs/2026-12-17-ladder-design.md` (Part 1)

## Global Constraints

- `HOUSE_AFTER_MS = 8000`, `LADDER_JOIN_MS = 15000`, `LADDER_DONE_MS = 60000`, `LADDER_MEMORIZE_MS = 20000`. `TIME_SCALE` multiplies the first two as it does the room's timers.
- `lobby.ts`, `room.ts`, `codes.ts`, `origins.ts` never call `Date.now` or `Math.random`.
- A match id is a lower-case UUID. A friend code stays four consonants. The two never share a route.
- Friend rooms behave exactly as before; every existing test keeps passing unchanged, apart from `match.found` losing `house`.
- No server message may reveal the grid after it is hidden, or a rival's picks before the result (unchanged from phase 2).

## Review Focus

- The same player (same `pid`) in two tabs is never paired with themselves. Test in Task 1.
- A player who leaves the queue is never paired afterwards. Test in Task 1.
- A stranger with a ladder match's id cannot take a seat. Test in Task 2.
- A player whose rival never arrives is not left waiting: the room closes at `joinMs`. Test in Task 2.
- A `rematch` message in a ladder room does nothing. Test in Task 2.

---

### Task 1: The lobby

**Files:** Create `apps/match/src/lobby.ts`; Test `apps/match/test/lobby.test.ts`

**Interfaces:**
- Consumes: `PlayerInfo` from `room.ts`
- Produces: `interface Waiting extends PlayerInfo { since: number }`; `interface LobbyState { waiting: Waiting[] }`; `newLobby(): LobbyState`; `type LobbyEvent = { type: 'join'; player: PlayerInfo; now: number } | { type: 'leave'; pid: string; now: number } | { type: 'alarm'; now: number }`; `type LobbyEffect = { type: 'pair'; a: PlayerInfo; b: PlayerInfo } | { type: 'empty'; pid: string } | { type: 'alarm'; at: number | null }`; `stepLobby(input: LobbyState, event: LobbyEvent, houseAfterMs: number): { state: LobbyState; effects: LobbyEffect[] }`; `HOUSE_AFTER_MS`

- [ ] Write `lobby.test.ts`: a lone join waits and sets the alarm for `now + houseAfterMs`; a second join pairs with the first (`a` is the one who waited) and empties the list; three joins pair the first two and leave the third waiting with its own alarm; the same pid joining twice stays one entry with its first `since` and takes the newer name and look; a pid is never paired with itself; a leave removes the player and a later join waits; an alarm before the deadline changes nothing; an alarm at the deadline emits `empty` for that player and removes them; every step ends with exactly one `alarm` effect (null when nobody waits); the input state is never changed (deep-frozen).
- [ ] Run `npx vitest run apps/match/test/lobby.test.ts`. Expected: FAIL, cannot find `../src/lobby`.
- [ ] Implement `lobby.ts`.
- [ ] Run again. Expected: PASS. Commit `add the lobby`.

### Task 2: Ladder rooms

**Files:** Modify `apps/match/src/room.ts`, `packages/engine/src/protocol.ts`, `packages/engine/test/protocol.test.ts`; Test `apps/match/test/room.test.ts`

**Interfaces:**
- Produces: `createRoom(code: string, memorizeMs: number, now: number, ladder?: { a: PlayerInfo; b: PlayerInfo; joinMs: number }): RoomState`; `RoomState.mode: 'friend' | 'ladder'`; `LADDER_JOIN_MS`, `LADDER_DONE_MS`, `LADDER_MEMORIZE_MS`; `ServerMessage` gains `{ t: 'queue.empty' }` and `match.found` becomes `{ t: 'match.found'; matchId: string; seat: Seat; rival: RivalCard }`

- [ ] Add to `room.test.ts` a `ladder room` group: created with both seats filled and nobody connected, `mode` is `ladder`, and it expires at `now + joinMs`; the first seated player joining gets `room.joined` with the rival's card and `rivalConnected: false`, and the deadline does not move; the second joining starts set 1; a third pid is rejected `full` even before anyone has joined; if only one has joined by the deadline the alarm closes the room with `room.closed expired`; a full match plays to `match.end` as in a friend room; `rematch` from both seats after the end starts nothing; after the end the room expires at `now + LADDER_DONE_MS`. Add one test that a room made without `ladder` has `mode: 'friend'`.
- [ ] Run `npx vitest run apps/match/test/room.test.ts`. Expected: FAIL on the new group only.
- [ ] Implement in `room.ts`. Update the protocol types and the protocol test that mentions `house`.
- [ ] Run `npm test`. Expected: PASS. `npm run typecheck`. Expected: no errors. Commit `add ladder rooms`.

### Task 3: The Worker runs the queue

**Files:** Create `apps/match/src/lobby-object.ts`, `apps/match/src/player.ts`, `apps/match/e2e/queue.mjs`; Modify `apps/match/src/index.ts`, `apps/match/wrangler.jsonc`, `apps/match/package.json`

**Interfaces:**
- Consumes: `stepLobby`, `newLobby` (Task 1); `createRoom` with `ladder` (Task 2)
- Produces: routes `GET /api/queue/ws?pid=&name=&look=` and `GET /api/matches/:id/ws?pid=&name=&look=`; `readPlayer(url: URL): PlayerInfo | null` in `player.ts`; Durable Object class `Lobby` bound as `LOBBY`; script `e2e:queue`

- [ ] Write `e2e/queue.mjs`: two socket clients join the queue and each gets `match.found` with the same `matchId`, different seats and the other's name; both join `/api/matches/:id/ws` and play to `match.end`; a third pid's handshake on that match is refused; `rematch` from both produces no `set.countdown` within one second; a lone client gets `queue.empty` and nothing else; the same pid on two sockets is not paired with itself (the older socket gets `room.closed replaced`); a client that sends `queue.leave` is not paired with the next arrival; a malformed match id returns 404. Prints `queue e2e passed`.
- [ ] Run it against `wrangler dev --var TIME_SCALE:0.1`. Expected: FAIL at the first queue socket (404).
- [ ] Move `readPlayer` to `player.ts`. Write the `Lobby` object (sockets, storage, alarm, makes the room, sends `match.found` then closes both queue sockets). Add the routes, the `LOBBY` binding and migration `v2` with `new_sqlite_classes: ["Lobby"]`. `/init` accepts `ladder` and scales `joinMs`.
- [ ] Run `queue.mjs` and `friend-room.mjs` on a fresh server. Expected: both pass. `npm run typecheck`: no errors. Commit `run the queue on the worker`.

### Task 4: The screens

**Files:** Modify `apps/match/public/index.html`, `apps/match/public/app.js`, `apps/match/e2e/browser.mjs`, `vercel.json`, both READMEs

- [ ] Extend `browser.mjs`: two windows press Find a rival, both reach the table with each other's name showing, play to the end screen, and the end screen offers Find another rival and no Rematch; a lone window pressing Find a rival ends up at a table against `the House`; Cancel on the search screen returns home. The existing friend-room steps stay.
- [ ] Run it against `wrangler dev --var TIME_SCALE:0.5`. Expected: FAIL, no Find a rival button.
- [ ] Home: Find a rival (main), Create a room, Join, Practice. Search screen talks to the queue; rival found shows both squirrels for about two seconds; ladder match at `/m/:id`; `queue.empty` starts a House match with a line saying it is practice; a closed ladder room before the match starts goes back to the queue. Add the `/m/:id` rewrite to `vercel.json`.
- [ ] Run `browser.mjs` on both setups (one address; split with `npm run site`). Expected: pass. Update READMEs. Commit `add find a rival to the screens`.

---

## Closing check

- [ ] `npm test` passes; `npm run typecheck` prints no errors.
- [ ] `grep -n "Math.random\|Date.now" apps/match/src/room.ts apps/match/src/codes.ts apps/match/src/origins.ts apps/match/src/lobby.ts` prints nothing.
- [ ] `friend-room.mjs` and `queue.mjs` pass against a fresh `wrangler dev --var TIME_SCALE:0.1`.
