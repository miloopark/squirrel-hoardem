# Squirrel Hoard'em

A one-on-one memory poker game for the browser. Sixteen cards are shown, then buried under tiles lettered A to P. Three shared cards turn up, and each player digs up two tiles from memory to make the best five-card hand. First to two sets wins the match.

## What is here

| Path | What it is | Status |
| --- | --- | --- |
| `packages/engine` | The rules: hand scoring, deals, picks, sets, matches, the House rival and the socket messages | Built and tested |
| `apps/match` | The live match server, a Cloudflare Worker, and for now the game's screens: Find a rival, Sign in with Google, ranked matches, the leaderboard, friend rooms by code, and practice against the House | Built. Goes online in two halves: matches on Cloudflare, screens on Vercel (`apps/match/README.md` has the steps) |
| `apps/web` | The full site: accounts, ladder and leaderboards | Later |
| `supabase` | Saved profiles, ratings, streaks, match results and the leaderboard, as SQL files to run in Supabase | Built and tested |

## Commands

Run these from the repo root. Node 22 or newer.

```
npm install        # once
npm test           # every test, once
npm run typecheck  # TypeScript, no output means no errors
npm run dev -w @hoardem/match   # the game at http://localhost:8787
```

To play a friend on your machine, open the game, choose Play a friend, and open the link it shows in a second window. `apps/match/README.md` has the rest.

Plans for each phase live in `docs/superpowers/plans`.
