# Match server

One Cloudflare Worker. It serves the game's screens and runs live matches, one Durable Object per room, named by the room's four-letter code. The server deals, keeps time and scores; a browser only sends its two picks.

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
| `src/codes.ts` | Room codes: four letters, no vowels, so no code spells a word. |
| `src/index.ts` | The Worker and the `MatchRoom` Durable Object: sockets, storage and the alarm that moves a room to its next phase. |
| `public/` | The screens. `app.js` draws what the server sends; practice against the House runs in the browser with the same engine. `engine.js` is built from `packages/engine` when the server starts. |
| `test/` | Unit tests for the room and the codes. They run with `npm test` from the root. |
| `e2e/` | Checks against a running server. |

## Routes

| Route | What it does |
| --- | --- |
| `POST /api/rooms` with `{ "memorizeMs": 5000 \| 10000 \| 20000 }` | Makes a room and returns `{ "code": "KNRT" }` |
| `GET /api/rooms/:code/ws?pid=&name=&look=` | Opens the socket for a room. Messages are listed in `packages/engine/src/protocol.ts`. |
| `/r/:code` | The game, joining that room |

## Checks against a running server

Both need the server started with short timers in another terminal:

```
npm run dev -w @hoardem/match -- --var TIME_SCALE:0.5
```

```
npm run e2e -w @hoardem/match           # two socket clients: a match, a dropped connection, a rematch
npm run e2e:browser -w @hoardem/match   # two Chrome windows: the same through the real screens
```

`TIME_SCALE` multiplies every timer and is `1` when deployed. The browser check needs Google Chrome installed.

## Put it online

Needs a Cloudflare account. Run `npx wrangler login` once, then `npm run deploy -w @hoardem/match`.

## Not here yet

Accounts, ratings, streaks and the random queue arrive with the next phase. Until then a player is a random id, name and squirrel kept in the browser, and results are not saved.
