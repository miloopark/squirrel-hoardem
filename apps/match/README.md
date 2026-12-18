# Match server

One Cloudflare Worker and the game's screens. The Worker runs live matches, one Durable Object per room. A friend room is named by its four-letter code; a match made by Find a rival is named by its match id. One more object, the lobby, is the queue that pairs waiting players. The server deals, keeps time and scores; a browser only sends its two picks.

## Run it

From the repo root, after `npm install`:

```
npm run dev -w @hoardem/match
```

The game is at http://localhost:8787. Choose Play a friend, then open the link it shows in a second window (a private window works, so the two count as different players).

## What is in here

| Path | What it is |
| --- | --- |
| `src/room.ts` | The room as a pure state machine: `step(state, event, rng)` returns the next state and the messages to send. No clock, no sockets. |
| `src/lobby.ts` | The queue as a pure state machine: first come, first served, and after 8 seconds alone a player is told the queue is empty and plays the House. |
| `src/lobby-object.ts` | The `Lobby` Durable Object: holds the waiting sockets, makes a room for each pair and tells both where it is. |
| `src/supabase.ts` | The two calls the server makes to Supabase: who a signed-in player is, and recording a finished ranked match. |
| `src/player.ts` | Reads who is connecting from a socket address. |
| `src/codes.ts` | Room codes: four letters, no vowels, so no code spells a word. |
| `src/origins.ts` | Which websites' pages may use the server: the site, the server's own pages and your own machine. |
| `src/index.ts` | The Worker and the `MatchRoom` Durable Object: sockets, storage and the alarm that moves a room to its next phase. |
| `public/` | The screens. `app.js` draws what the server sends; practice against the House runs in the browser with the same engine. `engine.js` is built from `packages/engine` when the server starts. `config.js` says where the match server is; empty means the address the page came from. `keys.js` names the Supabase project (public values). `account.js` is sign-in, the profile and the leaderboard; `supabase.js` is the Supabase library, bundled at build time from `client/`. |
| `scripts/` | `npm run build:site` copies `public/` to `site/` with a `config.js` that names the match server, for a static host. `npm run art` draws the picture a shared link shows (`public/og.png`) and the site's icons from the game's own sprites; the output is committed, so run it again after changing `scripts/build-art.mjs`. |
| `test/` | Unit tests for the room and the codes. They run with `npm test` from the root. |
| `e2e/` | Checks against a running server. |

## Routes

| Route | What it does |
| --- | --- |
| `POST /api/rooms` with `{ "memorizeMs": 5000 \| 10000 \| 20000 }` | Makes a room and returns `{ "code": "KNRT" }` |
| `GET /api/rooms/:code/ws?pid=&name=&look=` | Opens the socket for a room. Messages are listed in `packages/engine/src/protocol.ts`. |
| `GET /api/queue/ws?pid=&name=&look=` | Opens the Find a rival queue. The browser then sends `queue.join`, with its sign-in token if it has one. The server answers once, with `match.found`, `queue.empty` or `queue.denied`, and closes. |
| `GET /api/matches/:id/ws?pid=&name=&look=` | Opens the socket for a match the queue made. Only its two players are let in. |
| `/r/:code` | The game, joining that friend room |
| `/m/:id` | The game, rejoining that Find a rival match (after a reload) |

## Checks against a running server

They need two things running in other terminals: a local stand-in for Supabase (the real SQL on an in-memory Postgres; see `supabase/README.md`), and the server with short timers, pointed at that stand-in:

```
npm run supabase:local -w @hoardem/match
npm run dev -w @hoardem/match -- --var TIME_SCALE:0.5 --var SUPABASE_URL:http://127.0.0.1:54321 --var SUPABASE_PUBLISHABLE_KEY:sb_publishable_local --var SUPABASE_SECRET_KEY:sb_secret_local
```

The socket scripts also pass at `TIME_SCALE:0.1`, which is quicker. After adding a new file under `public/`, restart the server; it only notices changes to files it already knew.

```
npm run e2e -w @hoardem/match           # two socket clients in a friend room: a match, a dropped connection, a rematch
npm run e2e:queue -w @hoardem/match     # the queue: pairing, a ladder match, the House when alone
npm run e2e:ranked -w @hoardem/match    # signed-in players: a ranked match, ratings moved, the leaderboard updated
npm run e2e:browser -w @hoardem/match   # Chrome windows: a friend room, Find a rival, and signed-in ranked play through the real screens
```

`TIME_SCALE` multiplies every timer and is `1` when deployed. The browser check needs Google Chrome installed.

To run the browser check the way the game is hosted, with the screens and the match server on different addresses:

```
MATCH_SERVER_URL=http://127.0.0.1:8787 npm run build:site -w @hoardem/match
npm run site -w @hoardem/match                                          # screens at http://127.0.0.1:3000
BASE_URL=http://127.0.0.1:3000 npm run e2e:browser -w @hoardem/match
```

`npm run site` is a small stand-in for Vercel: it serves `site/` and applies the rewrites in `vercel.json`.

## Put it online

The game goes online in two halves: matches on Cloudflare, screens on Vercel.

### 1. Matches, on Cloudflare

Needs a Cloudflare account; the free plan is enough to start.

```
npx wrangler login
npm run deploy -w @hoardem/match
```

The deploy prints the server's address, something like `https://squirrel-hoardem.your-name.workers.dev`. The game is already playable there.

### 2. Accounts and results, on Supabase

1. In the Supabase SQL Editor, run each file in `supabase/migrations/`, in order. `supabase/README.md` has the details.
2. Turn on Google as a sign-in provider (Authentication, then Providers), and add the site's address to the allowed redirect addresses (Authentication, then URL Configuration).
3. Give the Worker the project's secret key. It is typed into the terminal and stored by Cloudflare; it never goes in a file in this repo:

```
cd apps/match
npx wrangler secret put SUPABASE_SECRET_KEY
```

Then deploy the Worker again. Without the secret key the game still works, but ranked matches end with "This result could not be saved".

To record results while running locally, put `SUPABASE_SECRET_KEY=...` in `apps/match/.dev.vars`. That file is ignored by git.

### 3. Screens, on Vercel

1. In Vercel, import this repo as a new project. Leave the build settings as they are; `vercel.json` at the repo root sets them.
2. Add an environment variable named `MATCH_SERVER_URL` with the address from step 1. Without it the build stops and says so.
3. Deploy, then add `squirrelhoardem.com` in the project's domain settings.

Play at `https://squirrelhoardem.com`, not at the project's `vercel.app` address. The match server only answers pages from the websites listed under `ALLOWED_ORIGINS` in `wrangler.jsonc` (plus its own pages and your own machine). To allow another address, add it there and deploy the Worker again.

If the match server's address ever changes, change `MATCH_SERVER_URL` in Vercel and redeploy the site.

After any change to the server (anything under `src/`), deploy the Worker again. Vercel redeploys the screens by itself when `main` changes; the Worker does not.

## Not here yet

Leagues, seasons, fair-play checks, choosing your own name, and a page for a player's own match history (`docs/superpowers/specs/2026-12-17-ladder-design.md`).
