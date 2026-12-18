# Find a rival, sign-in, streaks and a leaderboard

**Why:** Friend rooms need a friend. Milo wants a button that matches you with anyone online, the way chess.com does, and a reason to come back: a win streak that is saved and a leaderboard to climb, for players who sign in with Google.

## Goals

- **Find a rival:** one button pairs you with whoever else is waiting. Guests can use it.
- **Sign in with Google:** optional. A signed-in player has a saved profile: rating, current streak, best streak.
- **Leaderboard:** two lists, longest streak and rating. It shows a player's squirrel name and squirrel, never their Google name or email.
- **The House is practice:** when nobody else is waiting, the House sits in. A House match scores nothing.

## Not goals (this round)

Leagues, seasons, unlocks, fair-play flags, rating bands for pairing, renaming your squirrel, sign-in by Apple or email, saving guests' results.

## Would count as failure

- A browser being able to report its own result, or to raise its own rating by any message it sends.
- One person farming wins against their own second tab.
- A stranger joining a ladder match that was made for two other players.

## Decisions

Milo's:

- Matches with anyone online; streaks and the leaderboard are for players signed in with Google.
- Wins against the House are practice, no points.
- Supabase project `https://xoulokfqllsyovznwjsv.supabase.co` holds accounts and results.

Mine, each open to correction:

- **A match counts only when both players are signed in.** Guests can still be paired with anyone; those matches are casual.
- **Pairing is first come, first served.** Rating bands wait until there are enough players for them to matter.
- **Alone for 8 seconds means the House**, played in the browser exactly like Practice. It scores nothing, so it needs no server.
- **Ladder matches give 20 seconds to memorize**, the design doc's first league.
- **A forfeit counts** as a loss and a win, or quitting would dodge every loss.
- **No rematch in ladder matches.** The end screen offers another rival.
- **Rating:** starts at 1000, standard Elo, K of 32.
- **Names on the leaderboard are unique.** A taken name gets digits added.
- **The server checks a sign-in by asking Supabase** who the token belongs to, once, when the player joins the queue.

## Approaches

1. **A lobby object pairs players and makes a room for them (chosen).** One Lobby Durable Object holds the waiting list. A pair gets a fresh MatchRoom, the same object friend rooms use, with both players already seated. Reuses every rule, timer and reconnect path that is already tested.
2. Pairing inside Supabase (a queue table and realtime). Puts timing-sensitive logic in the database and adds a second realtime path.
3. A server-side House seated in the room. Needed only if House matches scored; they do not.

## Parts, in order

1. **The queue** (no Supabase needed): lobby, ladder rooms, Find a rival on the screens, the House when alone.
2. **Data and scoring:** tables, the `record_match` function, the leaderboard queries, as a migration Milo runs in Supabase.
3. **Sign-in, recording and the leaderboard screen:** Google sign-in on the site, the server recording finished ladder matches between two signed-in players, rating and streak on the end screen.

Each part is its own pull request.

## Part 1 design

- **Lobby** (`lobby.ts`, pure): a waiting list. A second player arriving is paired with the one who has waited longest. A player alone for 8 seconds is told the queue is empty. The same player joining twice keeps one place.
- **Ladder room:** made by the lobby with both players seated. Only those two can join. If one never arrives within 15 seconds the room closes and the other goes back to the queue. No rematch. The room closes one minute after the match ends.
- **Messages:** `match.found { matchId, seat, rival }` (the unused `house` field goes); new `queue.empty`.
- **Routes:** `GET /api/queue/ws` joins the queue; `GET /api/matches/:id/ws` joins a ladder match. Both take the same `pid`, `name` and `look` as friend rooms and pass the same origin rule.
- **Screens:** Find a rival is the main home button; Play a friend becomes Create a room. Search screen, then rival found, then the table. A ladder match lives at `/m/:id`, so a reload rejoins it.

## Left to the builder

File layout, wording on the screens, test names, how the House note is shown.
