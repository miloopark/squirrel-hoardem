# Sign-in, Recording and Leaderboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player signs in with Google, plays rival matches that move their rating and streak, and sees a leaderboard.

**Architecture:** The browser signs in through supabase-js and hands its session token to the queue in its first message. The lobby asks Supabase who that is and what their standing is. A room made for two signed-in players is ranked; when it ends, the room calls `record_match` with the server's secret key and tells each player what changed. The browser reads the leaderboard straight from Supabase.

**Tech Stack:** TypeScript, Cloudflare Workers, `@supabase/supabase-js` 2.120.1 (browser, bundled with esbuild), PostgreSQL, PGlite, Vitest, playwright-core.

**Spec:** `docs/superpowers/specs/2026-12-17-ladder-design.md` (Part 3)

## Global Constraints

- API keys travel only in the `apikey` header. `Authorization: Bearer` carries a signed-in player's token and nothing else. The secret key is sent with no `Authorization` header.
- The secret key exists only as the Worker secret `SUPABASE_SECRET_KEY`. It is never in the repo, the browser, a URL or a log line.
- A player's token is never put in a URL. It travels in the first socket message.
- A match is ranked only if the lobby verified both players' sign-ins. Nothing a browser sends can make a match ranked or name the player a result is recorded for.
- A ranked result is recorded once (the match id makes it safe to retry) and tried up to 3 times.
- A guest can do everything a guest can do today, with no Supabase call on the path.
- `lobby.ts`, `room.ts`, `codes.ts`, `origins.ts` stay free of `Date.now` and `Math.random`.
- The leaderboard shows squirrel names only. No Google name, email or picture is read, stored or shown anywhere.

## Review Focus

- A token Supabase rejects means the player is refused with `queue.denied`, not quietly treated as a guest. Test in Task 3 and Task 4.
- One account in two browsers is never paired with itself. Test in Task 2.
- A guest paired with a signed-in player plays a casual match and nothing is recorded. Test in Task 4.
- A browser that sends a made-up `uid`, name or `ranked` flag gains nothing. Test in Task 2 (room ignores the joiner's name in ladder rooms) and Task 4.
- If recording fails three times, both players are told the result was not saved and the room still closes normally. Test in Task 2 and Task 3.

---

### Task 1: The profile function returns the player's id

**Files:** Create `supabase/migrations/20261218010000_profile_id.sql`, `supabase/test/baseline.sql`; Modify `supabase/test/harness.ts`, `supabase/test/ladder.test.ts`, `supabase/README.md`

**Interfaces:**
- Produces: `public.ensure_profile(p_name text, p_look integer)` now returns `{ id, handle, look, rating, streak, best_streak, wins, matches }`

- [ ] Add a test: the profile a signed-in player gets back carries their own id. Move the harness's baseline SQL to `baseline.sql` (the local stand-in in Task 4 reads it too).
- [ ] Run `npx vitest run supabase`. Expected: FAIL, `id` is undefined.
- [ ] Write the second migration: `create or replace` the function with `id` added.
- [ ] Run. Expected: PASS. Commit `return the player id with the profile`.

### Task 2: The queue and rooms know who is signed in

**Files:** Modify `packages/engine/src/protocol.ts`, `packages/engine/test/protocol.test.ts`, `apps/match/src/room.ts`, `apps/match/src/lobby.ts`, `apps/match/test/room.test.ts`, `apps/match/test/lobby.test.ts`

**Interfaces:**
- Produces: `PlayerInfo` gains `uid?: string; rating?: number; streak?: number`. `ClientMessage` `{ t: 'queue.join'; token?: string }`; `MAX_CLIENT_MESSAGE_LENGTH = 4096`. `ServerMessage`: `match.found` gains `ranked: boolean`; `match.end` gains `ranked: boolean`; new `{ t: 'match.recorded'; rating: Change; streak: Change }`, `{ t: 'match.unrecorded' }`, `{ t: 'queue.denied'; reason: 'signin' | 'unavailable' }`. `RoomState` gains `ranked: boolean`, `recorded: Record<Seat, Standing> | null`, `recordFailed: boolean`, with `interface Standing { rating: Change; streak: Change }`. `RoomEvent` gains `{ type: 'recorded'; result: Record<Seat, Standing>; now }` and `{ type: 'record-failed'; now }`. `LobbyEffect` `pair` gains `ranked: boolean`.

- [ ] Tests first. Protocol: `queue.join` keeps a well-formed token and drops a malformed one (returns the message without it); a 3,000-character token is accepted. Lobby: two waiting entries with the same `uid` are not paired and both keep waiting; `pair.ranked` is true only when both have a `uid`. Room: a ladder room is `ranked` only when both seats have a `uid`; a joiner's name, look and any `uid` are ignored in a ladder room (the lobby's stay); `match.end` carries `ranked`; a `recorded` event stores the result and sends each seat its own `match.recorded`; `record-failed` sends `match.unrecorded` to both; a player rejoining after the end gets `match.end` and then `match.recorded`; both events are ignored in a friend room.
- [ ] Run `npm test`. Expected: FAIL on the new tests only.
- [ ] Implement. Run `npm test` and `npm run typecheck`. Expected: PASS, no errors. Commit `rank matches between signed-in players`.

