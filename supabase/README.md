# Database

The files in `migrations/` set up everything the ladder saves: profiles, ratings, streaks, match results and the leaderboard. They are plain SQL for a Supabase project, run in the order of their names:

| File | What it does |
| --- | --- |
| `20261218000000_ladder.sql` | The tables, the three functions and the locks. |
| `20261218010000_profile_id.sql` | `ensure_profile` also returns the caller's own id, which the match server needs. |

## Run it

1. Open the Supabase project and go to the SQL Editor.
2. For each file, in order: start a new query, paste the whole file, and run it.
3. To check it worked, run `select * from public.leaderboard('rating', 10);`. It should succeed and return no rows.

Every file is safe to run again. They make what is missing, replace the functions, and leave saved data alone.

## What it makes

| Thing | What it holds or does |
| --- | --- |
| `profiles` | One row per signed-in player: a squirrel name and which squirrel to draw. |
| `player_stats` | Rating, matches, wins, current streak, best streak. |
| `matches` | One row per finished ladder match: who played, who won, the set score, ratings and streaks before and after. |
| `ensure_profile(name, look)` | Makes the caller's profile on first sign-in and returns it every time. |
| `record_match(…)` | Scores a finished match. Recording the same match id twice changes nothing. |
| `leaderboard(kind, limit)` | The top of the ladder. `kind` is `'streak'` or `'rating'`; at most 100 rows. |

## Who can do what

| | Not signed in | Signed in | The match server |
| --- | --- | --- | --- |
| Read the leaderboard | yes | yes | yes |
| Make or fetch their own profile | no | yes | no need |
| Record a match | no | no | yes |
| Read or write the tables directly | no | no | yes |

A browser can never record a result or change a rating. The tables have row-level security on with no policies, and the browser roles' table privileges are revoked. Supabase's advisor will list "RLS enabled, no policy" for the three tables; that is intended.

## Scoring

- A rating starts at 1000. A win takes points from the loser and gives the same number to the winner: Elo with K = 32, so 16 points between equals, more for an upset, never less than 1. A rating never drops below 100.
- A win adds one to the streak. A loss ends it. The best streak is kept.
- A forfeit is scored like any other result.

## Names

A leaderboard name is always one of the game's own squirrel names, with digits added when the name is taken. Nothing a player types is stored as a name.

## A local stand-in

`test/local-supabase.mjs` is a small server that runs these same files on an in-memory Postgres and answers the parts of Supabase's API the game uses, with Supabase's rules about keys. The end-to-end scripts in `apps/match/e2e` run against it, so signed-in play can be tested on one machine with no Supabase project and no Google sign-in. Its keys and tokens (`test/local-keys.mjs`) are made up and work nowhere else.

```
npm run supabase:local -w @hoardem/match
```

## Tests

```
npx vitest run supabase
```

This runs the real file on PGlite, which is Postgres compiled to WebAssembly, with a small stand-in for what a Supabase project already has (`test/harness.ts`): the `auth` schema, `auth.uid()`, the three API roles and their default privileges. No Supabase project is needed.
