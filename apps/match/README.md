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
| `src/player.ts` | Reads who is connecting from a socket address. |
| `src/codes.ts` | Room codes: four letters, no vowels, so no code spells a word. |
| `src/origins.ts` | Which websites' pages may use the server: the site, the server's own pages and your own machine. |
| `src/index.ts` | The Worker and the `MatchRoom` Durable Object: sockets, storage and the alarm that moves a room to its next phase. |
| `public/` | The screens. `app.js` draws what the server sends; practice against the House runs in the browser with the same engine. `engine.js` is built from `packages/engine` when the server starts. `config.js` says where the match server is; empty means the address the page came from. |
| `scripts/` | `npm run build:site` copies `public/` to `site/` with a `config.js` that names the match server, for a static host. |
| `test/` | Unit tests for the room and the codes. They run with `npm test` from the root. |
| `e2e/` | Checks against a running server. |

## Routes

| Route | What it does |
| --- | --- |
| `POST /api/rooms` with `{ "memorizeMs": 5000 \| 10000 \| 20000 }` | Makes a room and returns `{ "code": "KNRT" }` |
| `GET /api/rooms/:code/ws?pid=&name=&look=` | Opens the socket for a room. Messages are listed in `packages/engine/src/protocol.ts`. |
| `GET /api/queue/ws?pid=&name=&look=` | Joins the Find a rival queue. The server answers once, with `match.found` or `queue.empty`, and closes. |
| `GET /api/matches/:id/ws?pid=&name=&look=` | Opens the socket for a match the queue made. Only its two players are let in. |
| `/r/:code` | The game, joining that friend room |
| `/m/:id` | The game, rejoining that Find a rival match (after a reload) |

## Checks against a running server

Both need the server started with short timers in another terminal:

```
npm run dev -w @hoardem/match -- --var TIME_SCALE:0.5    # the socket scripts also pass at 0.1, which is quicker
```

```
npm run e2e -w @hoardem/match           # two socket clients in a friend room: a match, a dropped connection, a rematch
npm run e2e:queue -w @hoardem/match     # the queue: pairing, a ladder match, the House when alone
npm run e2e:browser -w @hoardem/match   # two Chrome windows: a friend room and Find a rival through the real screens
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

### 2. Screens, on Vercel

1. In Vercel, import this repo as a new project. Leave the build settings as they are; `vercel.json` at the repo root sets them.
2. Add an environment variable named `MATCH_SERVER_URL` with the address from step 1. Without it the build stops and says so.
3. Deploy, then add `squirrelhoardem.com` in the project's domain settings.

Play at `https://squirrelhoardem.com`, not at the project's `vercel.app` address. The match server only answers pages from the websites listed under `ALLOWED_ORIGINS` in `wrangler.jsonc` (plus its own pages and your own machine). To allow another address, add it there and deploy the Worker again.

If the match server's address ever changes, change `MATCH_SERVER_URL` in Vercel and redeploy the site.

After any change to the server (anything under `src/`), deploy the Worker again. Vercel redeploys the screens by itself when `main` changes; the Worker does not.

## Not here yet

Sign-in, saved results, streaks and the leaderboard arrive in the next two steps (`docs/superpowers/specs/2026-12-17-ladder-design.md`). Until then a player is a random id, name and squirrel kept in the browser, and no result is saved.
