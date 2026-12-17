# Engine Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested TypeScript package, `@hoardem/engine`, that holds every rule of Squirrel Hoard'em, so the match server, the web app and the tests all score a set the same way.

**Architecture:** Pure functions only: no I/O, no clock, no globals. Randomness comes in as an `Rng` argument, so the server passes a crypto source and tests pass a seeded one. The package exports its TypeScript source directly; the Worker and the web app bundle it, so there is no build step.

**Tech Stack:** npm workspaces, TypeScript 7.1 (strict), Vitest 5.1, Node 22.

**Spec:** "Blind poker web game design", https://claude.ai/artifact/PRCBZKtQWgetnciRqacQSq (sections "Web rules for 1v1 online" and "System design"). The rules it pins are copied below.

## Global Constraints

- A card is an integer 0 to 51. `rank = card % 13` (0 is a two, 12 is an ace). `suit = floor(card / 13)` (0 clubs, 1 diamonds, 2 hearts, 3 spades).
- A set is 16 grid cards plus 3 shared cards from one 52-card deck, with no repeats. Tiles are indexes 0 to 15, lettered A to P row by row.
- A hand is the 3 shared cards plus exactly 2 picked tiles. All five cards play.
- Rankings, strongest first: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card. The ace plays low only in A-2-3-4-5. Suits never break ties.
- Both players may pick the same tile.
- Tied hands: the faster lock wins. Locks less than 250 ms apart are a dead heat and the set is replayed.
- Out of time: missing picks are filled at random.
- A match is first to 2 sets. Timers: countdown 3 s, memorize 20 s, pick 20 s, reveal 6 s.
- The House rival remembers 4 to 14 tiles, set from the player's rating.
- No function reads the clock or calls `Math.random`. No runtime dependencies.

## Review Focus

1. A pick naming the same tile twice, a tile outside 0 to 15, or a non-integer is rejected, never scored (Task 3, Task 6).
2. A player who locks nothing, or one tile, still gets two different tiles (Task 3).
3. Equal hands locked exactly 250 ms apart go to the faster player; 249 ms apart is a dead heat (Task 4).
4. A-2-3-4-5 is a straight and loses to 2-3-4-5-6; Q-K-A-2-3 is not a straight (Task 2).
5. A malformed or oversized message from a browser returns `null` and never throws (Task 6).

## File Structure

```
package.json                     workspace root: scripts test, typecheck
tsconfig.base.json               strict compiler settings shared by all packages
.gitignore
packages/engine/
  package.json                   name @hoardem/engine, exports ./src/index.ts
  tsconfig.json
  src/cards.ts                   card numbers, ranks, suits, codes like "As", tile letters
  src/hand.ts                    score and name a five-card hand
  src/rng.ts                     Rng type, seeded and crypto sources
  src/deal.ts                    deal 16 + 3
  src/pick.ts                    validate, score, find the best, fill missing picks
  src/rules.ts                   timers and match length
  src/set.ts                     decide one set from two locks
  src/match.ts                   set score, match winner, phase order
  src/house.ts                   the House rival
  src/protocol.ts                socket message types and the parser for browser messages
  src/index.ts                   public exports
  test/*.test.ts                 one test file per source file
```

All commands run from the repo root. `npm test` runs every test once; `npm run typecheck` runs `tsc --noEmit` on the engine.

---

