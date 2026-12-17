# Squirrel Hoard'em

A one-on-one memory poker game for the browser. Sixteen cards are shown, then buried under tiles lettered A to P. Three shared cards turn up, and each player digs up two tiles from memory to make the best five-card hand. First to two sets wins the match.

## What is here

| Path | What it is | Status |
| --- | --- | --- |
| `packages/engine` | The rules: hand scoring, deals, picks, sets, matches, the House rival and the socket messages | Built and tested |
| `apps/match` | The live match server, a Cloudflare Worker | Next |
| `apps/web` | The game in the browser | Later |
| `supabase` | Accounts, streaks, ratings and match history | Later |

## Commands

Run these from the repo root. Node 22 or newer.

```
npm install        # once
npm test           # every test, once
npm run typecheck  # TypeScript, no output means no errors
```

Plans for each phase live in `docs/superpowers/plans`.
