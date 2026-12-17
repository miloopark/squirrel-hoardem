import type { Rules } from './rules';
import type { Seat, SetResult } from './set';

/** Sets won by each seat so far. */
export interface MatchScore {
  a: number;
  b: number;
}

export function newScore(): MatchScore {
  return { a: 0, b: 0 };
}

/** The score after one more set. A dead heat changes nothing. Returns a new object. */
export function applySet(score: MatchScore, result: SetResult): MatchScore {
  if (result.winner === null) return { ...score };
  return { ...score, [result.winner]: score[result.winner] + 1 };
}

/** The seat that has won the match, or null while it is still going. */
export function matchWinner(score: MatchScore, rules: Rules): Seat | null {
  if (score.a >= rules.setsToWin) return 'a';
  if (score.b >= rules.setsToWin) return 'b';
  return null;
}

/** The four parts of a set, in the order the server runs them. */
export type Phase = 'countdown' | 'memorize' | 'pick' | 'reveal';
export const PHASES: readonly Phase[] = ['countdown', 'memorize', 'pick', 'reveal'];

/** How long a phase lasts under the given rules. The pick phase can end sooner, when both players lock. */
export function phaseMs(phase: Phase, rules: Rules): number {
  switch (phase) {
    case 'countdown':
      return rules.countdownMs;
    case 'memorize':
      return rules.memorizeMs;
    case 'pick':
      return rules.pickMs;
    case 'reveal':
      return rules.revealMs;
  }
}
