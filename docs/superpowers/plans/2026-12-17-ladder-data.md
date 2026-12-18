# Ladder Data and Scoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One SQL file that gives the Supabase project saved profiles, a scoring function only the server can call, and a public leaderboard.

**Architecture:** Three tables nobody can read or write directly, and three functions that are the only way in: `ensure_profile` for a signed-in player, `record_match` for the server, `leaderboard` for anyone. Tests run the real file on PGlite (Postgres in WebAssembly) dressed up like a Supabase project.

**Tech Stack:** PostgreSQL (plpgsql), `@electric-sql/pglite` 0.6.3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-ladder-design.md` (Part 2)

## Global Constraints

- Rating starts at 1000. Elo with K = 32, the same number of points moving from loser to winner, never less than 1. A rating never drops below 100.
- A win adds 1 to the streak and lifts the best streak if passed; a loss sets the streak to 0. A forfeit is scored like any other result.
- Names on the leaderboard come only from the game's own list of squirrel names, with digits added when taken. No text typed by a player is ever stored as a name.
- `record_match` is callable by `service_role` only. `ensure_profile` by `authenticated` only. `leaderboard` by anyone.
- The tables give `anon` and `authenticated` nothing: no select, insert, update or delete.
- Every function is `security definer` with `set search_path = ''`.
- The file can be run twice without error and without changing data.
- The leaderboard returns no player ids and nothing from `auth`.

## Review Focus

- The same match id recorded twice changes ratings once. Test in Task 2.
- A signed-in player calling `record_match` directly is refused. Test in Task 2.
- Two players asking for the same name end up with different names. Test in Task 1.
- A player with no finished match is not on the leaderboard. Test in Task 3.
- A winner who is neither player, or the same player on both sides, is refused and nothing is written. Test in Task 2.

---

### Task 1: Profiles

**Files:** Create `supabase/migrations/20261218000000_ladder.sql`, `supabase/test/harness.ts`, `supabase/test/ladder.test.ts`, `supabase/tsconfig.json`; Modify `package.json`, `vitest.config.ts`

**Interfaces:**
- Produces (SQL): tables `public.profiles (id, handle, look, created_at)`, `public.player_stats (player_id, rating, matches, wins, streak, best_streak, updated_at)`; `public.ensure_profile(p_name text, p_look integer) returns jsonb` giving `{ handle, look, rating, streak, best_streak, wins, matches }`
- Produces (test): `openDatabase(): Promise<Db>` with `db.as(role, uid, sql, params?)`, `db.admin(sql, params?)`, `db.newUser()`, `db.reset()`

- [ ] Write the harness and an `ensure_profile` group: an `anon` caller is refused; a first call returns the name sent (when it is a known squirrel name), the look, rating 1000 and zeros; an unknown name is swapped for a known one; a look outside 0 to 4 becomes 0; a second player asking for a taken name gets that name plus `_` and digits; a later call returns the same profile whatever name is sent; thirty players asking for one name get thirty different names.
- [ ] Run `npx vitest run supabase`. Expected: FAIL, function `public.ensure_profile` does not exist.
- [ ] Write the tables and `ensure_profile`.
- [ ] Run again. Expected: PASS. Commit `add profiles`.

### Task 2: Recording a match

**Files:** Modify the migration and `ladder.test.ts`

**Interfaces:**
- Produces: table `public.matches`; `public.record_match(p_match_id uuid, p_player_a uuid, p_player_b uuid, p_winner uuid, p_sets_a integer, p_sets_b integer, p_forfeit boolean, p_memorize_ms integer) returns jsonb` giving `{ recorded, a: { rating_before, rating_after, streak_before, streak_after }, b: { … } }`

- [ ] Add a `record_match` group: `authenticated` and `anon` callers are refused; two 1000-rated players move to 1016 and 984; streaks go 0 to 1 for the winner and stay 0 for the loser; three wins then a loss leaves streak 0 and best streak 3; counters `matches` and `wins` add up; a 1000 beating a 1400 gains more than 16 and the 1400 loses the same; a loser at 100 stays at 100; the same match id again returns `recorded: false` with the same numbers and changes nothing; an unknown player, a winner who is neither player, and one player on both sides each raise an error and write nothing; a forfeit is scored like a win.
- [ ] Run. Expected: FAIL, function `public.record_match` does not exist.
- [ ] Write the `matches` table and `record_match`.
- [ ] Run. Expected: PASS. Commit `add match recording`.

### Task 3: The leaderboard and the locks

**Files:** Modify the migration and `ladder.test.ts`; Create `supabase/README.md`; Modify root `README.md`

**Interfaces:**
- Produces: `public.leaderboard(p_kind text, p_limit integer) returns table (rank bigint, handle text, look integer, rating integer, streak integer, best_streak integer, wins integer, matches integer)`; `p_kind` is `'streak'` or `'rating'`

- [ ] Add a `leaderboard` group: `anon` can call it; a player with no match is not listed; `'streak'` orders by best streak then rating; `'rating'` orders by rating then wins; rows carry exactly the eight columns above; the limit is capped at 100 and a limit below 1 gives one row; an unknown kind raises an error. Add a `direct access` group: `anon` and `authenticated` cannot select, insert, update or delete on any of the three tables. Add one test that running the migration a second time raises nothing and leaves ratings as they were.
- [ ] Run. Expected: FAIL on the leaderboard group and the direct-access group.
- [ ] Write `leaderboard`, the revokes and row-level security. Write `supabase/README.md` (how to run the file, what it makes, a query to check it).
- [ ] Run `npm test` and `npm run typecheck`. Expected: PASS, no errors. Commit `add the leaderboard`.

---

## Closing check

- [ ] `npm test` passes; `npm run typecheck` prints no errors.
- [ ] `grep -n "security definer" supabase/migrations/*.sql | wc -l` equals the number of `create or replace function` lines, and every one is followed by `set search_path = ''`.