### Task 3: The Worker talks to Supabase

**Files:** Create `apps/match/src/supabase.ts`, `apps/match/test/supabase.test.ts`; Modify `apps/match/src/lobby-object.ts`, `apps/match/src/index.ts`, `apps/match/wrangler.jsonc`

**Interfaces:**
- Produces: `fetchProfile(env, token, name, look, fetcher?): Promise<{ ok: true; profile: { uid: string; name: string; look: number; rating: number; streak: number } } | { ok: false; reason: 'signin' | 'unavailable' }>`; `recordMatch(env, match: { matchId: string; a: string; b: string; winner: Seat; score: MatchScore; forfeit: boolean; memorizeMs: number }, fetcher?): Promise<Record<Seat, Standing> | null>`; env vars `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, secret `SUPABASE_SECRET_KEY`

- [ ] Write `supabase.test.ts` with a fake `fetcher`: `fetchProfile` posts to `/rest/v1/rpc/ensure_profile` with the publishable key in `apikey` and the token as the bearer, and maps the answer; 401 and 403 give `signin`; 500, a thrown error, bad JSON and missing settings give `unavailable`. `recordMatch` posts to `/rest/v1/rpc/record_match` with the secret key in `apikey` and no `Authorization` header, sends the eight arguments, maps the answer to `Standing` per seat, returns null on a non-200 answer, and makes no request at all when the secret is missing.
- [ ] Run it. Expected: FAIL, cannot find `../src/supabase`.
- [ ] Implement `supabase.ts`. In the lobby object, a socket joins on its `queue.join` message: with a token, ask Supabase first and refuse with `queue.denied` if that fails. In the room object, when a ranked match ends, record it (3 tries) and feed the outcome back as a `recorded` or `record-failed` event.
- [ ] Run `npm test`, `npm run typecheck`. Expected: PASS. Commit `check sign-ins and record ranked matches`.

### Task 4: Ranked play, end to end, on one machine

**Files:** Create `supabase/test/local-supabase.mjs`, `apps/match/e2e/ranked.mjs`; Modify `apps/match/e2e/queue.mjs`, `apps/match/e2e/lib.mjs`, `apps/match/package.json`

- [ ] Write `local-supabase.mjs`: an HTTP server on port 54321 backed by PGlite with the real migrations. `POST /rest/v1/rpc/:fn` runs the function as `service_role` when `apikey` is the test secret, as `authenticated` when a test token is the bearer, otherwise as `anon`; an API key used as a bearer is refused with 401, as Supabase does. Test tokens name their user. Answers carry open CORS headers.
- [ ] Write `ranked.mjs`: two signed-in socket clients are paired, `match.found` says `ranked: true` and shows the rival's rating, they play, and each gets `match.recorded` (winner 1000 to 1016 and streak 0 to 1, loser to 984); the leaderboard then lists both; a signed-in player and a guest get `ranked: false` and no `match.recorded`; a bad token gets `queue.denied` with `signin`; one account on two sockets is not paired with itself. Update `queue.mjs`: clients now send `queue.join` after opening.
- [ ] Run `ranked.mjs` against the Worker and the stand-in. Expected: PASS. Run `queue.mjs` and `friend-room.mjs`. Expected: PASS. Commit `test ranked play end to end`.

### Task 5: The screens

**Files:** Create `apps/match/public/account.js`, `apps/match/public/keys.js`, `apps/match/client/supabase-entry.js`; Modify `apps/match/public/index.html`, `apps/match/public/app.js`, `apps/match/e2e/browser.mjs`, `apps/match/package.json`, `.gitignore`

- [ ] Extend `browser.mjs`, with both windows signed in through a seeded session against the stand-in: home shows each player's rating; Find a rival shows the rival's rating and says the match is ranked; the end screen shows the rating change and the new streak; the leaderboard screen lists both players with the winner first; a signed-out window sees Sign in with Google and can still open the leaderboard.
- [ ] Run it. Expected: FAIL, no account strip.
- [ ] Bundle supabase-js to `public/supabase.js`. `account.js` wraps sign-in, sign-out, the session token, the profile and the leaderboard. Home gets the account strip and a Leaderboard button; the queue sends the token; rival found and the end screen show standing; add the leaderboard screen.
- [ ] Run `browser.mjs`. Expected: PASS. Update READMEs with the secret-key and SQL steps. Commit `add sign-in and the leaderboard to the screens`.

---

## Closing check

- [ ] `npm test` passes; `npm run typecheck` prints no errors.
- [ ] `grep -rn "sb_secret\|SUPABASE_SECRET_KEY" apps/match/public apps/match/client` prints nothing.
- [ ] `grep -n "Math.random\|Date.now" apps/match/src/room.ts apps/match/src/codes.ts apps/match/src/origins.ts apps/match/src/lobby.ts` prints nothing.
- [ ] `friend-room.mjs`, `queue.mjs` and `ranked.mjs` pass against a fresh local Worker and stand-in.