### Task 1: Workspace and cards

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`, `packages/engine/package.json`, `packages/engine/tsconfig.json`, `packages/engine/src/cards.ts`
- Test: `packages/engine/test/cards.test.ts`

**Interfaces:**
- Produces: `type Card = number`; `rankOf(card): number`; `suitOf(card): number`; `parseCard(code: string): Card` (accepts `"As"`, `"Td"`, `"10d"`, any case; throws `RangeError` on anything else); `cardCode(card): string` (`"As"`, ten is `"Td"`); `TILE_LETTERS = 'ABCDEFGHIJKLMNOP'`; `TILE_COUNT = 16`; `parseCards(codes: string): Card[]` (space-separated).

- [ ] **Step 1: Scaffold the workspace** with `typescript` and `vitest` as root dev dependencies, pinned to the installed versions.
- [ ] **Step 2: Write the failing tests**: `parseCard('2c') === 0`, `parseCard('As') === 51`, `parseCard('Td') === parseCard('10d') === 21`; `cardCode` round-trips all 52 cards; `rankOf(51) === 12`, `suitOf(51) === 3`; `parseCard('1x')` and `parseCard('')` throw `RangeError`; `TILE_LETTERS[7] === 'H'`.
- [ ] **Step 3: Run** `npm test`. Expected: FAIL (functions not implemented).
- [ ] **Step 4: Implement `cards.ts`.**
- [ ] **Step 5: Run** `npm test` and `npm run typecheck`. Expected: all pass, no type errors.
- [ ] **Step 6: Commit** `add workspace and card helpers`.

### Task 2: Hand scoring

**Files:**
- Create: `packages/engine/src/hand.ts`
- Test: `packages/engine/test/hand.test.ts`

**Interfaces:**
- Consumes: `Card`, `rankOf`, `suitOf`, `parseCards` (Task 1).
- Produces: `type HandCategory = 0 | 1 | … | 8` (0 high card … 8 straight flush); `interface HandValue { category: HandCategory; ranks: number[]; score: number }` where `ranks` lists the deciding ranks, strongest first, and a higher `score` always beats a lower one; `evaluateHand(cards: readonly Card[]): HandValue` (throws `RangeError` unless given 5 different cards); `describeHand(value: HandValue): string`.

- [ ] **Step 1: Write the failing tests**
  - One example per category gives that category (`'As Ks Qs Js Ts'` is 8, `'5c 4d 3h 2s Ac'` is 4, `'Qc Kd Ah 2s 3c'` is 0).
  - Order: `'6s 5c 4d 3d 2c'` beats `'5c 4d 3h 2s Ac'`; `'Ah Ad Kc 3d 6s'` beats `'Ah Ad Qc 3d 6s'`; `'Kc Kd 2h 2s Ac'` beats `'Qc Qd Jh Js Ac'`; `'9c 9d 9h 2s 2c'` beats `'Ac Jc 8c 5c 2c'`.
  - Suits never break ties: `'Ah Kd 5c 3d 6s'` and `'As Kc 5h 3s 6d'` have equal scores.
  - Exhaustive: over all 2,598,960 five-card hands the category counts are 1,302,540 / 1,098,240 / 123,552 / 54,912 / 10,200 / 5,108 / 3,744 / 624 / 40 (high card up to straight flush).
  - Names: `'royal flush'`, `'straight flush, nine high'`, `'four sixes'`, `'full house, nines over twos'`, `'flush, ace high'`, `'straight, five high'`, `'three jacks'`, `'two pair, fives and threes'`, `'pair of jacks'`, `'ace high'`.
  - Four cards, six cards, or a repeated card throw `RangeError`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement `hand.ts`.** Score is the category followed by up to five deciding ranks, packed base 13.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `add hand scoring`.

### Task 3: Deals and picks

**Files:**
- Create: `packages/engine/src/rng.ts`, `packages/engine/src/deal.ts`, `packages/engine/src/pick.ts`
- Test: `packages/engine/test/deal.test.ts`, `packages/engine/test/pick.test.ts`

**Interfaces:**
- Consumes: `Card`, `parseCards` (Task 1); `HandValue`, `evaluateHand` (Task 2).
- Produces: `type Rng = () => number` (uniform, 0 inclusive to 1 exclusive); `seededRng(seed: number): Rng`; `cryptoRng(): Rng`; `interface Deal { grid: Card[]; shared: Card[] }`; `dealSet(rng: Rng): Deal`; `type Pick = readonly [number, number]`; `isValidPick(value: unknown): value is Pick`; `scorePick(deal: Deal, pick: Pick): HandValue`; `bestPick(deal: Deal, among?: readonly number[]): { pick: Pick; hand: HandValue }` (best pair among the given tiles, default all 16; throws `RangeError` when fewer than two tiles are given; ties go to the pair found first in index order); `completePick(partial: readonly unknown[], rng: Rng): Pick` (keeps up to two valid, different tiles in order, fills the rest at random).
- Fixture used here and in Task 4, the set from the show's clip: `CLIP = { grid: parseCards('2c 9d 5s Jh 3s Ah Kc 4d 6h 7s Qd Tc 2s Jd 5h 8c'), shared: parseCards('5c 3d 6s') }`, kept in `packages/engine/test/fixtures.ts`.

- [ ] **Step 1: Write the failing tests**
  - `dealSet`: 16 grid and 3 shared cards, all 19 different and within 0 to 51, for 500 seeds; the same seed gives the same deal; over 2,000 deals every card 0 to 51 appears.
  - `seededRng` and `cryptoRng` return values in the range 0 inclusive to 1 exclusive.
  - `isValidPick`: `[7, 9]` true; `[7, 7]`, `[-1, 3]`, `[3, 16]`, `[1.5, 2]`, `[1]`, `[1, 2, 3]`, `'ab'`, `null` false.
  - Clip set: `bestPick(CLIP)` is tiles `[7, 9]` (H and J), a straight, seven high; `scorePick(CLIP, [2, 4])` is two pair, fives and threes; `scorePick(CLIP, [5, 10])` is ace high; `bestPick(CLIP, [5, 10, 6])` is `[5, 6]` (ace, king high).
  - `bestPick(CLIP, [3])` throws `RangeError`.
  - `completePick([], rng)` returns two different tiles in range; `completePick([4], rng)` keeps 4 first; `completePick([4, 4], rng)` keeps 4 and adds a different tile; `completePick([4, 99, 'x', 6], rng)` returns `[4, 6]`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** `seededRng` is mulberry32. `cryptoRng` draws 32 bits from `globalThis.crypto.getRandomValues`. `dealSet` is a partial Fisher-Yates shuffle of 0 to 51.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `add deals and picks`.

### Task 4: Sets and matches

**Files:**
- Create: `packages/engine/src/rules.ts`, `packages/engine/src/set.ts`, `packages/engine/src/match.ts`
- Test: `packages/engine/test/set.test.ts`, `packages/engine/test/match.test.ts`

**Interfaces:**
- Consumes: `Deal`, `Pick`, `scorePick`, `bestPick` (Task 3); `HandValue` (Task 2).
- Produces: `interface Rules { setsToWin: number; countdownMs: number; memorizeMs: number; pickMs: number; revealMs: number; deadHeatMs: number }`; `DEFAULT_RULES` = `{ setsToWin: 2, countdownMs: 3000, memorizeMs: 20000, pickMs: 20000, revealMs: 6000, deadHeatMs: 250 }`; `type Seat = 'a' | 'b'`; `interface Lock { pick: Pick; lockMs: number }` (`lockMs` counts from the start of the pick window); `interface SetResult { winner: Seat | null; reason: 'hand' | 'speed' | 'dead-heat'; hands: Record<Seat, HandValue>; best: { pick: Pick; hand: HandValue } }`; `resolveSet(deal: Deal, locks: Record<Seat, Lock>, rules: Rules): SetResult`; `interface MatchScore { a: number; b: number }`; `newScore(): MatchScore`; `applySet(score: MatchScore, result: SetResult): MatchScore` (returns a new object); `matchWinner(score: MatchScore, rules: Rules): Seat | null`; `type Phase = 'countdown' | 'memorize' | 'pick' | 'reveal'`; `PHASES: readonly Phase[]` in that order; `phaseMs(phase: Phase, rules: Rules): number`.

- [ ] **Step 1: Write the failing tests**
  - Clip set, a picks `[2, 4]`, b picks `[5, 10]`: winner `'a'`, reason `'hand'`, `best.pick` is `[7, 9]`.
  - Same picks `[7, 9]` for both, a at 4,000 ms and b at 4,250 ms: winner `'a'`, reason `'speed'`. With b at 4,249 ms: winner `null`, reason `'dead-heat'`. With a at 9,000 ms and b at 4,000 ms: winner `'b'`.
  - Different tiles that make equal hands are settled by speed the same way.
  - `applySet` adds one to the winner and changes nothing on a dead heat, without mutating its input.
  - `matchWinner` is `null` at 1 to 1, `'a'` at 2 to 0, `'b'` at 1 to 2.
  - `PHASES` is countdown, memorize, pick, reveal; `phaseMs` returns 3000, 20000, 20000, 6000 under `DEFAULT_RULES`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `add set and match rules`.

### Task 5: The House rival

**Files:**
- Create: `packages/engine/src/house.ts`
- Test: `packages/engine/test/house.test.ts`

**Interfaces:**
- Consumes: `Deal`, `Rng`, `bestPick`, `isValidPick`, `seededRng`, `dealSet` (Task 3); `Lock`, `Rules`, `DEFAULT_RULES` (Task 4).
- Produces: `HOUSE_MIN_LEVEL = 4`; `HOUSE_MAX_LEVEL = 14`; `houseLevel(rating: number): number` (4 at 800 and below, one more tile per 60 rating points, 14 at 1,400 and above, so 7 at 1,000); `housePlay(deal: Deal, level: number, rules: Rules, rng: Rng): Lock`.
- Behaviour: the House remembers `level` random tiles and plays the best pair among them. With probability 0.12 one of its tiles slips to the tile beside it in the same row. It locks between 17.5% and 65% of the pick window (3.5 s to 13 s of 20 s).

- [ ] **Step 1: Write the failing tests**
  - `houseLevel`: 4 at 300 and at 800, 7 at 1,000, 14 at 1,400 and at 2,400, never a fraction.
  - Over 2,000 seeded deals at levels 4, 9 and 14: the pick is valid and `lockMs` is within 3,500 to 13,000.
  - Strength grows with level: over 2,000 seeded deals, level 14 finds the best hand more often than level 9, and level 9 more often than level 4.
  - At level 16 the House finds the best hand in 80% to 95% of 2,000 deals (the slip accounts for the rest).
  - The same seed gives the same play.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement `house.ts`.**
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `add the House rival`.

### Task 6: Messages and public exports

**Files:**
- Create: `packages/engine/src/protocol.ts`, `packages/engine/src/index.ts`, `packages/engine/README.md`
- Modify: `README.md`
- Test: `packages/engine/test/protocol.test.ts`, `packages/engine/test/index.test.ts`

**Interfaces:**
- Consumes: `Card` (Task 1); `HandValue` (Task 2); `Pick`, `isValidPick` (Task 3).
- Produces:
  - `type ClientMessage = { t: 'queue.join' } | { t: 'queue.leave' } | { t: 'pick.lock'; set: number; tiles: Pick } | { t: 'ping'; sent: number }`
  - `type ServerMessage`, a union of: `match.found { matchId: string; seat: Seat; rival: RivalCard; house: boolean }`, `set.countdown { set; startsAt }`, `set.memorize { set; grid: Card[]; hideAt }`, `set.pick { set; shared: Card[]; lockBy }`, `set.rivalLocked { set }`, `set.result { set; grid; shared; picks: Record<Seat, Pick>; hands: Record<Seat, HandValue>; winner: Seat | null; reason; best: Pick; score: MatchScore }`, `match.end { winner: Seat; rating: Change; streak: Change }`, `pong { sent }`. Every server message also carries `now: number`, the server clock in epoch milliseconds.
  - `interface RivalCard { name: string; look: number; rating: number; streak: number }`; `interface Change { before: number; after: number }`.
  - `MAX_CLIENT_MESSAGE_BYTES = 1024`; `parseClientMessage(raw: unknown): ClientMessage | null`.
  - `index.ts` re-exports everything above and from Tasks 1 to 5.

- [ ] **Step 1: Write the failing tests**
  - Valid: `'{"t":"queue.join"}'`, `'{"t":"queue.leave"}'`, `'{"t":"pick.lock","set":1,"tiles":[7,9]}'`, `'{"t":"ping","sent":123}'` each parse to the matching object, with unknown extra fields dropped.
  - `null` for: not a string; longer than 1,024 characters; invalid JSON; a JSON array or number; an unknown `t`; `pick.lock` with tiles `[7,7]`, `[7]`, `[7,16]`, `["H","J"]`; `set` that is zero, negative, fractional or missing; `ping` whose `sent` is not a finite number.
  - `index.ts` exports `evaluateHand`, `dealSet`, `resolveSet`, `housePlay`, `parseClientMessage` and `DEFAULT_RULES`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement**, then write the two READMEs: what the package is, how to run the tests, and one usage example.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `add message types and public exports`.

---

## Closing check

- [ ] `npm test` passes and prints no warnings.
- [ ] `npm run typecheck` prints nothing.
- [ ] `grep -rn "Math.random\|Date.now" packages/engine/src` prints nothing.
