# @hoardem/engine

Every rule of Squirrel Hoard'em as plain functions. The match server uses it to deal and score, the web app uses it to name hands and run practice games, and the tests use it to prove the rules.

Nothing in here reads the clock, touches the network or calls a random generator of its own. Randomness is passed in, so a real match can use `cryptoRng()` and a test can use `seededRng(7)` and get the same deal every time.

## The rules it holds

- A set is 16 grid cards and 3 shared cards from one deck. Tiles are numbered 0 to 15 and lettered A to P, row by row.
- A hand is the 3 shared cards plus the 2 tiles a player picks. All five cards play.
- Standard poker rankings. The ace plays low only in A-2-3-4-5. Suits never break a tie.
- Equal hands go to the faster lock. Locks less than 250 ms apart are a dead heat and the set is played again.
- A player who runs out of time gets random tiles for any pick they did not make.
- A match is first to 2 sets.

## Files

| File | Holds |
| --- | --- |
| `src/cards.ts` | Card numbers, ranks, suits, codes like `"As"`, tile letters |
| `src/hand.ts` | `evaluateHand`, `describeHand` |
| `src/rng.ts` | `Rng`, `seededRng`, `cryptoRng` |
| `src/deal.ts` | `dealSet` |
| `src/pick.ts` | `TilePick`, `isValidPick`, `scorePick`, `bestPick`, `completePick` |
| `src/rules.ts` | `Rules`, `DEFAULT_RULES` |
| `src/set.ts` | `resolveSet` |
| `src/match.ts` | `newScore`, `applySet`, `matchWinner`, `PHASES`, `phaseMs` |
| `src/house.ts` | `houseLevel`, `housePlay` |
| `src/protocol.ts` | Socket message types, `parseClientMessage` |

## Example

```ts
import { DEFAULT_RULES, cryptoRng, dealSet, describeHand, resolveSet } from '@hoardem/engine';

const deal = dealSet(cryptoRng());
const result = resolveSet(
  deal,
  { a: { pick: [7, 9], lockMs: 4200 }, b: { pick: [2, 4], lockMs: 6100 } },
  DEFAULT_RULES,
);

console.log(result.winner, result.reason, describeHand(result.hands.a));
```

## Tests

`npm test` from the repo root. The hand scorer is checked against all 2,598,960 five-card hands, and the set from the show's clip is a fixture in `test/fixtures.ts`.
